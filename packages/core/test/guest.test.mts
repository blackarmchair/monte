import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { guestView, parseGuestInput, rememberGuest, splitGuestPatch } from '../src/guest.ts'
import type { Settings } from '../src/types.ts'

const ME: Settings = { sims: 1, strengthCV: 0, seed: 1, userId: 'me', username: 'taj', displayName: 'taj', lastLeagueId: 'mine', hiddenLeagues: ['x'], tradeMode: { mine: 'contend' }, sleeperLink: { name: 'taj', expiresAt: null, connectedAt: '' } }

describe('guest input', () => {
  it('reads a league link, a bare league id, or a username', () => {
    assert.deepEqual(parseGuestInput('https://sleeper.com/leagues/1180234567890123456/team'), { kind: 'league', id: '1180234567890123456' })
    assert.deepEqual(parseGuestInput(' 1180234567890123456 '), { kind: 'league', id: '1180234567890123456' })
    assert.deepEqual(parseGuestInput('@buddy'), { kind: 'user', name: 'buddy' })
    assert.deepEqual(parseGuestInput('12345'), { kind: 'user', name: '12345' })
    assert.equal(parseGuestInput('   '), null)
  })
})

describe('guest settings', () => {
  it('reads as the guest, with none of your per-league choices', () => {
    const v = guestView(ME, { userId: 'pal', name: 'Pal', leagueId: 'theirs' }, {})
    assert.equal(v.userId, 'pal')
    assert.equal(v.displayName, 'Pal')
    assert.equal(v.lastLeagueId, 'theirs')
    assert.equal(v.hiddenLeagues, undefined)
    assert.equal(v.tradeMode, undefined)
    assert.equal(v.sims, 1)
  })

  it('layers the visit’s own choices on top, and is a no-op without a guest', () => {
    assert.deepEqual(guestView(ME, { userId: 'pal', name: 'Pal' }, { tradeMode: { t: 'rebuild' } }).tradeMode, { t: 'rebuild' })
    assert.equal(guestView(ME, null, { tradeMode: {} }), ME)
    assert.equal(guestView(null, { userId: 'pal', name: 'Pal' }, {}), null)
  })

  it('keeps per-league choices in memory and saves the rest', () => {
    const { local, saved } = splitGuestPatch({ lastLeagueId: 'L', tradeMode: {}, hideNames: true, sims: 2 })
    assert.deepEqual(local, { lastLeagueId: 'L', tradeMode: {} })
    assert.deepEqual(saved, { hideNames: true, sims: 2 })
  })
})

describe('recent guests', () => {
  it('puts the newest first, once each, and keeps a few', () => {
    let l = rememberGuest(undefined, { userId: 'a', name: 'A' })
    l = rememberGuest(l, { userId: 'b', name: 'B' })
    l = rememberGuest(l, { userId: 'a', name: 'A', leagueId: 'L' })
    assert.deepEqual(l.map(g => g.userId), ['a', 'b'])
    assert.equal(l[0].leagueId, 'L')
    for (let i = 0; i < 10; i++) l = rememberGuest(l, { userId: String(i), name: String(i) })
    assert.equal(l.length, 6)
  })
})
