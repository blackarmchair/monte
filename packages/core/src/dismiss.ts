// Things you've waved off by hand. A lineup suggestion you dismiss leaves Lineup's side card and
// This week for the rest of that week, and waits on Lineup under Dismissed to be restored. A pending
// trade you resolve (dismissed, refused, completed) leaves your open offers and This week, and waits
// under Resolved on Trades to be undone. Both live in settings, so they survive a restart; neither
// changes anything in Sleeper.
import type { Settings } from './types'

export type LineupDismissal = {
  leagueId: string
  week: number
  /** swap:<in>><out>, bad:<player>, or empty:<slot> */
  key: string
  /** what the suggestion said, for the Dismissed list */
  label: string
  at: number
}

export type TradeMark = 'dismissed' | 'refused' | 'complete'
export type TradeResolution = { leagueId: string; txId: string; mark: TradeMark; at: number }

export const TRADE_MARKS: Array<{ mark: TradeMark; label: string }> = [
  { mark: 'refused', label: 'Refused' },
  { mark: 'complete', label: 'Completed' },
  { mark: 'dismissed', label: 'Dismissed' },
]
export const markLabel = (m: TradeMark) => TRADE_MARKS.find(x => x.mark === m)?.label ?? m

/** Enough for every league's current week; older weeks fall off first. */
const LINEUP_LIMIT = 60
const TRADE_LIMIT = 100

/** The key for a "start <in> over <out>" suggestion; null out is an empty slot. */
export const swapKey = (inId: string, outId: string | null) => `swap:${inId}>${outId ?? 'empty'}`

export function lineupDismissed(s: Pick<Settings, 'dismissedLineup'>, leagueId: string | undefined, week: number | undefined): LineupDismissal[] {
  return (s.dismissedLineup ?? []).filter(d => d.leagueId === leagueId && d.week === week)
}

export function dismissLineup(s: Pick<Settings, 'dismissedLineup'>, add: Array<Omit<LineupDismissal, 'at'>>, now = Date.now()): LineupDismissal[] {
  const keyOf = (d: { leagueId: string; week: number; key: string }) => `${d.leagueId}|${d.week}|${d.key}`
  const fresh = new Set(add.map(keyOf))
  const kept = (s.dismissedLineup ?? []).filter(d => !fresh.has(keyOf(d)))
  return [...kept, ...add.map(d => ({ ...d, at: now }))].slice(-LINEUP_LIMIT)
}

export function restoreLineup(s: Pick<Settings, 'dismissedLineup'>, leagueId: string, week: number, keys: string[]): LineupDismissal[] {
  const gone = new Set(keys)
  return (s.dismissedLineup ?? []).filter(d => !(d.leagueId === leagueId && d.week === week && gone.has(d.key)))
}

/** This league's resolutions, by transaction id. */
export function tradeMarks(s: Pick<Settings, 'resolvedTrades'>, leagueId: string | undefined): Map<string, TradeResolution> {
  return new Map((s.resolvedTrades ?? []).filter(r => r.leagueId === leagueId).map(r => [r.txId, r]))
}

export function resolveTrade(s: Pick<Settings, 'resolvedTrades'>, leagueId: string, txId: string, mark: TradeMark, now = Date.now()): TradeResolution[] {
  const kept = (s.resolvedTrades ?? []).filter(r => !(r.leagueId === leagueId && r.txId === txId))
  return [...kept, { leagueId, txId, mark, at: now }].slice(-TRADE_LIMIT)
}

export function unresolveTrade(s: Pick<Settings, 'resolvedTrades'>, leagueId: string, txId: string): TradeResolution[] {
  return (s.resolvedTrades ?? []).filter(r => !(r.leagueId === leagueId && r.txId === txId))
}
