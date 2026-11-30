import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sheetRankLabel } from '../src/types.ts'

describe('sheetRankLabel', () => {
  it('gives the overall and positional spot', () => assert.equal(sheetRankLabel({ sheetRank: 17, sheetPosRank: 3 }, 'QB'), '#17 · QB3'))
  it('falls back to the overall spot alone', () => assert.equal(sheetRankLabel({ sheetRank: 17 }, 'QB'), '#17'))
  it('dashes a player the sheet does not rank', () => {
    assert.equal(sheetRankLabel({ sheetRank: null }, 'WR'), '—')
    assert.equal(sheetRankLabel(undefined, 'WR'), '—')
  })
})
