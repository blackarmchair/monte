import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildPlayoffs, playoffLine, playoffSeeds, roundWeeks } from '../src/playoffs.ts'

// A ten-team league, six in the playoffs: seeds 1 and 2 (rosters 7 and 9) sit out round one.
const league = (o: object = {}) => ({ status: 'in_season', settings: { playoff_week_start: 15, playoff_teams: 6, playoff_round_type: 0, ...o } })
const rosters = [7, 9, 4, 3, 6, 1, 2, 10, 8, 5].map((roster_id, i) => ({ roster_id, settings: { wins: 12 - i, fpts: 1500 - i } }))
const winners = (o: Record<number, object> = {}) =>
  [
    { m: 1, r: 1, t1: 3, t2: 6, w: null, l: null },
    { m: 2, r: 1, t1: 4, t2: 1, w: null, l: null },
    { m: 3, r: 2, t1: 7, t2: null, t2_from: { w: 1 }, w: null, l: null },
    { m: 4, r: 2, t1: 9, t2: null, t2_from: { w: 2 }, w: null, l: null },
    { m: 5, r: 2, p: 5, t1: null, t2: null, t1_from: { l: 1 }, t2_from: { l: 2 }, w: null, l: null },
    { m: 6, r: 3, p: 1, t1: null, t2: null, t1_from: { w: 3 }, t2_from: { w: 4 }, w: null, l: null },
    { m: 7, r: 3, p: 3, t1: null, t2: null, t1_from: { l: 3 }, t2_from: { l: 4 }, w: null, l: null },
  ].map(g => ({ ...g, ...(o[g.m] ?? {}) }))
const losers = [
  { m: 1, r: 1, t1: 2, t2: 10, w: null, l: null },
  { m: 2, r: 1, t1: 8, t2: 5, w: null, l: null },
  { m: 3, r: 2, p: 1, t1: null, t2: null, t1_from: { w: 1 }, t2_from: { w: 2 }, w: null, l: null },
  { m: 4, r: 2, p: 3, t1: null, t2: null, t1_from: { l: 1 }, t2_from: { l: 2 }, w: null, l: null },
]
const build = (o: Partial<Parameters<typeof buildPlayoffs>[0]> = {}) => buildPlayoffs({ league: league(), rosters, winners: winners(), losers, points: {}, week: 14, ...o })
const name = (rid: number) => `Team ${rid}`

describe('a round’s weeks', () => {
  it('is one week a round by default', () => assert.deepEqual([1, 2, 3].map(r => roundWeeks(15, 0, r, 3)), [[15], [16], [17]]))
  it('gives the championship two weeks when the league plays it that way', () => assert.deepEqual([1, 2].map(r => roundWeeks(15, 1, r, 2)), [[15], [16, 17]]))
  it('gives every round two weeks when the league plays it that way', () => assert.deepEqual([1, 2].map(r => roundWeeks(14, 2, r, 2)), [[14, 15], [16, 17]]))
})

describe('seeds', () => {
  it('ranks by wins, then points for, and stops at the playoff line', () => {
    const s = playoffSeeds([{ roster_id: 1, settings: { wins: 8, fpts: 900 } }, { roster_id: 2, settings: { wins: 8, fpts: 950 } }, { roster_id: 3, settings: { wins: 9, fpts: 10 } }], 2)
    assert.deepEqual(s, { 3: 1, 2: 2 })
  })
})

describe('the bracket before the playoffs', () => {
  const p = build()
  it('is the standings as they are', () => {
    assert.equal(p.state, 'ahead')
    assert.deepEqual(p.byes, [7, 9])
    assert.deepEqual(p.rounds.map(r => [r.title, r.weeks[0], r.games.length]), [['Round 1', 15, 2], ['Semifinals', 16, 3], ['Championship', 17, 2]])
  })
  it('names the placement games, and the consolation ones below the playoff teams', () => {
    assert.deepEqual(p.rounds.flatMap(r => r.games.map(g => g.title)).filter(Boolean), ['5th place', 'Championship', '3rd place'])
    assert.deepEqual(p.consolation.flatMap(r => r.games.map(g => g.title)).filter(Boolean), ['7th place', '9th place'])
  })
  it('says where an undecided team comes from, with no score yet', () => {
    assert.deepEqual(p.rounds[1].games[0].sides[1], { rosterId: null, from: { game: 1, winner: true }, points: null })
    assert.deepEqual(p.rounds[1].games[2].sides[0].from, { game: 1, winner: false })
  })
  it('tells each team where it stands', () => {
    assert.equal(playoffLine(p, 7, name), 'Playoffs start week 15, and the top 6 make them. As it stands you’re the #1 seed, with a first-round bye.')
    assert.equal(playoffLine(p, 3, name), 'Playoffs start week 15, and the top 6 make them. As it stands you’re the #4 seed and open against Team 6.')
    assert.equal(playoffLine(p, 5, name), 'Playoffs start week 15, and the top 6 make them. As it stands you miss out.')
  })
})

describe('the bracket once it is being played', () => {
  const p = build({ week: 16, winners: winners({ 1: { w: 3, l: 6 }, 2: { w: 1, l: 4 }, 3: { t2: 3 }, 4: { t2: 1 }, 5: { t1: 6, t2: 4 } }), points: { 15: { 3: 120.5, 6: 99.1 }, 16: { 7: 50, 3: 61.25 } } })
  it('scores each round over its own weeks', () => {
    assert.equal(p.state, 'on')
    assert.deepEqual(p.rounds[0].games[0].sides.map(x => x.points), [120.5, 99.1])
    assert.deepEqual(p.rounds[1].games[0].sides.map(x => x.points), [50, 61.25])
    assert.equal(p.rounds[2].games[0].sides[0].points, null)
  })
  it('follows a team through it', () => {
    assert.equal(playoffLine(p, 3, name), 'You play Team 7 in the semifinals.')
    assert.equal(playoffLine(p, 6, name), 'You play Team 4 for 5th.')
    assert.equal(playoffLine(p, 5, name), 'The playoffs are on without you this year.')
  })
  it('names the champion when it is over', () => {
    const done = build({ week: 17, winners: winners({ 6: { t1: 3, t2: 9, w: 9, l: 3 } }) })
    assert.equal(done.state, 'done')
    assert.equal(playoffLine(done, 9, name), 'You won the championship.')
    assert.equal(playoffLine(done, 3, name), 'Team 9 won the championship.')
  })
})

describe('a league with no playoffs', () => {
  it('has nothing to draw', () => {
    const p = build({ league: league({ playoff_week_start: 0 }), winners: [], losers: [] })
    assert.equal(p.rounds.length, 0)
    assert.equal(playoffLine(p, 1, name), 'This league has no playoffs set up.')
  })
})
