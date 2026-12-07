import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { downText, gameLine, gamePlayers, gameShort, gamesByTeam, slimPlays, slimScore, slimScores, spot, spotText, statLine } from '../src/nflLive.ts'

const score = (over: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) => ({
  game_id: 'g1',
  week: 13,
  status: 'in_game',
  start_time: 2000,
  metadata: {
    home_team: 'LAR',
    away_team: 'KC',
    home_score: 10,
    away_score: 17,
    home_record: '7-5-0',
    away_record: '9-3-1',
    quarter: '3',
    time_remaining: '04:12',
    possession: 'KC',
    down_and_distance: '3rd & 4',
    yard_line: 'LAR 32',
    red_zone: '',
    channel: 'AMZN',
    spread: { KC: -1.5, LAR: 1.5, updated_at: 1 },
    has1st_quarter_started: true,
    has2nd_quarter_started: true,
    has3rd_quarter_started: true,
    home_score_quarter1: 0,
    home_score_quarter2: 7,
    home_score_quarter3: 3,
    away_score_quarter1: 0,
    away_score_quarter2: 9,
    away_score_quarter3: 8,
    ...meta,
  },
  ...over,
})

describe('nfl scores', () => {
  it('reads a live game', () => {
    const g = slimScore(score())!
    assert.equal(g.state, 'live')
    assert.equal(g.period, 'Q3')
    assert.equal(g.clock, '4:12')
    assert.equal(g.possession, 'KC')
    assert.equal(g.situation, '3rd & 4 at LAR 32')
    assert.equal(g.line, 'KC -1.5')
    assert.equal(g.awayRecord, '9-3-1')
    assert.equal(g.homeRecord, '7-5')
    assert.deepEqual(g.quarters, { home: [0, 7, 3], away: [0, 9, 8] })
  })

  it('reads a final and a game not yet started', () => {
    const done = slimScore(score({ status: 'complete' }, { quarter: 'F', time_remaining: '00:00', has4th_quarter_started: true, home_score_quarter4: 0, away_score_quarter4: 0 }))!
    assert.equal(done.period, 'Final')
    assert.equal(done.clock, '')
    assert.equal(done.possession, '')
    assert.equal(done.quarters.home.length, 4)
    const pre = slimScore(score({ status: 'pre_game' }, { quarter: '', home_score: null, away_score: null, has1st_quarter_started: false, has2nd_quarter_started: false, has3rd_quarter_started: false }))!
    assert.equal(pre.state, 'pre')
    assert.equal(pre.homeScore, 0)
    assert.equal(pre.period, '')
    assert.deepEqual(pre.quarters.home, [])
  })

  it('orders by kickoff and drops cancelled games', () => {
    const games = slimScores([score({ game_id: 'late', start_time: 9000 }), score({ game_id: 'off' }, { canceled: true }), score({ game_id: 'early', start_time: 1000 }), null])
    assert.deepEqual(games.map(g => g.id), ['early', 'late'])
  })
})

describe('field spots', () => {
  it('measures from the away goal line', () => {
    assert.equal(spot(20, 'KC', 'LAR', 'KC'), 20)
    assert.equal(spot(20, 'LAR', 'LAR', 'KC'), 80)
    assert.equal(spot(50, '', 'LAR', 'KC'), 50)
    assert.equal(spot(null, 'KC', 'LAR', 'KC'), null)
    assert.equal(spot(20, 'SEA', 'LAR', 'KC'), null)
  })
  it('says a spot the way a broadcast would', () => {
    assert.equal(spotText(20, 'LAR', 'KC'), 'KC 20')
    assert.equal(spotText(80, 'LAR', 'KC'), 'LAR 20')
    assert.equal(spotText(50, 'LAR', 'KC'), '50')
    assert.equal(spotText(null, 'LAR', 'KC'), '')
  })
})

describe('plays', () => {
  const scoring = { rec: 1, rec_yd: 0.1, pass_yd: 0.04, bonus_rec_te: 0.5, rush_yd: 0.1 }
  const meta = { '1': { full_name: 'Pat QB', position: 'QB' }, '2': { first_name: 'Tee', last_name: 'End', position: 'TE' } }
  const raw = [
    { play_id: 'a', sequence: 1, metadata: { description: 'Timeout #1 by LA.', quarter_name: '4', time_remaining_minutes: 3, time_remaining_seconds: 4 }, play_stats: [] },
    {
      play_id: 'b',
      sequence: 2,
      metadata: {
        description: 'P.QB pass short left complete.',
        fantasy_description: 'Pat QB 10 Yd pass complete to Tee End',
        play_type: 'pass_complete',
        possession: 'KC',
        quarter_name: '4',
        time_remaining_minutes: 2,
        time_remaining_seconds: 39,
        down: 2,
        distance: 9,
        yard_line: 45,
        yard_line_territory: 'KC',
        yard_line_end: 45,
        yard_line_territory_end: 'LAR',
        yards_gained: 10,
        home_points: 10,
        away_points: 17,
        is_scoring_play: false,
      },
      play_stats: [
        { player_id: '1', stats: { pass_att: 1, pass_att_yds: 4, pass_cmp: 1, pass_yd: 10 } },
        { player_id: '2', stats: { rec: 1, rec_tgt: 1, rec_yd: 10 } },
        { player_id: '9', stats: { idp_tkl: 1 } },
      ],
    },
  ]

  it('come newest first with spots, clock and league points', () => {
    const [pass, timeout] = slimPlays(raw, { home: 'LAR', away: 'KC', scoring, meta })
    assert.equal(pass.id, 'b')
    assert.equal(pass.period, 'Q4')
    assert.equal(pass.clock, '2:39')
    assert.equal(pass.from, 45)
    assert.equal(pass.to, 55)
    assert.equal(downText(pass), '2nd & 9')
    assert.equal(pass.air, 4)
    assert.deepEqual(pass.actor, { id: '2', name: 'Tee End' })
    assert.deepEqual(pass.passer, { id: '1', name: 'Pat QB' })
    assert.equal(timeout.actor, null)
    // the tight end's catch carries the TE premium; the tackler scores nothing here and is left out
    assert.deepEqual(pass.players, [
      { id: '2', name: 'Tee End', points: 2.5 },
      { id: '1', name: 'Pat QB', points: 0.4 },
    ])
    assert.equal(timeout.team, '')
    assert.equal(timeout.from, null)
    assert.equal(downText(timeout), '')
  })
})

describe('game players', () => {
  it('scores this game only, best first, with a stat line', () => {
    const rows = [
      { player_id: '1', game_id: 'g1', team: 'KC', stats: { pass_att: 30, pass_cmp: 22, pass_yd: 250, pass_td: 2, pass_int: 1, rush_att: 3, rush_yd: 12 } },
      { player_id: '2', game_id: 'g1', team: 'KC', stats: { rec: 7, rec_tgt: 8, rec_yd: 138, rec_td: 1 } },
      { player_id: '3', game_id: 'g2', team: 'SEA', stats: { rec: 9, rec_yd: 200 } },
      { player_id: '4', game_id: 'g1', team: 'KC', stats: { gms_active: 1 } },
    ]
    const meta = { '1': { full_name: 'Pat QB', position: 'QB' }, '2': { full_name: 'Tee End', position: 'TE' } }
    const out = gamePlayers(rows, 'g1', { pass_yd: 0.04, pass_td: 4, rec: 1, rec_yd: 0.1, rec_td: 6 }, meta)
    assert.deepEqual(out.map(p => [p.id, p.points]), [['2', 26.8], ['1', 18]])
    assert.equal(out[1].line, '22/30, 250 yd, 2 TD, 1 INT · 3 car, 12 yd')
    assert.equal(out[0].line, '7/8 rec, 138 yd, 1 TD')
  })
  it('writes a kicker and a defense', () => {
    assert.equal(statLine({ fga: 3, fgm: 2, xpa: 1, xpm: 1 }), '2/3 FG, 1/1 XP')
    assert.equal(statLine({ pts_allow: 17, sack: 3, int: 1 }), '17 allowed, 3 sacks, 1 INT')
    assert.equal(statLine(undefined), '')
  })
})

describe('the game line under a player', () => {
  const live = slimScore(score())!
  const games = gamesByTeam([live])
  it('gives the score, the clock and the down while the game is on, and the game to open', () => {
    assert.deepEqual(gameLine('KC', games), { text: 'KC 17, LAR 10 · Q3 4:12 · 3rd & 4 at LAR 32', live: true, game: { id: 'g1', title: 'KC @ LAR' } })
    assert.equal(gameShort('KC', 'live', games), '17-10 Q3 4:12')
    assert.equal(gameShort('LAR', 'live', games), '10-17 Q3 4:12')
  })
  it('says who won and the score after, and says nothing on a bye', () => {
    const done = gamesByTeam([slimScore(score({ status: 'complete' }, { quarter: 'F' }))!])
    assert.equal(gameLine('LAR', done).text, 'L · KC 17, LAR 10')
    assert.equal(gameLine('KC', done).text, 'W · KC 17, LAR 10')
    assert.equal(gameShort('LAR', 'done', done), 'L 10-17')
    assert.equal(gameLine('LAR', done).live, false)
    assert.deepEqual(gameLine('SEA', games), { text: '', live: false, game: null })
    assert.equal(gameShort('SEA', 'bye', games), 'Bye')
  })
})
