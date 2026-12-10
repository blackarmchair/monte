import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { eventDetail, eventTitle, playerHistory, type SeasonLog } from '../src/playerHistory.ts'

const meta = { p1: { first_name: 'Star', last_name: 'Man' }, p2: { first_name: 'Other', last_name: 'Guy' }, p3: { first_name: 'Third', last_name: 'One' } }
const names = { 1: 'Alpha', 2: 'Beta', 3: 'Gamma' }
const season = (o: Partial<SeasonLog> = {}): SeasonLog => ({ season: '2026', transactions: [], drafts: [], teamNames: names, faab: true, ...o })
const tx = (o: object) => ({ transaction_id: 'T1', status: 'complete', status_updated: 1000, ...o })
const hist = (...s: SeasonLog[]) => playerHistory('p1', s, meta)

describe('a player’s history', () => {
  it('reads a trade from both sides, with what went back', () => {
    const [e] = hist(season({ transactions: [tx({ type: 'trade', adds: { p1: 2, p2: 1 }, drops: { p1: 1, p2: 2 }, draft_picks: [{ season: '2027', round: 2, owner_id: 1, previous_owner_id: 2 }], waiver_budget: [{ sender: 2, receiver: 1, amount: 5 }] })] }))
    assert.equal(e.kind, 'trade')
    assert.deepEqual([e.to?.name, e.from?.name], ['Beta', 'Alpha'])
    assert.deepEqual(e.other, ['Other Guy', '2027 2nd', '$5 FAAB'])
    assert.equal(eventTitle(e), 'Traded to Beta')
    assert.equal(eventDetail(e), 'from Alpha · for Other Guy + 2027 2nd + $5 FAAB')
  })
  it('reads a winning claim with its bid and the drop', () => {
    const [e] = hist(season({ transactions: [tx({ type: 'waiver', adds: { p1: 3 }, drops: { p2: 3 }, settings: { waiver_bid: 12 } })] }))
    assert.equal(eventTitle(e), 'Claimed by Gamma')
    assert.equal(eventDetail(e), '$12 bid · dropping Other Guy')
  })
  it('shows no bid where the league has no budget', () => {
    const [e] = hist(season({ faab: false, transactions: [tx({ type: 'waiver', adds: { p1: 3 }, settings: { waiver_bid: 0 } })] }))
    assert.equal(e.bid, null)
    assert.equal(eventDetail(e), '')
  })
  it('reads a drop, and who took the spot', () => {
    const [e] = hist(season({ transactions: [tx({ type: 'free_agent', adds: { p3: 1 }, drops: { p1: 1 } })] }))
    assert.equal(eventTitle(e), 'Dropped by Alpha')
    assert.equal(eventDetail(e), 'to add Third One')
  })
  it('ignores failed claims and moves about other players', () => {
    assert.equal(hist(season({ transactions: [tx({ type: 'waiver', status: 'failed', adds: { p1: 3 } }), tx({ type: 'free_agent', adds: { p2: 1 } })] })).length, 0)
  })
  it('finds the pick that drafted him', () => {
    const [e] = hist(season({ drafts: [{ startedAt: 500, picks: [{ player_id: 'p1', roster_id: 2, round: 1, draft_slot: 5, pick_no: 5 }, { player_id: 'p2', roster_id: 1, round: 1, draft_slot: 6, pick_no: 6 }] }] }))
    assert.equal(eventTitle(e), 'Drafted 1.05 by Beta')
  })
  it('orders every season newest first, each with its own team names', () => {
    const es = hist(
      season({ transactions: [tx({ transaction_id: 'B', type: 'free_agent', drops: { p1: 1 }, status_updated: 9000 })] }),
      season({ season: '2025', teamNames: { 1: 'Old Alpha' }, transactions: [tx({ transaction_id: 'A', type: 'free_agent', adds: { p1: 1 }, status_updated: 100 })] }),
    )
    assert.deepEqual(es.map(e => e.id), ['B', 'A'])
    assert.equal(eventTitle(es[1]), 'Added by Old Alpha')
  })
  it('names a team its own way when asked (Hide names)', () => {
    const [e] = hist(season({ transactions: [tx({ type: 'free_agent', adds: { p1: 2 } })] }))
    assert.equal(eventTitle(e, t => `Team #${t.rosterId}`), 'Added by Team #2')
  })
})
