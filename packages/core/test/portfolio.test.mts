import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { hasRedraft, isHeavy, portfolioView, rosterSpots, shareLine, type Portfolio } from '../src/portfolio.ts'

const pl = (id: string, pos: string, market: number | null = null, rank: number | null = null) => ({ id, name: `P${id}`, pos, team: 'TB', age: 25, rank, market })
const lg = (leagueId: string, ids: string[], dynasty = true) => ({ leagueId, name: leagueId, dynasty, superflex: true, teams: 12, players: ids.map(id => ({ id, spot: 'bench' as const })) })

const p: Portfolio = {
  leagues: [lg('A', ['1', '2', 'K']), lg('B', ['1', '3']), lg('C', ['1', '2']), lg('D', ['3'], false)],
  players: { 1: pl('1', 'RB', 3000), 2: pl('2', 'WR', 5000), 3: pl('3', 'WR', 9000), K: pl('K', 'K') },
  failed: 0,
  asOf: '',
}

describe('portfolio', () => {
  it('reads where each player sits on a roster', () => {
    assert.deepEqual(rosterSpots({ players: ['1', '2', '3', '4'], starters: ['1', '0'], taxi: ['3'], reserve: ['4'] }), [
      { id: '1', spot: 'starter' },
      { id: '2', spot: 'bench' },
      { id: '3', spot: 'taxi' },
      { id: '4', spot: 'ir' },
    ])
    assert.deepEqual(rosterSpots({ players: null }), [])
  })

  it('counts shares across leagues, most-held first, skill positions only', () => {
    const v = portfolioView(p)
    assert.equal(v.of, 4)
    assert.deepEqual(v.rows.map(r => [r.id, r.held]), [['1', 3], ['3', 2], ['2', 2]])
    assert.equal(v.rows[0].share, 0.75)
    assert.equal(shareLine(v.rows[0]), '3 of 4 leagues · 75%')
    assert.equal(v.shares, 7)
    assert.deepEqual(v.byPos.map(b => [b.pos, b.shares]), [['QB', 0], ['RB', 3], ['WR', 4], ['TE', 0]])
  })

  it('can leave redraft leagues out, and filter to a position', () => {
    assert.equal(hasRedraft(p), true)
    const v = portfolioView(p, { dynastyOnly: true, pos: 'WR' })
    assert.equal(v.of, 3)
    assert.deepEqual(v.rows.map(r => [r.id, r.held]), [['2', 2], ['3', 1]])
    // the position mix is of everything counted, not of the filtered rows
    assert.equal(v.shares, 6)
  })

  it('calls a player heavy at three leagues and half of them', () => {
    assert.equal(isHeavy({ held: 3, share: 0.5 }), true)
    assert.equal(isHeavy({ held: 2, share: 1 }), false)
    assert.equal(isHeavy({ held: 4, share: 0.4 }), false)
  })
})
