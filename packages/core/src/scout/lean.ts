// Scouting put to work on a trade: what a manager's dossier says about the price of one asset to
// them (fed into strategy.ts's demand model, alongside their team's direction and depth), and how
// to pitch the offer on the table. Every adjustment is small, carries its sentence, and only comes
// from a read with enough behind it.
import type { Asset } from '../tradeMath'
import { busyHours, type Dossier } from './dossier'

/** Multipliers on what this manager pays, by what scouting found. Modest: one manager's lean. */
export const LEAN = {
  /** held on several of their teams, or traded for more than once */
  guy: 1.06,
  /** and they have gone out and traded for him in more than one league */
  chased: 1.08,
  /** traded away in more than one league */
  fade: 0.94,
  /** a position they are heavy or light at across their teams */
  position: 1.03,
  /** young players for a manager who runs young (and veterans for one who runs old) */
  age: 1.03,
  /** players from the NFL team they collect */
  homer: 1.04,
  /** picks, for a manager who gains or gives them trade after trade */
  picks: 1.05,
}
const YOUNG = 24
const VET = 28
/** With enough priced trades for their guys, what they actually paid over the market replaces the flat figure, within these. */
const PREMIUM_MIN = 1.03
const PREMIUM_MAX = 1.12
const PREMIUM_TRADES = 3

export type LeanPart = { text: string; x: number }

/** What this manager pays over or under the market for an asset, with the reasons. `nm` names them. */
export function scoutLean(d: Dossier): (a: Asset, nm: string) => LeanPart[] {
  const guys = new Map(d.guys.map(g => [g.id, g]))
  const fades = new Map(d.fades.map(f => [f.id, f]))
  const types = d.types
  const picks = d.shape.sample.level >= 2 ? (d.shape.picksNet >= 0.4 ? 1 : d.shape.picksNet <= -0.4 ? -1 : 0) : 0
  const prem = d.prices?.guyPremium
  const paid = prem && prem.n >= PREMIUM_TRADES && prem.median > 0 ? Math.min(PREMIUM_MAX, Math.max(PREMIUM_MIN, 1 + prem.median)) : null
  return (a, nm) => {
    const out: LeanPart[] = []
    const add = (x: number, text: string) => out.push({ x, text })
    const less = (x: number) => 2 - x
    if (a.kind === 'pick') {
      if (picks > 0) add(LEAN.picks, `${nm} gains picks in trade after trade elsewhere`)
      if (picks < 0) add(less(LEAN.picks), `${nm} gives picks away in trade after trade elsewhere`)
      return out
    }
    const g = guys.get(a.id)
    const f = fades.get(a.id)
    if (g) {
      const held = g.held >= 2 ? `holds him on ${g.held} of ${g.of} teams` : null
      const bought = g.tradedFor >= 1 ? `traded for him in ${g.tradedFor} league${g.tradedFor === 1 ? '' : 's'}` : null
      const why = `${nm} ${[held, bought].filter(Boolean).join(' and ')}`
      if (paid) add(paid, `${why}, and has paid ${pct(prem!.median)} over the market for their guys`)
      else add(g.tradedFor >= 2 ? LEAN.chased : LEAN.guy, why)
    } else if (f) add(LEAN.fade, `${nm} has traded him away in ${f.sold} leagues`)
    for (const t of types) {
      if (t.kind === 'pos' && t.subject === a.pos) add(t.lean > 0 ? LEAN.position : less(LEAN.position), `${nm} is ${t.lean > 0 ? 'heavy' : 'light'} at ${a.pos} across their teams`)
      if (t.kind === 'team' && t.subject === a.team) add(LEAN.homer, `${nm} collects ${a.team} players`)
      if (t.kind === 'age' && a.age != null) {
        const young = a.age <= YOUNG
        const vet = a.age >= VET
        if (t.lean < 0 && young) add(LEAN.age, `${nm} runs young across their teams`)
        if (t.lean < 0 && vet) add(less(LEAN.age), `${nm} runs young across their teams`)
        if (t.lean > 0 && vet) add(LEAN.age, `${nm} runs old across their teams`)
        if (t.lean > 0 && young) add(less(LEAN.age), `${nm} runs old across their teams`)
      }
    }
    return out
  }
}

const pct = (x: number) => `${Math.round(x * 100)}%`
const clock = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`
const hours = (h: number) => (h < 1 ? 'under an hour' : h < 36 ? `about ${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}` : `about ${Math.round(h / 24)} days`)
const names = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

export type Pitch = { text: string; tone: 'good' | 'warn' | 'note' }

/**
 * How to put this offer to this manager: what in it suits how they trade, what cuts against it,
 * and when they tend to act. `give` is what you send them, `get` what you ask for. With nothing on
 * the table yet it is how they trade in general.
 */
export function pitch(d: Dossier, o: { give: Asset[]; get: Asset[]; hourOf?: (ms: number) => number }): Pitch[] {
  const out: Pitch[] = []
  const guys = new Map(d.guys.map(g => [g.id, g]))
  const fades = new Map(d.fades.map(f => [f.id, f]))
  const in_ = (xs: Asset[], m: Map<string, unknown>) => xs.filter(a => a.kind === 'player' && m.has(a.id)).map(a => a.name)

  const wantGuys = in_(o.get, guys)
  const giveGuys = in_(o.give, guys)
  const wantFades = in_(o.get, fades)
  const giveFades = in_(o.give, fades)
  if (wantGuys.length) out.push({ tone: 'warn', text: `${names(wantGuys)} ${wantGuys.length === 1 ? 'is one of their guys' : 'are their guys'}: expect to pay over the market.` })
  if (giveGuys.length) out.push({ tone: 'good', text: `${names(giveGuys)} ${giveGuys.length === 1 ? 'is one of their guys' : 'are their guys'}: you can ask for more.` })
  if (wantFades.length) out.push({ tone: 'good', text: `They have traded ${names(wantFades)} away elsewhere: likely available.` })
  if (giveFades.length) out.push({ tone: 'warn', text: `They have traded ${names(giveFades)} away elsewhere: they may not want ${giveFades.length === 1 ? 'him' : 'them'}.` })

  const s = d.shape
  if (s.sample.level >= 2 && o.give.length && o.get.length) {
    // From their side: they take `give` and send `get`.
    const fewerBack = o.give.length < o.get.length
    const moreBack = o.give.length > o.get.length
    if (s.consolidatePct >= 0.5) {
      if (fewerBack) out.push({ tone: 'good', text: `They come away with fewer pieces in ${pct(s.consolidatePct)} of their trades, as they would here.` })
      if (moreBack) out.push({ tone: 'warn', text: `They come away with fewer pieces in ${pct(s.consolidatePct)} of their trades; this hands them more. Lead with one asset.` })
    } else if (s.spreadPct >= 0.5) {
      if (moreBack) out.push({ tone: 'good', text: `They take more pieces back in ${pct(s.spreadPct)} of their trades, as they would here.` })
      if (fewerBack) out.push({ tone: 'warn', text: `They take more pieces back in ${pct(s.spreadPct)} of their trades; this asks them to consolidate.` })
    }
    const picksTo = o.give.filter(a => a.kind === 'pick').length - o.get.filter(a => a.kind === 'pick').length
    if (s.picksNet >= 0.4 && picksTo > 0) out.push({ tone: 'good', text: 'They gain picks in most of their trades, and this sends them picks.' })
    if (s.picksNet >= 0.4 && picksTo < 0) out.push({ tone: 'warn', text: 'They gain picks in most of their trades; this asks them for picks.' })
    if (s.picksNet <= -0.4 && picksTo < 0) out.push({ tone: 'good', text: 'They give picks in most of their trades, as this asks.' })
  }

  const t = d.table
  if (d.counts.trades < 3) out.push({ tone: 'note', text: `Only ${d.counts.trades} trade${d.counts.trades === 1 ? '' : 's'} in ${d.counts.leagueSeasons} league-seasons: an offer may sit.` })
  else if (t.sample.level >= 1 && t.proposedPct != null) {
    const speed = t.answerHours != null ? ` and has accepted in ${hours(t.answerHours)}` : ''
    if (t.proposedPct <= 0.35) out.push({ tone: 'note', text: `Rarely sends offers (${pct(t.proposedPct)} of their trades)${speed}: don't wait for one.` })
    else if (t.proposedPct >= 0.65) out.push({ tone: 'note', text: `Sends most of the offers in their trades (${pct(t.proposedPct)})${speed}.` })
    else if (speed) out.push({ tone: 'note', text: `Sends and answers about evenly${speed}.` })
    if (t.counterPct != null && t.counterPct >= 0.4) out.push({ tone: 'note', text: `${pct(t.counterPct)} of their trades came from a counter: leave room to be countered.` })
  }
  const p = d.prices
  if (p && p.sample.level >= 2) {
    if (p.winPct >= 0.6) out.push({ tone: 'warn', text: `Came out ahead at market value in ${pct(p.winPct)} of this year's trades: a marginal offer rarely gets through.` })
    else if (p.losePct >= 0.5) out.push({ tone: 'good', text: `Gave up market value in ${pct(p.losePct)} of this year's trades.` })
    if (p.medianGap <= 0.12) out.push({ tone: 'note', text: `Their trades land close to market value (typically ${pct(p.medianGap)} apart): price this on the market.` })
    else if (p.medianGap >= 0.3) out.push({ tone: 'note', text: `Their trades often land far from market value (typically ${pct(p.medianGap)} apart): the market is a loose guide to what they take.` })
  }
  const busy = busyHours(d.trades, o.hourOf)
  if (busy) out.push({ tone: 'note', text: `Most active ${clock(busy.from)}–${clock(busy.to)} your time.` })
  return out
}
