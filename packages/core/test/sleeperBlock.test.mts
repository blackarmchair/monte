import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blockedIds, readTradeBlock, setTradeBlock } from '../src/sleeperBlock.ts'

const ROSTERS = [
  { roster_id: 1, players: ['a', 'b'] },
  { roster_id: 2, players: ['c'] },
]

test('blockedIds keeps only listings by the roster that still holds the player', () => {
  const rows = [
    { player_id: 'a', settings: { otb: 1, otb_added_at: 5 } },
    // listed by roster 1, since traded to roster 2: Sleeper leaves the flag behind
    { player_id: 'c', settings: { otb: 1 } },
    { player_id: 'b', settings: { last_substituted_as_starter: 9 } },
    { player_id: 'b2', settings: null },
    // a pick, and a player on no roster
    { player_id: '1,2026,2', settings: { otb: 2 } },
    { player_id: 'z', settings: { otb: 2 } },
  ]
  assert.deepEqual(blockedIds(rows, ROSTERS), ['a'])
  assert.deepEqual(blockedIds(null, ROSTERS), [])
})

const reply = (data: unknown) => (async () => new Response(JSON.stringify(data), { status: 200 })) as unknown as typeof fetch

test('readTradeBlock reads league_players without a session', async () => {
  let sent: any
  const f = (async (_u: string, init: any) => {
    sent = init
    return new Response(JSON.stringify({ data: { league_players: [{ player_id: 'c', settings: { otb: 2 } }] } }), { status: 200 })
  }) as unknown as typeof fetch
  assert.deepEqual(await readTradeBlock('9', ROSTERS, f), ['c'])
  assert.equal(JSON.parse(sent.body).variables.league_id, '9')
  // Sleeper refuses an empty authorization header, so none is sent
  assert.equal('authorization' in sent.headers, false)
})

test('setTradeBlock sends the add or remove mutation and reports what Sleeper stored', async () => {
  let body: any
  const f = (async (_u: string, init: any) => {
    body = JSON.parse(init.body)
    return new Response(JSON.stringify({ data: { add_league_player_trade_block: { player_id: 'a', settings: { otb: 1 } } } }), { status: 200 })
  }) as unknown as typeof fetch
  assert.deepEqual(await setTradeBlock({ leagueId: '9', playerId: 'a', on: true }, 'tok', f), { on: true })
  assert.match(body.query, /add_league_player_trade_block/)
  assert.deepEqual(body.variables, { player_id: 'a', league_id: '9' })
  assert.deepEqual(await setTradeBlock({ leagueId: '9', playerId: 'a', on: false }, 'tok', reply({ data: { remove_league_player_trade_block: { player_id: 'a', settings: {} } } })), { on: false })
})

test('setTradeBlock passes on Sleeper’s refusal', async () => {
  const f = reply({ data: { remove_league_player_trade_block: null }, errors: [{ message: 'Sorry, we were not able to take this asset off the trade block.' }] })
  await assert.rejects(setTradeBlock({ leagueId: '9', playerId: 'x', on: false }, 'tok', f), /not able to take this asset off/)
})
