import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { bigPlaysIn, diffBigPlays, type WatchedLeague } from '../src/bigPlays.ts'

const NOW = Date.parse('2026-12-07T00:10:00Z')
const play = (id: string, stats: Array<[string, Record<string, number>]>, meta: Record<string, unknown> = {}) => ({
  play_id: id,
  sequence: Number(id.replace(/\D/g, '')) || 1,
  metadata: { play_time: '2026-12-07T00:08:00+00:00', quarter_name: '4', time_remaining_minutes: 2, time_remaining_seconds: 5, description: 'the call', ...meta },
  play_stats: stats.map(([player_id, s]) => ({ player_id, stats: s })),
})
const ppr = { rec: 1, rec_yd: 0.1, rec_td: 6, rush_yd: 0.1, rush_td: 6, pass_yd: 0.04, pass_td: 4, pass_int: -2, fum_lost: -2, bonus_rec_te: 0.5 }
const leagues: WatchedLeague[] = [
  { leagueId: 'L1', leagueName: 'Alpha', scoring: ppr, ids: ['wr', 'qb', 'te'] },
  { leagueId: 'L2', leagueName: 'Beta', scoring: { ...ppr, rec: 0.5 }, ids: ['wr', 'PHI'] },
]
const players = { wr: { name: 'Wes Wide', team: 'KC', injury: null, pos: 'WR' }, qb: { name: 'Quin Back', team: 'KC', injury: null, pos: 'QB' }, te: { name: 'Ty End', team: 'KC', injury: null, pos: 'TE' } }
const run = (plays: unknown[], over: Record<string, unknown> = {}) => bigPlaysIn(plays, { leagues, players, mode: 'starters', now: NOW, ...over })

describe('big plays', () => {
  it('announces a touchdown once per player of yours, with what it paid in each league', () => {
    const out = run([play('p1', [['qb', { pass_att: 1, pass_cmp: 1, pass_yd: 34, pass_td: 1 }], ['wr', { rec: 1, rec_yd: 34, rec_td: 1 }], ['other', { idp_tkl: 1 }]], { fantasy_description: 'TOUCHDOWN! Quin Back 34 Yd pass to Wes Wide' })])
    assert.deepEqual(out.map(b => b.key), ['p1:qb', 'p1:wr'])
    assert.equal(out[0].title, 'Quin Back: 34-yard touchdown pass')
    assert.equal(out[0].body, 'TOUCHDOWN! Quin Back 34 Yd pass to Wes Wide\n+5.4 pts in Alpha · Q4 2:05')
    assert.equal(out[1].title, 'Wes Wide: 34-yard touchdown catch')
    assert.match(out[1].body, /\+10\.4 in Alpha · \+9\.9 in Beta/)
    assert.equal(out[1].leagueId, 'L1')
  })

  it('counts long gains and turnovers, and holds a passer to a longer throw', () => {
    const out = run([
      play('p1', [['qb', { pass_yd: 25, pass_cmp: 1 }], ['wr', { rec: 1, rec_yd: 25 }]]),
      play('p2', [['qb', { pass_att: 1, pass_int: 1 }]]),
      play('p3', [['wr', { rec: 1, rec_yd: 12 }]]),
      play('p4', [['qb', { rush_att: 1, rush_yd: 21 }]]),
      play('p5', [['qb', { pass_yd: 44, pass_cmp: 1 }]]),
    ])
    assert.deepEqual(out.map(b => b.title), ['Wes Wide: 25-yard catch', 'Quin Back: Interception thrown', 'Quin Back: 21-yard run', 'Quin Back: 44-yard pass'])
    assert.match(out[1].body, /-2\.0 pts in Alpha/)
  })

  it('in touchdowns-only mode says nothing of the rest; off says nothing', () => {
    const plays = [play('p1', [['wr', { rec: 1, rec_yd: 40 }]]), play('p2', [['wr', { rush_att: 1, rush_yd: 3, rush_td: 1 }]])]
    assert.deepEqual(run(plays, { mode: 'tds' }).map(b => b.key), ['p2:wr'])
    assert.deepEqual(run(plays, { mode: 'off' }), [])
  })

  it('skips stale plays, plays with no time, and players who are not yours', () => {
    assert.deepEqual(run([play('p1', [['wr', { rec_td: 1, rec: 1, rec_yd: 5 }]], { play_time: '2026-12-06T23:40:00+00:00' })]), [])
    assert.deepEqual(run([play('p1', [['wr', { rec_td: 1 }]], { play_time: undefined })]), [])
    assert.deepEqual(run([play('p1', [['stranger', { rec_td: 1 }]])]), [])
  })

  it('pays a tight end his bonus, names a defense, and keeps the league out with Hide names on', () => {
    const te = run([play('p1', [['te', { rec: 1, rec_yd: 22 }]])])[0]
    assert.match(te.body, /\+3\.7 pts in Alpha/)
    const def = run([play('p2', [['PHI', { def_td: 1 }]])])[0]
    assert.equal(def.title, 'PHI defense: Touchdown')
    assert.equal(def.leagueId, 'L2')
    assert.doesNotMatch(run([play('p1', [['te', { rec: 1, rec_yd: 22 }]])], { hideNames: true })[0].body, /Alpha/)
  })

  it('announces each play once', () => {
    const found = run([play('p1', [['wr', { rec_td: 1 }]])])
    const first = diffBigPlays(found, [])
    assert.equal(first.fresh.length, 1)
    assert.deepEqual(diffBigPlays(found, first.seen), { fresh: [], seen: first.seen })
  })
})
