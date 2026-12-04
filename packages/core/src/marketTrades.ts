// A player's recent real trades, from FantasyCalc's per-player feed (/trades/implied/<id>): trades
// made in real leagues with him on one side, each with the value it implies for him. Shown on his
// page as a check on the market's number. The same payload carries his value on every day of the
// year (`historicalValues`), which is how a past trade can be priced as of the day it was made.

export type MarketTrade = {
  /** the day of the trade, YYYY-MM-DD */
  date: string
  /** his side, himself included */
  with: string[]
  /** what came back for it */
  for: string[]
  /** what the trade implies he is worth, on FantasyCalc's scale */
  implied: number
}
export type ValuePoint = { date: string; value: number }

const MARKET_TRADES = 6
/** FantasyCalc dates are MM/DD/YYYY. */
const isoDay = (d: unknown) => {
  const m = String(d ?? '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  return m ? `${m[3]}-${m[1]}-${m[2]}` : String(d ?? '')
}
// The feed breaks long sides with a literal <br>.
const names = (s: unknown) =>
  String(s ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .split(',')
    .map(x => x.trim())
    .filter(Boolean)

/** His latest trades, newest first. A side with nothing on it (a dump) is left out. */
export function slimMarketTrades(payload: any, limit = MARKET_TRADES): MarketTrade[] {
  return ((payload?.impliedValues ?? []) as any[])
    .map(t => ({ date: isoDay(t?.date), with: names(t?.side1), for: names(t?.side2), implied: Math.round(Number(t?.value) || 0) }))
    .filter(t => t.with.length && t.for.length)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit)
}

/** His market value day by day, oldest first. */
export const valueHistory = (payload: any): ValuePoint[] =>
  ((payload?.historicalValues ?? []) as any[]).map(p => ({ date: isoDay(p?.date), value: Number(p?.value) || 0 })).sort((a, b) => a.date.localeCompare(b.date))
