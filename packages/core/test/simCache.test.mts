import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { staleSheetNote } from '../src/inbox.ts'
import { rosterSig, simCacheKey, simResultFresh } from '../src/simCache.ts'

const BASE = { leagueId: 'L1', sims: 1000, strengthCV: 0.04, seed: 1, model: 'B', overrides: { a: 9, b: 99 } }
const NOW = Date.parse('2026-11-04T12:00:00Z')

describe('simCacheKey', () => {
  it('is the same for the same inputs, whatever order overrides arrive in', () => {
    assert.equal(simCacheKey(BASE), simCacheKey({ ...BASE, overrides: { b: 99, a: 9 } }))
  })
  for (const [name, change] of Object.entries({ league: { leagueId: 'L2' }, sims: { sims: 3000 }, spread: { strengthCV: 0.08 }, seed: { seed: 2 }, model: { model: 'A' }, injury: { overrides: { a: 9 } }, rosters: { rosters: 'x1' }, 'draft order': { draftOrder: { playoff: 'bracket' as const } } }))
    it(`changes with ${name}`, () => assert.notEqual(simCacheKey(BASE), simCacheKey({ ...BASE, ...change })))
  it('is safe as a file name', () => assert.match(simCacheKey({ ...BASE, draftOrder: { playoff: 'bracket', sameRound: 'games' } }), /^[\w.-]+$/))
  it('reads the default draft order as none at all, so older saved results are still found', () =>
    assert.equal(simCacheKey(BASE), simCacheKey({ ...BASE, draftOrder: { nonPlayoff: 'maxpf', playoff: 'maxpf', sameRound: 'games' } })))
  it('ignores the same-round rule unless playoff teams pick in order of elimination', () => {
    assert.equal(simCacheKey({ ...BASE, draftOrder: { playoff: 'record', sameRound: 'seed' } }), simCacheKey({ ...BASE, draftOrder: { playoff: 'record' } }))
    assert.notEqual(simCacheKey({ ...BASE, draftOrder: { playoff: 'bracket', sameRound: 'seed' } }), simCacheKey({ ...BASE, draftOrder: { playoff: 'bracket' } }))
  })
})

describe('rosterSig', () => {
  const league = [
    { roster_id: 1, players: ['a', 'b'] },
    { roster_id: 2, players: ['c'] },
  ]
  it('ignores the order Sleeper lists rosters and players in', () =>
    assert.equal(rosterSig(league), rosterSig([{ roster_id: 2, players: ['c'] }, { roster_id: 1, players: ['b', 'a'] }])))
  it('changes when a player moves', () =>
    assert.notEqual(rosterSig(league), rosterSig([{ roster_id: 1, players: ['a'] }, { roster_id: 2, players: ['b', 'c'] }])))
  it('reads a roster with no players', () => assert.equal(typeof rosterSig([{ roster_id: 1, players: null }]), 'string'))
})

describe('simResultFresh', () => {
  it('keeps a recent result', () => assert.equal(simResultFresh('2026-11-04T07:00:00Z', NOW), true))
  it('drops one past six hours', () => assert.equal(simResultFresh('2026-11-04T05:00:00Z', NOW), false))
  it('drops one with no usable time', () => {
    assert.equal(simResultFresh(undefined, NOW), false)
    assert.equal(simResultFresh('nope', NOW), false)
  })
  it('drops one dated in the future', () => assert.equal(simResultFresh('2026-11-05T12:00:00Z', NOW), false))
})

describe('staleSheetNote', () => {
  it('is quiet for a week', () => assert.equal(staleSheetNote('2026-10-28T12:00:00Z', NOW), null))
  it('warns past a week', () => assert.match(staleSheetNote('2026-10-20T12:00:00Z', NOW) ?? '', /15 days old/))
})

describe('max points for on the Picks screen', async () => {
  const { describeMaxPF, fmtPF, usesMaxPF } = await import('../src/draftOrder.ts')
  it('shows when any group turns on it', () => {
    assert.equal(usesMaxPF(undefined), true)
    assert.equal(usesMaxPF({ nonPlayoff: 'record', playoff: 'record' }), false)
    assert.equal(usesMaxPF({ nonPlayoff: 'record', playoff: 'bracket', sameRound: 'seed' }), false)
    assert.equal(usesMaxPF({ nonPlayoff: 'record', playoff: 'bracket', sameRound: 'maxpf' }), true)
    assert.equal(usesMaxPF({ nonPlayoff: 'maxpf', playoff: 'bracket', sameRound: 'games' }), true)
  })
  it('formats with commas', () => {
    assert.equal(fmtPF(1432.555, 2), '1,432.56')
    assert.equal(fmtPF(999.6), '1,000')
    assert.equal(fmtPF(87.5, 2), '87.50')
  })
  it('says so far and projected, or final', () => {
    const t = { ytdMaxPF: 1432.56, rosMaxPF: 387.2, totalMaxPF: 1819.76, totalP10: 1761.2, totalP90: 1880.9 }
    assert.equal(describeMaxPF(t), 'Max points for: 1,432.56 so far, projected 1,820 (likely 1,761–1,881).')
    assert.equal(describeMaxPF({ ...t, rosMaxPF: 0, totalMaxPF: 1432.56 }), 'Max points for: 1,432.56, final.')
  })
})
