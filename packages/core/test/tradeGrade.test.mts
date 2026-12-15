import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { TradeTx } from '../src/leagueWeek.ts'
import type { Asset } from '../src/tradeMath.ts'
import { gradeText, gradeTrade, managerRecords, recordLine, recordRead } from '../src/tradeGrade.ts'

const asset = (id: string, sheet: number, market: number | null = sheet): Asset => ({ id, kind: 'player', name: id, pos: 'WR', team: 'TB', age: 25, owner: 1, sheet, val: market ?? sheet, market })
const mv = (id: string) => ({ id, name: id, pos: 'WR', team: 'TB' })
const tx = (id: string, a: string[], b: string[], extra: TradeTx['sides'] = []): TradeTx => ({
  id,
  status: 'complete',
  created: 0,
  week: 1,
  creator: 1,
  consenters: [1, 2],
  sides: [{ rosterId: 1, players: a.map(mv), picks: [] }, { rosterId: 2, players: b.map(mv), picks: [] }, ...extra],
})
const byId = new Map([asset('big', 8000), asset('small', 3000), asset('same', 8000), asset('split', 3000, 9500)].map(a => [a.id, a]))
const name = (r: number) => `Team ${r}`

describe('trade grades', () => {
  it('names the side ahead on both lenses', () => {
    const g = gradeTrade(tx('t', ['big'], ['small']), byId, 1.5).grade!
    assert.equal(g.sheet, 1)
    assert.equal(g.market, 1)
    assert.ok(g.sheetEdge > 0)
    assert.equal(gradeText(g, name, 1).title, 'You won')
    assert.equal(gradeText(g, name).title, 'Team 1 won')
    assert.match(gradeText(g, name, 1).line, /you by /)
  })

  it('calls an equal swap even', () => {
    const g = gradeTrade(tx('t', ['big'], ['same']), byId, 1.5).grade!
    assert.equal(g.sheet, 'even')
    assert.equal(gradeText(g, name).title, 'Even')
  })

  it('says so when your sheet and the market disagree', () => {
    const g = gradeTrade(tx('t', ['big'], ['split']), byId, 1.5).grade!
    assert.equal(g.sheet, 1)
    assert.equal(g.market, 2)
    assert.equal(gradeText(g, name, 1).title, 'Your sheet likes your side')
    assert.match(gradeText(g, name, 1).line, /Market: Team 2 by /)
  })

  it('explains a call the pick rule made, and keeps the value where it is', () => {
    const pick: Asset = { ...asset('pick:2028:1:2', 2500), kind: 'pick' }
    const withPick = new Map([...byId, [pick.id, pick], ['p3k', asset('p3k', 3300)]])
    const t: TradeTx = { ...tx('t', ['p3k'], []), sides: [{ rosterId: 1, players: [mv('p3k')], picks: [] }, { rosterId: 2, players: [], picks: [{ season: '2028', round: 1, orig: 2 }] }] }
    const graded = gradeTrade(t, withPick, 1.5)
    const g = graded.grade!
    assert.equal(g.pickRule, true)
    assert.equal(g.sheet, 2)
    assert.equal(g.sheetLead, 1)
    assert.match(gradeText(g, name, 2).line, /Team 1 has [\d,]+ more in players on your sheet, which isn’t enough to pay picks for/)
    const [one] = managerRecords([t], new Map([[t.id, graded]])).filter(r => r.rosterId === 1)
    assert.deepEqual(one.sheet, { won: 0, lost: 1, even: 0 })
    assert.ok(one.sheetNet > 0)
  })

  it('gives no grade for an unvalued asset or a three-team trade', () => {
    assert.deepEqual(gradeTrade(tx('t', ['big'], ['gone']), byId, 1.5), { grade: null, missing: ['gone'], multi: false })
    assert.equal(gradeTrade(tx('t', ['big'], ['small'], [{ rosterId: 3, players: [], picks: [] }]), byId, 1.5).multi, true)
  })

  it('tallies each manager across the league', () => {
    const txs = [tx('a', ['big'], ['small']), tx('b', ['big'], ['small']), tx('c', ['big'], ['small']), tx('d', ['big'], ['gone'])]
    const grades = new Map(txs.map(t => [t.id, gradeTrade(t, byId, 1.5)]))
    const [one, two] = managerRecords(txs, grades).sort((x, y) => x.rosterId - y.rosterId)
    assert.equal(one.trades, 4)
    assert.equal(one.graded, 3)
    assert.deepEqual(one.sheet, { won: 3, lost: 0, even: 0 })
    assert.deepEqual(two.market, { won: 0, lost: 3, even: 0 })
    assert.equal(one.sheetNet, -two.sheetNet)
    assert.equal(recordLine(one), '3-0 on your sheet · 3-0 on the market')
    assert.match(recordRead(one)!, /full price/)
    assert.match(recordRead(two)!, /overpay/)
    assert.equal(recordRead({ ...one, graded: 2 }), null)
    // value ahead but a losing record: not a habit either way
    assert.match(recordRead({ ...one, sheet: { won: 1, lost: 2, even: 0 }, market: { won: 1, lost: 2, even: 0 } })!, /No clear habit/)
  })
})
