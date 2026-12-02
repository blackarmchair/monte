import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { diffPresence, presenceMessage, PRESENCE_COOLDOWN_MS, snowflakeAfter, type Chat, type Read } from '../src/presence.ts'

const AL = { userId: '11', name: 'Al' }
const BO = { userId: '22', name: 'Bo' }
const league: Chat = { type: 'league', id: '900', label: 'the Dynasty chat', leagueId: '900' }
const dm: Chat = { type: 'dm', id: '700', label: 'your DMs', leagueId: null }
const read = (userId: string, chat: Chat, lastRead: string): Read => ({ userId, chat, lastRead })
const NOW = 1_800_000_000_000

describe('snowflakeAfter', () => {
  it('compares ids too long for a double', () => {
    assert.equal(snowflakeAfter('1234567890123456790', '1234567890123456789'), true)
    assert.equal(snowflakeAfter('999', '1000'), false)
    assert.equal(snowflakeAfter('5', '5'), false)
  })
})

describe('diffPresence', () => {
  it('only sets a baseline the first time', () => {
    const r = diffPresence([AL], [read('11', league, '100')], {}, NOW)
    assert.deepEqual(r.online, [])
    assert.deepEqual(r.state['11'].reads, { 'league:900': '100' })
  })
  it('announces a marker that moved forward', () => {
    const r = diffPresence([AL, BO], [read('11', league, '120'), read('22', league, '50')], { '11': { reads: { 'league:900': '100' } }, '22': { reads: { 'league:900': '50' } } }, NOW)
    assert.deepEqual(r.online.map(o => o.user.name), ['Al'])
    assert.equal(r.state['11'].notifiedAt, NOW)
    assert.equal(r.state['22'].notifiedAt, undefined)
  })
  it('stays quiet inside the cooldown but keeps the new marker', () => {
    const r = diffPresence([AL], [read('11', dm, '130')], { '11': { reads: { 'dm:700': '120' }, notifiedAt: NOW - PRESENCE_COOLDOWN_MS + 1000 } }, NOW)
    assert.deepEqual(r.online, [])
    assert.equal(r.state['11'].reads['dm:700'], '130')
  })
  it('speaks again after the cooldown', () => {
    const r = diffPresence([AL], [read('11', dm, '130')], { '11': { reads: { 'dm:700': '120' }, notifiedAt: NOW - PRESENCE_COOLDOWN_MS - 1 } }, NOW)
    assert.equal(r.online.length, 1)
  })
  it('never moves a marker backwards', () => {
    const r = diffPresence([AL], [read('11', dm, '90')], { '11': { reads: { 'dm:700': '120' } } }, NOW)
    assert.deepEqual(r.online, [])
    assert.equal(r.state['11'].reads['dm:700'], '120')
  })
  it('forgets people no longer watched', () => assert.deepEqual(Object.keys(diffPresence([BO], [], { '11': { reads: {} } }, NOW).state), ['22']))
})

describe('presenceMessage', () => {
  it('names them and where', () => {
    const m = presenceMessage({ user: AL, chats: [league, dm] }, false)
    assert.equal(m.title, 'Al is on Sleeper')
    assert.match(m.body, /the Dynasty chat and your DMs/)
    assert.equal(m.leagueId, '900')
  })
  it('hides names when asked', () => assert.doesNotMatch(JSON.stringify(presenceMessage({ user: AL, chats: [dm] }, true)), /Al|DMs/))
})
