import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { bestLineup, expectedPPG, positionBaselines } from '../src/starterQuality.ts'
import { buildRows } from '../src/overviewMath.ts'
import type { OverviewData, OvPlayer } from '../src/types.ts'

describe('what a player is expected to score when healthy', () => {
  it('is this season’s rate, steadied by last season’s', () => {
    // 10 games at 20, four games of a 10-a-game prior: (200 + 40) / 14
    assert.equal(expectedPPG({ points: 200, games: 10 }, { points: 170, games: 17 }, 5)?.toFixed(2), '17.14')
  })
  it('counts a player who hasn’t played this season at last season’s rate', () => {
    assert.equal(expectedPPG(null, { points: 300, games: 15 }, 5), 20)
    assert.equal(expectedPPG({ points: 0, games: 0 }, { points: 300, games: 15 }, 5), 20)
  })
  it('steadies a player with no real last season by the typical player at his position', () => {
    // a rookie's two big games don't make him a 25-a-game player yet
    assert.equal(expectedPPG({ points: 50, games: 2 }, null, 8)?.toFixed(2), '13.67')
    assert.equal(expectedPPG({ points: 50, games: 2 }, { points: 30, games: 2 }, 8)?.toFixed(2), '13.67')
  })
  it('takes his own rate when there is nothing to steady it with, and knows nothing when he has no games at all', () => {
    assert.equal(expectedPPG({ points: 50, games: 2 }, null, null), 25)
    assert.equal(expectedPPG(null, null, null), null)
  })
})

describe('the typical rostered player', () => {
  it('is the middle scorer at each position among those who have played enough', () => {
    const b = positionBaselines([
      { pos: 'WR', played: { points: 40, games: 4 } },
      { pos: 'WR', played: { points: 80, games: 4 } },
      { pos: 'WR', played: { points: 120, games: 4 } },
      { pos: 'WR', played: { points: 90, games: 1 } },
      { pos: 'RB', played: { points: 48, games: 4 } },
      { pos: 'RB', played: { points: 64, games: 4 } },
      { pos: 'TE', played: null },
    ])
    assert.deepEqual(b, { WR: 20, RB: 14 })
  })
})

describe('the best lineup', () => {
  const p = (id: string, pos: string, exp: number | null) => ({ id, pos, exp })
  it('fills dedicated slots first, then flexes from narrowest to widest', () => {
    const r = bestLineup([p('q1', 'QB', 22), p('q2', 'QB', 18), p('r1', 'RB', 15), p('r2', 'RB', 9), p('w1', 'WR', 14), p('w2', 'WR', 12), p('t1', 'TE', 8)], ['QB', 'RB', 'WR', 'TE', 'FLEX', 'SUPER_FLEX', 'K', 'BN'])
    // QB q1, RB r1, WR w1, TE t1, FLEX w2 (12 beats r2's 9), SUPER_FLEX q2
    assert.deepEqual(r.ids.sort(), ['q1', 'q2', 'r1', 't1', 'w1', 'w2'])
    assert.equal(r.total, 22 + 15 + 14 + 8 + 12 + 18)
  })
  it('leaves a slot empty when nobody fits, and ignores players it knows nothing about', () => {
    const r = bestLineup([p('w1', 'WR', 10), p('w2', 'WR', null)], ['QB', 'WR', 'WR'])
    assert.deepEqual(r, { total: 10, ids: ['w1'] })
  })
})

describe('starter ranks', () => {
  const player = (id: string, pos: OvPlayer['pos'], exp: number, o: Partial<OvPlayer> = {}): OvPlayer => ({ id, name: id, pos, team: 'KC', age: 25, rank: 10, value: 1000, starter: false, taxi: false, ir: false, injury: '', exp, ...o })
  const team = (roster_id: number, players: OvPlayer[]) => ({ roster_id, display_name: `m${roster_id}`, team_name: `T${roster_id}`, avatar: null, wins: 0, losses: 0, ties: 0, pf: 0, players, lineup: [{ slot: 'QB', id: null }, { slot: 'WR', id: null }] })
  const data = (teams: ReturnType<typeof team>[]) => ({ teams, picks: [], pickCurve: [], season: '2027', sheet: { name: 's', ranked: 0, unmatched: [] } }) as unknown as OverviewData

  it('rank teams on their best healthy lineup, with no sim, and whatever this week looks like', () => {
    const rows = buildRows(
      data([
        // The better team: its stars are out or on a bye this week, and aren't in the set lineup.
        team(1, [player('a', 'QB', 24, { injury: 'Out', ir: true }), player('b', 'WR', 16, { bye: true })]),
        team(2, [player('c', 'QB', 15, { starter: true }), player('d', 'WR', 9, { starter: true })]),
      ]),
      undefined,
    )
    assert.deepEqual(rows.map(r => [r.team.roster_id, r.starterPPG, r.ranks.starter]), [[1, 40, 1], [2, 24, 2]])
  })
  it('wait for the sim only when the data carries no expected scores', () => {
    const old = team(1, [player('a', 'QB', 0)])
    delete (old.players[0] as Partial<OvPlayer>).exp
    assert.equal(buildRows(data([old]), undefined)[0].ranks.starter, null)
  })
})
