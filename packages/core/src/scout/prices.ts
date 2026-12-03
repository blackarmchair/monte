// Scouting's price-based reads: a manager's trades valued at the market on the day each was made
// (FantasyCalc's daily history; see marketTrades.ts), so nothing is judged with hindsight. From
// that: how often they come out ahead, how far from the market their trades land, and what they
// have paid over it to get their guys.
//
// A side is summed in effective value, as everywhere in Monte: one star beats a bundle of the same
// raw total. The history covers the current calendar year, so only this year's trades are priced.
import { eff } from '../tradeMath'
import { sampleOf, type GuyRow, type Sample } from './dossier'
import type { ScoutAsset, ScoutTrade } from './events'

/** A typical league's convexity (tradeMath.gammaFor at nine starters). */
export const PRICE_GAMMA = 1.5
/** A side under this is nothing: a trade with one is a dump, and says little about value. */
const MIN_SIDE = 150
/** An edge past this is a win or a loss; inside it the trade was even. */
export const EVEN = 0.1
const PRICED: [number, number, number] = [4, 8, 16]

export type PricedTrade = {
  id: string
  at: number
  /** each side's effective market value on the day */
  got: number
  gave: number
  /** (got − gave) over the larger side: +0.2 = they came out a fifth ahead */
  edge: number
}

/** The key an asset's price history is filed under: his Sleeper id, or FantasyCalc's generic pick. */
export const priceKey = (a: ScoutAsset) => (a.kind === 'player' ? a.id : `FP_${a.season}_${a.round}`)
export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * `valueAt` gives an asset's market value on a day: a number, or null when it can't be known (a
 * pick the market no longer lists, a day before the history starts). One unknown asset leaves the
 * whole trade unpriced rather than guessed at.
 */
export function priceTrade(t: ScoutTrade, valueAt: (key: string, day: string) => number | null): PricedTrade | null {
  const day = dayOf(t.at)
  const side = (xs: ScoutAsset[]) => {
    let sum = 0
    for (const a of xs) {
      const v = valueAt(priceKey(a), day)
      if (v == null) return null
      sum += eff(v, PRICE_GAMMA)
    }
    return sum
  }
  const got = side(t.got)
  const gave = side(t.gave)
  if (got == null || gave == null || got < MIN_SIDE || gave < MIN_SIDE) return null
  return { id: t.id, at: t.at, got, gave, edge: (got - gave) / Math.max(got, gave) }
}

export type PriceRead = {
  sample: Sample
  /** share of priced trades they came out ahead in, and behind in, by more than EVEN */
  winPct: number
  losePct: number
  /** the typical trade's edge for them (negative: they give up value) */
  medianEdge: number
  /** how far from even their trades typically land, either way */
  medianGap: number
  /** what they gave up, over the market, in trades that brought in one of their guys */
  guyPremium: { n: number; median: number } | null
  ids: { won: string[]; lost: string[]; guyBuys: string[] }
  /** each priced trade's edge, by trade id (the backtest reads these) */
  edges: Record<string, number>
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

/** Null when too few of their trades could be priced to say anything. */
export function priceRead(priced: PricedTrade[], trades: ScoutTrade[], guys: GuyRow[]): PriceRead | null {
  const sample = sampleOf(priced.length, PRICED)
  if (sample.level === 0) return null
  const byId = new Map(trades.map(t => [t.id, t]))
  const guyIds = new Set(guys.map(g => g.id))
  const guyBuys = priced.filter(p => byId.get(p.id)?.got.some(a => a.kind === 'player' && guyIds.has(a.id)))
  const won = priced.filter(p => p.edge > EVEN)
  const lost = priced.filter(p => p.edge < -EVEN)
  return {
    sample,
    winPct: won.length / priced.length,
    losePct: lost.length / priced.length,
    medianEdge: median(priced.map(p => p.edge)),
    medianGap: median(priced.map(p => Math.abs(p.edge))),
    guyPremium: guyBuys.length >= 2 ? { n: guyBuys.length, median: median(guyBuys.map(p => -p.edge)) } : null,
    ids: { won: won.map(p => p.id), lost: lost.map(p => p.id), guyBuys: guyBuys.map(p => p.id) },
    edges: Object.fromEntries(priced.map(p => [p.id, Math.round(p.edge * 1000) / 1000])),
  }
}

/** This year's dynasty trades, newest first, as many as are worth the requests to price. */
export const PRICE_TRADES = 40
export function tradesToPrice(trades: ScoutTrade[], year: string): ScoutTrade[] {
  return trades.filter(t => t.league.dynasty && dayOf(t.at).startsWith(year) && t.got.length > 0 && t.gave.length > 0).slice(0, PRICE_TRADES)
}

/** A day-by-day history as a lookup: the value on that day, or the last one before it. */
export function historyLookup(points: Array<{ date: string; value: number }>): (day: string) => number | null {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date))
  return day => {
    let lo = 0
    let hi = sorted.length - 1
    let hit: number | null = null
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (sorted[mid].date <= day) {
        hit = sorted[mid].value
        lo = mid + 1
      } else hi = mid - 1
    }
    return hit
  }
}
