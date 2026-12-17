// How the Scouting tab words a dossier, shared by the desktop and phone Team pages. A tile with
// `ids` opens the trades behind it.
import { busyHours, sampleDots, type Dossier } from './dossier'

export type ScoutTile = { k: string; v: string; sub: string; ids?: string[] }
export type ScoutView = {
  /** what the dossier rests on, under the headline */
  basis: string
  table: ScoutTile[]
  shape: ScoutTile[]
  /** players in and out by position, when there is a lean */
  flows: string | null
  posture: string | null
  busy: string | null
  /** this year's trades against the market on the day; empty when too few could be priced */
  prices: ScoutTile[]
  /** how they bid on waivers, with a line by position; empty with too few bids */
  waivers: ScoutTile[]
  waiversBy: string | null
  /** what they take in rookie drafts, in sentences */
  draft: string[]
  caveats: string[]
}

const pct = (x: number) => `${Math.round(x * 100)}%`
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const signed = (x: number, digits = 1) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(digits)}`
const clock = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`
const span = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 36 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`)

export function ago(at: number | null, now = Date.now()): string {
  if (!at) return 'never'
  const days = Math.floor((now - at) / 86_400_000)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 60 ? `${days} days ago` : `${Math.round(days / 30)} months ago`
}

export function scoutView(d: Dossier, o: { now?: number; hourOf?: (ms: number) => number } = {}): ScoutView {
  const { table: t, shape: s, activity: a, posture: p, counts: c } = d
  const table: ScoutTile[] = []
  if (t.sample.level >= 1 && t.proposedPct != null) {
    table.push({ k: 'Sends the offer', v: pct(t.proposedPct), sub: `of ${plural(t.sample.n, 'trade')} ${sampleDots(t.sample)}`, ids: t.proposedIds })
    if (t.answerHours != null) table.push({ k: 'Accepts in', v: span(t.answerHours), sub: `median of ${plural(t.answeredIds.length, 'offer')} they took`, ids: t.answeredIds })
    if (t.counterPct != null && t.counterPct >= 0.15) table.push({ k: 'Counters', v: pct(t.counterPct), sub: 'of their trades came from a counter' })
  }
  table.push({ k: 'Trades', v: a.tradesPerLeagueSeason.toFixed(1), sub: 'per league each season' })
  table.push({ k: 'Last move', v: ago(a.lastMoveAt, o.now), sub: a.lastTradeAt ? `last trade ${ago(a.lastTradeAt, o.now)}` : 'no trades on record' })

  const shape: ScoutTile[] = []
  if (s.sample.level >= 1) {
    const cons = s.consolidatePct >= s.spreadPct
    shape.push(
      cons
        ? { k: 'Consolidates', v: pct(s.consolidatePct), sub: `fewer pieces back, of ${plural(s.sample.n, 'trade')} ${sampleDots(s.sample)}`, ids: s.ids.consolidated }
        : { k: 'Spreads out', v: pct(s.spreadPct), sub: `more pieces back, of ${plural(s.sample.n, 'trade')} ${sampleDots(s.sample)}`, ids: s.ids.spread },
    )
    shape.push({
      k: 'Picks',
      v: `${signed(s.picksNet)} a trade`,
      sub: s.firstsNet ? `${signed(s.firstsNet, 0)} first${Math.abs(s.firstsNet) === 1 ? '' : 's'} in all` : 'firsts even',
      ids: s.picksNet >= 0 ? s.ids.pickBuys : s.ids.pickSells,
    })
    if (s.ageDelta != null && Math.abs(s.ageDelta) >= 0.5) shape.push({ k: s.ageDelta <= 0 ? 'Gets younger' : 'Gets older', v: `${signed(s.ageDelta)} yrs`, sub: 'players in against players out', ids: s.ageDelta <= 0 ? s.ids.younger : s.ids.older })
  }
  const lean = Object.entries(s.posNet)
    .filter(([, n]) => Math.abs(n) >= 2)
    .sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))
  const prices: ScoutTile[] = []
  const pr = d.prices
  if (pr) {
    const dots = sampleDots(pr.sample)
    prices.push({ k: 'Came out ahead', v: pct(pr.winPct), sub: `of ${plural(pr.sample.n, 'priced trade')} ${dots}`, ids: pr.ids.won })
    prices.push({ k: 'Came out behind', v: pct(pr.losePct), sub: 'gave up more than a tenth', ids: pr.ids.lost })
    prices.push({ k: 'Typical edge', v: `${signed(pr.medianEdge * 100, 0)}%`, sub: pr.medianEdge >= 0 ? 'in their favour' : 'against them' })
    prices.push({ k: 'From the market', v: pct(pr.medianGap), sub: pr.medianGap <= 0.12 ? 'trades close to it' : pr.medianGap >= 0.3 ? 'trades far from it' : 'typical distance from even' })
    if (pr.guyPremium) {
      const over = pr.guyPremium.median >= 0
      prices.push({ k: 'For their guys', v: `${Math.round(Math.abs(pr.guyPremium.median) * 100)}% ${over ? 'over' : 'under'}`, sub: `the market, in ${plural(pr.guyPremium.n, 'trade')}`, ids: pr.ids.guyBuys })
    }
  }
  const waivers: ScoutTile[] = []
  const f = d.faab
  if (f) {
    waivers.push({ k: 'Typical bid', v: pct(f.medianPct), sub: `of a season's budget, ${plural(f.sample.n, 'bid')} ${sampleDots(f.sample)}` })
    waivers.push({ k: 'A high bid', v: pct(f.highPct), sub: 'four in five are under this' })
    waivers.push({ k: 'Claims won', v: pct(f.winPct), sub: 'of the claims they put in' })
    if (f.tokenPct >= 0.15) waivers.push({ k: 'Throwaway bids', v: pct(f.tokenPct), sub: 'at 1% of the budget or less' })
  }
  const byPos = f ? Object.entries(f.byPos).sort((x, y) => y[1].median - x[1].median) : []
  const dr = d.draft
  const draft: string[] = []
  if (dr) {
    for (const l of dr.leans) draft.push(`${l.lean > 0 ? 'Takes' : 'Passes on'} ${l.pos}s: ${pct(l.mine)} of their rookie picks, against ${pct(l.base)} of the picks in the drafts they were in.`)
    if (!dr.leans.length) draft.push(`No positional lean across ${plural(dr.sample.n, 'rookie pick')}.`)
  }
  const busy = busyHours(d.trades, o.hourOf)
  // Said as records, which is all this is: "contending" here read as a verdict on the roster, and
  // could contradict the team's own summary (starters and value) a tab away.
  const postureParts = [p.contend ? `winning in ${p.contend}` : null, p.middle ? `around even in ${p.middle}` : null, p.rebuild ? `losing in ${p.rebuild}` : null].filter(Boolean)
  return {
    basis: `From ${plural(c.teamsNow, 'team')} this season, ${plural(c.trades, 'trade')} and ${plural(c.leagueSeasons, 'league-season')} since ${d.seasons[d.seasons.length - 1]}.`,
    table,
    shape,
    flows: s.sample.level >= 1 && lean.length ? `Net players by position in their trades: ${lean.map(([pos, n]) => `${pos} ${signed(n, 0)}`).join(', ')}.` : null,
    posture: postureParts.length ? `By win-loss record alone, ${postureParts.join(', ')} of their dynasty leagues. A record isn’t roster strength.` : null,
    prices,
    waivers,
    waiversBy: byPos.length >= 2 ? `Typical bid by position: ${byPos.map(([p, x]) => `${p} ${pct(x.median)}`).join(', ')}.` : null,
    draft,
    busy: busy ? `Most of their trades happen ${clock(busy.from)}–${clock(busy.to)} your time (${pct(busy.share)}).` : null,
    caveats: [
      'Read from completed trades and current rosters, which are public. Offers they turned down aren’t.',
      pr ? 'Priced at FantasyCalc’s value on the day of each trade, this year’s dynasty trades only; a side is worth more as one star than as a bundle.' : null,
      c.dynastyTrades < c.trades ? 'Redraft and keeper leagues count for how they trade, never for which players they like.' : null,
      d.coOwned ? 'At least one of their teams has a co-owner, so some of this is two people.' : null,
      d.failed ? `${plural(d.failed, 'league')} couldn’t be read this time.` : null,
    ].filter((x): x is string => !!x),
  }
}

/** "WR · LAC · 3 of 6 teams": a guy's line under his name. */
export const guySub = (g: { pos: string; team: string; held: number; of: number }) => [g.pos, g.team, g.of ? `${g.held} of ${g.of} teams` : null].filter(Boolean).join(' · ')

/** A read worded about "them", said to the person it is about (your own team's Scouting tab). */
export const mirror = (text: string) =>
  text
    .replace(/\bTheir\b/g, 'Your')
    .replace(/\btheir\b/g, 'your')
    .replace(/\bthey\b/g, 'you')
    .replace(/\bthem\b/g, 'you')

/** A manager who comes out ahead in most of this year's priced trades. */
export const isSharp = (d: Dossier) => !!d.prices && d.prices.sample.level >= 2 && d.prices.winPct >= 0.6

/** The label beside a team on Standings: how its manager trades, in a word or two. */
export const scoutTag = (d: Dossier | undefined): string | null => (d ? [d.archetype.label, isSharp(d) ? 'sharp' : null].filter(Boolean).join(', ') : null)

const MANY: Record<string, string> = { Dealer: 'dealers', Collector: 'collectors', 'Pick buyer': 'pick buyers', 'Pick seller': 'pick sellers', Quiet: 'who rarely trade', Balanced: 'with no strong lean' }
const ONE: Record<string, string> = { Dealer: 'dealer', Collector: 'collector', 'Pick buyer': 'pick buyer', 'Pick seller': 'pick seller', Quiet: 'who rarely trades', Balanced: 'with no strong lean' }

/** The league's managers in one line: who is worth your time. Null until a few have been read. */
export function roomLine(ds: Dossier[]): string | null {
  if (ds.length < 3) return null
  const counts = new Map<string, number>()
  for (const d of ds) counts.set(d.archetype.label, (counts.get(d.archetype.label) ?? 0) + 1)
  const parts = [...counts].sort((a, b) => b[1] - a[1]).map(([label, n]) => `${n} ${(n === 1 ? ONE : MANY)[label] ?? label.toLowerCase()}`)
  const sharp = ds.filter(isSharp).length
  return `The room, from ${ds.length} managers read: ${parts.join(', ')}${sharp ? `; ${sharp} come${sharp === 1 ? 's' : ''} out ahead in most of their trades` : ''}.`
}
