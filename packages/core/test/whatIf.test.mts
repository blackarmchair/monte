import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { clearWeek, forcedCount, forcedWeeks, pruneForced, toggleWinner, whatIfWeeks } from '../src/whatIf.ts'

const wk = (week: number) => ({ week, pairs: [[1, 2], [3, 4]] as Array<[number, number]> })

describe('what-if weeks', () => {
  it('reads every remaining week, or just the next on an older run', () => {
    assert.deepEqual(whatIfWeeks({ whatIf: wk(12), whatIfs: [wk(12), wk(13)] }).map(w => w.week), [12, 13])
    assert.deepEqual(whatIfWeeks({ whatIf: wk(12) }).map(w => w.week), [12])
    assert.deepEqual(whatIfWeeks({ whatIf: null, whatIfs: [{ week: 14, pairs: [] }] }), [])
    assert.deepEqual(whatIfWeeks(null), [])
  })

  it('keeps picks in several weeks apart', () => {
    let f = toggleWinner({}, 12, 1, 2)
    f = toggleWinner(f, 13, 4, 3)
    assert.deepEqual(f, { 12: [1], 13: [4] })
    f = toggleWinner(f, 12, 2, 1) // the other side of the same game replaces the pick
    assert.deepEqual(f[12], [2])
    f = toggleWinner(f, 12, 2, 1) // tapping it again takes it back, and the empty week goes
    assert.deepEqual(f, { 13: [4] })
  })

  it('counts and clears by week, ignoring weeks no longer on offer', () => {
    const f = { 11: [1], 12: [1, 3], 13: [4] }
    assert.equal(forcedCount(f, [wk(12), wk(13)]), 3)
    assert.deepEqual(forcedWeeks(f, [wk(12), wk(13)]), [12, 13])
    assert.deepEqual(clearWeek(f, 12), { 11: [1], 13: [4] })
  })

  it('drops picks for weeks that have been played', () => {
    assert.deepEqual(pruneForced({ 11: [1], 12: [3] }, [wk(12), wk(13)]), { 12: [3] })
    assert.equal(pruneForced({ 12: [3] }, [wk(12)]), null)
  })
})
