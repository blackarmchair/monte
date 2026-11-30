// Pick odds what-ifs: pick winners in any of the season's remaining weeks. `forced` maps an NFL
// week to the roster ids picked to win it; the sim honours every week in it.
import type { BBResult } from './types'

export type Forced = Record<number, number[]>
export type WhatIfWeek = { week: number; pairs: Array<[number, number]> }

/** The weeks a run offers what-ifs for, soonest first; older runs only carry the next week. */
export function whatIfWeeks(r: Pick<BBResult, 'whatIf' | 'whatIfs'> | null | undefined): WhatIfWeek[] {
  if (!r) return []
  const all = r.whatIfs ?? (r.whatIf ? [r.whatIf] : [])
  return all.filter(w => w.pairs.length > 0)
}

/** Pick `rid` to win against `opp` in `week`, or take the pick back if he was already picked. */
export function toggleWinner(forced: Forced, week: number, rid: number, opp: number): Forced {
  const winners = forced[week] ?? []
  const rest = winners.filter(x => x !== rid && x !== opp)
  const next = winners.includes(rid) ? rest : [...rest, rid]
  const { [week]: _, ...others } = forced
  return next.length ? { ...others, [week]: next } : others
}

export function clearWeek(forced: Forced, week: number): Forced {
  const { [week]: _, ...others } = forced
  return others
}

/** Results set across the weeks still on offer (a week that has since been played doesn't count). */
export function forcedCount(forced: Forced, weeks: WhatIfWeek[]): number {
  return weeks.reduce((n, w) => n + (forced[w.week]?.length ?? 0), 0)
}

/** Weeks with at least one result set, for "Weeks 12, 14" style summaries. */
export const forcedWeeks = (forced: Forced, weeks: WhatIfWeek[]) => weeks.filter(w => forced[w.week]?.length).map(w => w.week)

/** Drop picks for weeks no longer on offer (played since); null when there's nothing to drop. A
 *  leftover week would otherwise mark every later run as a what-if and freeze the baseline. */
export function pruneForced(forced: Forced, weeks: WhatIfWeek[]): Forced | null {
  const open = new Set(weeks.map(w => w.week))
  const stale = Object.keys(forced).filter(k => !open.has(Number(k)))
  if (!stale.length) return null
  return Object.fromEntries(Object.entries(forced).filter(([k]) => open.has(Number(k))))
}
