// Grading a league's completed trades, and reading each manager's record from them. A trade is
// graded twice, on your sheet and on the market, in effective value (tradeMath's vacuum: no demand,
// no roster spots). The values are today's: your sheet keeps no history, so a grade says how the
// trade looks now, not how it looked the day it was made.
import type { TradeTx } from './leagueWeek'
import { pickAssetId } from './offers'
import { ET_NOISE, vacuum, type Asset } from './tradeMath'

export type TradeGrade = {
  txId: string
  /** the two rosters in it */
  rosters: [number, number]
  /** the roster ahead on your sheet, on the market; 'even' inside the error bar */
  sheet: number | 'even'
  market: number | 'even'
  /** how far ahead the side with more value is, in effective value (0 or more) */
  sheetEdge: number
  marketEdge: number
  /** the roster with more value on your sheet, before the pick rule; 'even' inside the error bar */
  sheetLead: number | 'even'
  /** the first roster's value less the second's, on each lens: signed, for adding up a manager's trades */
  sheetDiff: number
  marketDiff: number
  /** the sheet's call went to the side getting picks, because the other side's edge was too thin to pay them */
  pickRule: boolean
}

export type Graded = {
  grade: TradeGrade | null
  /** assets Monte has no value for (a player since dropped, a pick already used): no grade without them */
  missing: string[]
  /** three teams or more: not graded */
  multi: boolean
}

export function gradeTrade(tx: TradeTx, byId: Map<string, Asset>, gamma: number): Graded {
  if (tx.sides.length !== 2) return { grade: null, missing: [], multi: tx.sides.length > 2 }
  const missing: string[] = []
  const assets = (s: TradeTx['sides'][number]) => {
    const out: Asset[] = []
    for (const p of s.players) {
      const a = byId.get(p.id)
      if (a) out.push(a)
      else missing.push(p.name)
    }
    for (const p of s.picks) {
      const a = byId.get(pickAssetId(p))
      if (a) out.push(a)
      else missing.push(`${p.season} round ${p.round}`)
    }
    return out
  }
  const [sa, sb] = tx.sides
  const a = assets(sa)
  const b = assets(sb)
  if (missing.length || a.length + b.length === 0) return { grade: null, missing, multi: false }
  const v = vacuum(a, b, gamma)
  const who = (s: 'a' | 'b' | 'even') => (s === 'even' ? 'even' : s === 'a' ? sa.rosterId : sb.rosterId)
  return {
    grade: {
      txId: tx.id,
      rosters: [sa.rosterId, sb.rosterId],
      sheet: who(v.sheetWinner),
      market: who(v.marketWinner),
      sheetEdge: Math.abs(v.sheet.diff),
      marketEdge: Math.abs(v.market.diff),
      sheetLead: Math.abs(v.sheet.diff) <= ET_NOISE ? 'even' : v.sheet.diff > 0 ? sa.rosterId : sb.rosterId,
      sheetDiff: v.sheet.diff,
      marketDiff: v.market.diff,
      pickRule: v.pickRule != null,
    },
    missing: [],
    multi: false,
  }
}

export type GradeText = { title: string; line: string; tone: 'pos' | 'acc' | 'mute' }

/** The grade in words. `name` says a team; `me` is your roster, said as "you". */
export function gradeText(g: TradeGrade, name: (rosterId: number) => string, me?: number | null): GradeText {
  const who = (r: number) => (r === me ? 'you' : name(r))
  const won = (w: number | 'even', edge: number) => (w === 'even' ? 'even' : `${who(w)} by ${Math.round(edge).toLocaleString('en-US')}`)
  const n = (x: number) => Math.round(x).toLocaleString('en-US')
  // The pick rule: the side with more value didn't have enough more to be worth the picks it paid.
  if (g.pickRule && g.sheet !== 'even') {
    const lead = g.sheetLead === 'even' ? 'The players are even on your sheet' : `${g.sheetLead === me ? 'You have' : `${name(g.sheetLead)} has`} ${n(g.sheetEdge)} more in players on your sheet`
    return {
      title: g.sheet === me ? 'Your sheet likes your side' : `Your sheet likes ${name(g.sheet)}`,
      line: `${lead}, which isn’t enough to pay picks for, so the call goes to the side that got them. Market: ${won(g.market, g.marketEdge)}.`,
      tone: g.sheet === g.market ? 'pos' : 'acc',
    }
  }
  if (g.sheet === g.market)
    return g.sheet === 'even'
      ? { title: 'Even', line: 'Your sheet and the market both call it even.', tone: 'mute' }
      : { title: g.sheet === me ? 'You won' : `${name(g.sheet)} won`, line: `Your sheet and the market agree: ${won(g.sheet, g.sheetEdge)} on your sheet, ${Math.round(g.marketEdge).toLocaleString('en-US')} on the market.`, tone: 'pos' }
  return {
    title: g.sheet === 'even' ? 'Even on your sheet' : `Your sheet likes ${g.sheet === me ? 'your side' : name(g.sheet)}`,
    line: `Your sheet: ${won(g.sheet, g.sheetEdge)}. Market: ${won(g.market, g.marketEdge)}.`,
    tone: 'acc',
  }
}

type Tally = { won: number; lost: number; even: number }
export type ManagerRecord = {
  rosterId: number
  /** completed trades they were in */
  trades: number
  /** how many of those could be graded */
  graded: number
  sheet: Tally
  market: Tally
  /** effective value ahead (+) or behind (−) across their graded trades */
  sheetNet: number
  marketNet: number
}

/** Each manager's record across the league's completed trades, busiest first. */
export function managerRecords(txs: TradeTx[], grades: Map<string, Graded>): ManagerRecord[] {
  const by = new Map<number, ManagerRecord>()
  const at = (rid: number) => by.get(rid) ?? by.set(rid, { rosterId: rid, trades: 0, graded: 0, sheet: { won: 0, lost: 0, even: 0 }, market: { won: 0, lost: 0, even: 0 }, sheetNet: 0, marketNet: 0 }).get(rid)!
  for (const tx of txs) {
    const g = grades.get(tx.id)?.grade
    for (const s of tx.sides) {
      const r = at(s.rosterId)
      r.trades++
      if (!g) continue
      r.graded++
      const count = (w: number | 'even', tally: Tally) => void (w === 'even' ? tally.even++ : w === s.rosterId ? tally.won++ : tally.lost++)
      count(g.sheet, r.sheet)
      count(g.market, r.market)
      // Value as it is, not the pick rule's call: a rule that flips the winner doesn't move value.
      const sign = s.rosterId === g.rosters[0] ? 1 : -1
      r.sheetNet += sign * g.sheetDiff
      r.marketNet += sign * g.marketDiff
    }
  }
  return [...by.values()].sort((a, b) => b.trades - a.trades || b.sheetNet - a.sheetNet)
}

/** Fewer graded trades than this and a record is an anecdote. */
export const RECORD_MIN = 3
const tally = (t: Tally) => `${t.won}-${t.lost}${t.even ? `-${t.even}` : ''}`

/** "3-1 on your sheet · 1-2-1 on the market" */
export const recordLine = (r: ManagerRecord) => (r.graded ? `${tally(r.sheet)} on your sheet · ${tally(r.market)} on the market` : 'No trades Monte could grade')

/** What the record says about trading with them, or null when there's too little to say. */
export function recordRead(r: ManagerRecord): string | null {
  if (r.graded < RECORD_MIN) return null
  // Ahead or behind only when the value per trade clears the bar AND the record points the same
  // way: one lopsided deal, or a run of calls the pick rule made, isn't a habit.
  const BAR = 150
  const lean = (net: number, t: Tally) => (net / r.graded > BAR && t.won > t.lost ? 1 : net / r.graded < -BAR && t.lost > t.won ? -1 : 0)
  const s = lean(r.sheetNet, r.sheet)
  const m = lean(r.marketNet, r.market)
  if (s > 0 && m > 0) return 'Comes out ahead on your sheet and on the market. Expect to pay full price.'
  if (s < 0 && m < 0) return 'Comes out behind on your sheet and on the market. Tends to overpay to get a deal done.'
  if (s > 0) return 'Ends up with the players your sheet likes without winning on the market: they value players the way your sheet does, so your sheet’s favourites cost more here.'
  if (s < 0) return 'Gives up the players your sheet likes for what the market likes: a good place to buy your sheet’s favourites.'
  return 'No clear habit: their trades come out close to even, or point different ways.'
}
