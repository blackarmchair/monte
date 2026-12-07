// A saved pick-odds result is good for screens that start the sim on their own, as long as the
// inputs match and it's recent: games and injury news move the odds.
import { draftOrderKey, sameDraftOrder } from './draftOrder'
import type { DraftOrderRule } from './types'

const FRESH_MS = 6 * 3600 * 1000

/** A flat, file-safe cache key. Any input that changes the odds changes the key. */
const djb2 = (s: string) => {
  let hash = 5381
  for (let i = 0; i < s.length; i++) hash = ((hash * 33) ^ s.charCodeAt(i)) >>> 0
  return hash.toString(36)
}

/**
 * Who is on which roster, as a short string: changes when a trade, waiver claim or cut lands, and
 * not when Sleeper lists the same players in another order.
 */
export function rosterSig(rosters: Array<{ roster_id: number; players?: string[] | null }>): string {
  return djb2(
    [...rosters]
      .sort((a, b) => a.roster_id - b.roster_id)
      .map(r => `${r.roster_id}:${[...(r.players ?? [])].sort().join(',')}`)
      .join('|'),
  )
}

/** `rosters`: rosterSig of the league now, so a result from before a trade isn't served after it. */
export function simCacheKey(o: { leagueId: string; sims: number; strengthCV: number; seed: number; model: string; overrides: Record<string, number>; rosters?: string; draftOrder?: Partial<DraftOrderRule> }): string {
  const overrides = djb2(JSON.stringify(Object.entries(o.overrides).sort(([a], [b]) => a.localeCompare(b))))
  // The default order adds nothing, so results saved before leagues could set one are still found.
  const order = sameDraftOrder(o.draftOrder, undefined) ? '' : `_${draftOrderKey(o.draftOrder)}`
  return `sim_${o.leagueId}_${o.sims}_${o.strengthCV}_${o.seed}_${o.model}_${overrides}${o.rosters ? `_${o.rosters}` : ''}${order}.json`
}

export function simResultFresh(ranAt: string | undefined, now = Date.now()): boolean {
  const at = ranAt ? Date.parse(ranAt) : NaN
  return !Number.isNaN(at) && at <= now && now - at < FRESH_MS
}
