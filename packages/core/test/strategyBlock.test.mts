import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { BLOCK_RULE, buyReasons, type StrategyCtx } from '../src/strategy.ts'
import type { Asset } from '../src/tradeMath.ts'

const player = (id: string): Asset => ({ id, kind: 'player', name: id, pos: 'WR', team: 'KC', age: 26, owner: 2, sheet: 4000, val: 4000, market: 4000, yearsExp: 4 })
const ctx = (block?: string[]): StrategyCtx => ({ assets: [], me: 1, teams: [], phase: 'offseason', mode: 'middle', nextSeason: '2027', teamCount: 10, gamma: 1, spotCost: 0, starterLine: {}, block })

describe('the trade block in buy ideas', () => {
  it('is a reason to ask for a fairly priced player his team has listed', () => {
    assert.deepEqual(buyReasons(player('p1'), ctx(['p1'])).map(r => r.rule), [BLOCK_RULE])
  })
  it('says nothing about players who are not listed, or when the block could not be read', () => {
    assert.deepEqual(buyReasons(player('p1'), ctx(['p2'])), [])
    assert.deepEqual(buyReasons(player('p1'), ctx()), [])
  })
  it('never applies to a pick', () => {
    assert.deepEqual(buyReasons({ ...player('p1'), kind: 'pick', season: '2029', round: 1 }, ctx(['p1'])).filter(r => r.rule === BLOCK_RULE), [])
  })
})
