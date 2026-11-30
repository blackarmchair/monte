import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { dismissLineup, lineupDismissed, resolveTrade, restoreLineup, swapKey, tradeMarks, unresolveTrade } from '../src/dismiss.ts'

describe('lineup dismissals', () => {
  it('keys a swap by who comes in and who goes out', () => {
    assert.equal(swapKey('b', 'a'), 'swap:b>a')
    assert.equal(swapKey('b', null), 'swap:b>empty')
  })

  it('belong to one league and week, and restore', () => {
    let s = { dismissedLineup: dismissLineup({}, [{ leagueId: 'L', week: 9, key: 'swap:b>a', label: 'Start B over A' }], 1) }
    s = { dismissedLineup: dismissLineup(s, [{ leagueId: 'M', week: 9, key: 'swap:b>a', label: 'x' }], 2) }
    assert.deepEqual(lineupDismissed(s, 'L', 9).map(d => d.key), ['swap:b>a'])
    assert.deepEqual(lineupDismissed(s, 'L', 10), [])
    s = { dismissedLineup: restoreLineup(s, 'L', 9, ['swap:b>a']) }
    assert.deepEqual(lineupDismissed(s, 'L', 9), [])
    assert.equal(lineupDismissed(s, 'M', 9).length, 1)
  })

  it('does not double up a dismissal made twice', () => {
    const d = { leagueId: 'L', week: 9, key: 'bad:a', label: 'A' }
    assert.equal(dismissLineup({ dismissedLineup: dismissLineup({}, [d]) }, [d]).length, 1)
  })
})

describe('trade resolutions', () => {
  it('marks, re-marks and undoes a trade in its own league', () => {
    let s = { resolvedTrades: resolveTrade({}, 'L', 't1', 'refused', 1) }
    s = { resolvedTrades: resolveTrade(s, 'L', 't1', 'complete', 2) }
    s = { resolvedTrades: resolveTrade(s, 'M', 't1', 'dismissed', 3) }
    assert.equal(tradeMarks(s, 'L').get('t1')?.mark, 'complete')
    assert.equal(tradeMarks(s, 'L').size, 1)
    s = { resolvedTrades: unresolveTrade(s, 'L', 't1') }
    assert.equal(tradeMarks(s, 'L').size, 0)
    assert.equal(tradeMarks(s, 'M').get('t1')?.mark, 'dismissed')
  })
})
