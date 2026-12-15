import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { offSheetRows } from '../src/offSheet.ts'
import type { Asset } from '../src/tradeMath.ts'

const asset = (id: string, name: string, pos: string, owner: number, market: number | null = null): Asset => ({ id, kind: 'player', name, pos, team: 'TB', age: 24, owner, sheet: 0, val: market ?? 0, market })
const hit = (id: string, name: string, pos = 'WR') => ({ id, name, pos, team: 'FA', injury: '' })
const base = { onBoard: new Set(['1']), assets: [asset('1', 'On Board', 'WR', 2), asset('2', 'Deep Stash', 'RB', 2, 300), asset('3', 'Taxi Guy', 'WR', 5, 900)], hits: [], ownerOf: new Map([['1', 2], ['2', 2], ['3', 5]]), pos: 'All', who: 'all' as const, q: '' }

describe('players off the sheet', () => {
  it('lists everyone rostered here that the board leaves off, the market’s best first', () => {
    assert.deepEqual(offSheetRows(base).map(r => [r.id, r.owner]), [['3', 5], ['2', 2]])
    assert.equal(offSheetRows(base)[0].asset?.id, '3')
  })

  it('filters by position and name, and has no rostered player under free agents only', () => {
    assert.deepEqual(offSheetRows({ ...base, pos: 'RB' }).map(r => r.id), ['2'])
    assert.deepEqual(offSheetRows({ ...base, q: 'taxi' }).map(r => r.id), ['3'])
    assert.deepEqual(offSheetRows({ ...base, who: 'fa' }), [])
  })

  it('adds Sleeper’s matches while searching, once each and never one on the board', () => {
    const hits = [hit('1', 'On Board'), hit('3', 'Taxi Guy'), hit('9', 'Tax Man'), hit('8', 'Taxed QB', 'QB')]
    const rows = offSheetRows({ ...base, q: 'tax', hits })
    assert.deepEqual(rows.map(r => [r.id, r.owner]), [['3', 5], ['9', null], ['8', null]])
    assert.deepEqual(offSheetRows({ ...base, q: 'tax', hits, pos: 'QB' }).map(r => r.id), ['8'])
    assert.deepEqual(offSheetRows({ ...base, q: 'tax', hits, who: 'fa' }).map(r => r.id), ['9', '8'])
    // one letter is not a search
    assert.deepEqual(offSheetRows({ ...base, q: 't', hits }).map(r => r.id), ['3', '2'])
  })
})
