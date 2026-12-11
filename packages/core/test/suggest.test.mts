// Build's options for the empty side of a trade: deals both sides gain from, else the closest.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { closest, suggest, type IdeaDeal } from '../src/strategy.ts'
import type { Asset } from '../src/tradeMath.ts'

const asset = (id: string, owner: number, sheet: number, val = sheet) => ({ id, name: id, kind: 'player', pos: 'WR', age: 25, owner, sheet, val }) as unknown as Asset
const base = { me: 1, teams: [{ roster_id: 1, full: false }, { roster_id: 2, full: false }, { roster_id: 3, full: false }], meFull: false, gamma: 1.5, spotCost: 0, mode: 'middle' as const, nextSeason: '2027', demandOf: () => undefined }
const worse = (d: IdeaDeal) => Math.min(d.verdict.em, d.verdict.et)
const ids = (xs: Asset[]) => xs.map(a => a.id).join('+')

describe('suggest', () => {
  it('offers deals both sides gain from when there are any', () => {
    // I rate `theirs` far above the market; the market rates `mine` far above my sheet.
    const mine = asset('mine', 1, 1000, 4000)
    const theirs = asset('theirs', 2, 4000, 1000)
    const s = suggest({ ...base, give: [mine], get: [], partner: null, assets: [mine, theirs, asset('filler', 3, 10)] })
    assert.equal(s?.side, 'get')
    assert.equal(s?.guess, false)
    assert.equal(ids(s!.deals[0].get), 'theirs')
    assert.ok(s!.deals.every(d => d.verdict.em > 0 && d.verdict.et > 0))
  })
  it('falls back to the closest deals when nobody can win, the least-bad first', () => {
    // Sheet and market agree on everyone, so no deal has both sides ahead.
    const mine = asset('mine', 1, 5000)
    const assets = [mine, asset('near', 2, 4900), asset('far', 2, 800), asset('star', 3, 9000)]
    const s = suggest({ ...base, give: [mine], get: [], partner: null, assets })
    assert.equal(s?.guess, true)
    assert.ok(s!.deals.length > 0)
    assert.ok(s!.deals[0].get.some(a => a.id === 'near'), `led with ${ids(s!.deals[0].get)}`)
    for (let i = 1; i < s!.deals.length; i++) assert.ok(worse(s!.deals[i - 1]) >= worse(s!.deals[i]))
  })
  it('keeps to the chosen partner', () => {
    const mine = asset('mine', 1, 5000)
    const s = suggest({ ...base, give: [mine], get: [], partner: 3, assets: [mine, asset('near', 2, 4900), asset('star', 3, 9000)] })
    assert.ok(s!.deals.length > 0 && s!.deals.every(d => d.partner === 3))
  })
  it('fills your side from your own roster when the get side is set', () => {
    const target = asset('target', 2, 5000)
    const s = suggest({ ...base, give: [], get: [target], partner: 2, assets: [target, asset('a', 1, 5100), asset('b', 1, 300), asset('other', 3, 5000)] })
    assert.equal(s?.side, 'give')
    assert.ok(s!.deals.length > 0 && s!.deals.every(d => d.give.every(a => a.owner === 1)))
  })
  it('says there is nothing when the other roster is empty', () => {
    const mine = asset('mine', 1, 5000)
    assert.deepEqual(suggest({ ...base, give: [mine], get: [], partner: 2, assets: [mine] }), { side: 'get', deals: [], guess: true })
  })
  it('has nothing to say with both sides filled, both empty, or no partner to buy from', () => {
    const a = asset('a', 1, 100)
    const b = asset('b', 2, 100)
    assert.equal(suggest({ ...base, give: [a], get: [b], partner: 2, assets: [a, b] }), null)
    assert.equal(suggest({ ...base, give: [], get: [], partner: 2, assets: [a, b] }), null)
    assert.equal(suggest({ ...base, give: [], get: [b], partner: null, assets: [a, b] }), null)
  })
})

describe('closest', () => {
  const deal = (id: string, partner: number, em: number, et: number): IdeaDeal => ({ partner, give: [], get: [asset(id, partner, 100)], verdict: { em, et } as IdeaDeal['verdict'] })
  it('ranks by the worse-off side, one per lead asset and a cap per team', () => {
    const out = closest([deal('x', 2, 900, -800), deal('y', 2, -50, 40), deal('z', 2, -100, 300), deal('w', 3, -60, 10), deal('y', 2, -55, 60)], 'get', 5, 2)
    assert.deepEqual(out.map(d => [d.get[0].id, d.partner]), [['y', 2], ['w', 3], ['z', 2]])
  })
})
