import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ovFigure, sheetRankLabel, type OvPlayer } from '../src/types.ts'
import { posRanks } from '../src/values.ts'

describe('sheetRankLabel', () => {
  it('gives the overall and positional spot', () => assert.equal(sheetRankLabel({ sheetRank: 17, sheetPosRank: 3 }, 'QB'), '#17 · QB3'))
  it('falls back to the overall spot alone', () => assert.equal(sheetRankLabel({ sheetRank: 17 }, 'QB'), '#17'))
  it('dashes a player the sheet does not rank', () => {
    assert.equal(sheetRankLabel({ sheetRank: null }, 'WR'), '—')
    assert.equal(sheetRankLabel(undefined, 'WR'), '—')
  })
})

describe('posRanks', () => {
  it('counts each position down the board, whatever order the rows come in', () => {
    const board = { tab: 't', column: 'c', rows: [{ rank: 3, name: 'c', pos: 'QB' }, { rank: 1, name: 'a', pos: 'QB' }, { rank: 2, name: 'b', pos: 'WR' }] }
    assert.deepEqual([...posRanks(board)].sort((a, b) => a[0] - b[0]), [[1, 1], [2, 1], [3, 2]])
  })
})

describe('ovFigure', () => {
  const p = { rank: 17, posRank: 3, pos: 'QB', value: 7844 } as OvPlayer
  it('shows value or sheet rank by the setting', () => {
    assert.equal(ovFigure(p, undefined, v => String(v)), '7844')
    assert.equal(ovFigure(p, 'sheet', v => String(v)), '#17 · QB3')
    assert.equal(ovFigure({ ...p, rank: null }, 'sheet', v => String(v)), '–')
  })
})
