// A dynasty strategy as trade ideas. The board already holds the player opinions, so nothing
// here changes a value: these rules decide which assets are worth shopping or chasing, which
// assets never move, which partners to aim at, and how high the bar is. Every idea carries the
// rule behind it.
//
// The math is tradeMath's: your side on the sheet, theirs on the market, effective value, both
// sides must win. Their side is THIS manager's market, not the average one: demandModel() moves an
// asset's price for a team by its direction (contenders pay for veterans, rebuilders for picks and
// youth), its depth at the position, and starters it is missing this week. Ideas sell one asset at a time ("simplify, especially when selling") and buy one
// target at a time, each with an ask (the most you can take while they still say yes) and a
// settle (the most you can take while they clearly say yes).
import { ET_NOISE, eff, evaluate, findPackages, pickBar, type Asset, type EvalParams, type Package } from './tradeMath'

export type Phase = 'offseason' | 'drafting' | 'inSeason'
export type Mode = 'contend' | 'rebuild' | 'middle'

/** The one dated rule: no 1st of this draft leaves without an obvious win. */
export const HOLD_FIRST_SEASON = '2027'
/** Past these ages a sliding player is a falling knife. RB efficiency dies at 29. */
export const CLIFF: Record<string, number> = { QB: 34, RB: 28, WR: 30, TE: 30 }
/** RBs to sell while the market still pays, before the wall. */
export const RB_SELL_AGE = 26
/** Rebuilding: veterans at these ages go to contenders for picks. */
export const VET_AGE: Record<string, number> = { QB: 30, RB: 25, WR: 27, TE: 28 }
/** Sleeper statuses that mean "currently injured": stay away, value keeps sliding. */
const INJURED = new Set(['IR', 'PUP', 'NFI'])
/** Contend at or above this playoff chance, rebuild at or below. */
const CONTEND_PCT = 0.6
const REBUILD_PCT = 0.25
/** An idea must gain you at least this much effective value: the same size as the model's error bar. */
const MIN_GAIN = ET_NOISE
/** Rebuilding, a sell that brings back picks ranks ahead by this. */
const PICKS_BONUS = 250
/**
 * Demand multipliers on the market price, by a team's situation. Deliberately modest: the market
 * already prices the average manager, these are the lean of one. A team's total is capped to
 * DEMAND_CAP either way.
 */
export const DEMAND = {
  /** contender: veterans (VET_AGE) */
  contendVet: 1.08,
  /** contender: picks, which score nothing this year */
  contendPick: 0.92,
  /** rebuilder: veterans */
  rebuildVet: 0.9,
  /** rebuilder: young players (24 and under) */
  rebuildYouth: 1.05,
  /** rebuilder: picks */
  rebuildPick: 1.08,
  /** starters at the position under THIN of the league median */
  thin: 1.08,
  /** over STACKED of the median */
  stacked: 0.93,
  /** a starter at the position out this week (contenders and in-betweens) */
  hole: 1.06,
}
const DEMAND_CAP = 0.2
const THIN = 0.8
const STACKED = 1.25
const YOUTH_AGE = 24
/** The same "sell high / undervalued" threshold as the trade screen's market tag. */
const gapOf = (a: number, b: number) => a - b >= Math.max(250, 0.1 * b)

export type Reason = { rule: string; text: string }
export type StrategyTeam = {
  roster_id: number
  name: string
  wins: number
  losses: number
  full: boolean
  playoffPct: number | null
  /** starters out this week, by position */
  holes: Array<{ pos: string; name: string; status: string }>
}
export type StrategyCtx = {
  assets: Asset[]
  me: number
  teams: StrategyTeam[]
  phase: Phase
  /** your mode after any override */
  mode: Mode
  /** the next rookie draft's season */
  nextSeason: string
  teamCount: number
  gamma: number
  spotCost: number
  /** in-season positional PPG rank a player must beat to be a weekly starter in this league */
  starterLine: Record<string, number>
  /** what scouting says this manager pays over or under the market for an asset (scout/lean.ts) */
  scout?: ScoutDemand
  /** players their own teams have listed on Sleeper's trade block */
  block?: string[]
}
/** A manager's own lean on an asset, from how they trade in every league they play in. */
export type ScoutDemand = (a: Asset, rid: number, name: string) => Array<{ text: string; x: number }>
export type IdeaDeal = Package & { partner: number; give: Asset[] }
export type Idea = {
  kind: 'sell' | 'buy'
  asset: Asset
  reasons: Reason[]
  /** the most you can take and still get a yes */
  ask: IdeaDeal
  /** the most you can take and get a clear yes; null when it is the ask */
  settle: IdeaDeal | null
  /** why this partner */
  partnerWhy: string[]
  notes: string[]
}

const mineOf = (a: Asset) => a.mine ?? a.sheet

export const MODE_LABEL: Record<Mode, string> = { contend: 'Contend', middle: 'In between', rebuild: 'Rebuild' }
/** What the calendar means for trades right now. */
/**
 * Sleeper's `trade_deadline` is the last week trades go through (99 means none), so trades close
 * once the NFL week moves past it, and stay closed through the playoffs until the league rolls over.
 */
export type TradeDeadline = { week: number | null; closed: boolean; weeksLeft: number | null }

export function tradeDeadline(league: any, nflWeek: number | null): TradeDeadline {
  const dl = Number(league?.settings?.trade_deadline)
  if (!Number.isFinite(dl) || dl <= 0 || dl >= 99) return { week: null, closed: false, weeksLeft: null }
  const live = league?.status === 'in_season' || league?.status === 'post_season'
  if (!live || nflWeek == null) return { week: dl, closed: false, weeksLeft: null }
  return { week: dl, closed: nflWeek > dl, weeksLeft: Math.max(0, dl - nflWeek) }
}

/** One line for the Trade screens, or null when the deadline is nowhere near. */
export function deadlineNote(d: TradeDeadline): string | null {
  if (d.week == null) return null
  if (d.closed) return `Trades are closed: the deadline was week ${d.week}. Ideas still show, for planning the offseason.`
  if (d.weeksLeft === 0) return `Trade deadline is this week (week ${d.week}).`
  if (d.weeksLeft != null && d.weeksLeft <= 3) return `Trade deadline: week ${d.week}, ${d.weeksLeft} week${d.weeksLeft === 1 ? '' : 's'} away.`
  return null
}

export const PHASE_LINE: Record<Phase, string> = {
  inSeason: 'In season: buy picks ahead of the rookie draft, sell into contenders’ temporary holes, and don’t panic.',
  drafting: 'Rookie draft: sell picks into rookie fever, and trade out for veterans while they’re cheapest.',
  offseason: 'Offseason: buy picks now, ahead of the rookie draft and ideally before the NFL Draft.',
}

// --------------------------------------------------------------------------- direction
export function teamMode(t: { wins: number; losses: number; playoffPct: number | null }, phase: Phase): { mode: Mode; why: string } {
  if (phase === 'inSeason') {
    if (t.wins === 0 && t.losses >= 4) return { mode: 'rebuild', why: `0-${t.losses}: time to pivot hard` }
    if (t.playoffPct != null) {
      // a rounded 0% or 100% is said in words: a bare "0%" reads as a number that failed to load
      const whole = Math.round(t.playoffPct * 100)
      const pct = whole <= 0 ? 'all but out of the playoffs' : whole >= 100 ? 'all but in the playoffs' : `${whole}% to make the playoffs`
      if (t.playoffPct >= CONTEND_PCT) return { mode: 'contend', why: pct }
      if (t.playoffPct <= REBUILD_PCT) return { mode: 'rebuild', why: pct }
      return { mode: 'middle', why: pct }
    }
    return { mode: 'middle', why: 'no pick-odds run yet' }
  }
  return { mode: 'middle', why: 'offseason: set it yourself' }
}

// --------------------------------------------------------------------------- hard rules
/** Why this pick never leaves in an idea (and draws a warning in the builder), or null. */
export function heldPick(a: Asset, me: number, nextSeason: string): string | null {
  if (a.kind !== 'pick' || a.round !== 1) return null
  if (a.season === HOLD_FIRST_SEASON) return `Hold: no ${HOLD_FIRST_SEASON} 1st leaves without an obvious win.`
  if (a.originalOwner === me) return 'Hold: never trade your own future 1st without an obvious win.'
  if (Number(a.season) > Number(nextSeason)) return 'Hold: 1sts this far out almost never return fair value.'
  return null
}

/** The bar a deal giving away future picks must clear, in effective value (0 when it gives none). */
export function futureBar(give: Asset[], gamma: number): number {
  return pickBar(give.filter(a => a.kind === 'pick').reduce((s, a) => s + eff(mineOf(a), gamma), 0))
}

/** Every warning the builder shows for a give basket. */
export function giveWarnings(give: Asset[], me: number, nextSeason: string): string[] {
  const out = give.map(a => heldPick(a, me, nextSeason)).filter((w): w is string => !!w)
  if (give.some(a => a.kind === 'pick' && !heldPick(a, me, nextSeason)))
    out.push('Future picks out: it takes an obvious, clear win for these, not “meh” or “just okay.”')
  return [...new Set(out)]
}

// --------------------------------------------------------------------------- signals
/** Why NOT to take this player on, or null. */
export function avoid(a: Asset, mode: Mode): string | null {
  if (a.kind !== 'player') return null
  if (a.injury && INJURED.has(a.injury)) return 'Currently injured: return to play isn’t return to performance, and the value tends to keep sliding.'
  if (a.age != null && a.age >= (CLIFF[a.pos] ?? 99) && (a.trend ?? 0) <= 0) return `${a.pos} at ${a.age}, past the age cliff: don’t catch a falling knife.`
  if (mode === 'rebuild' && a.pos === 'RB') return 'Rebuilding: don’t target RBs. Their value is the most fickle and the wall comes earliest.'
  if (mode === 'rebuild' && a.age != null && a.age >= (VET_AGE[a.pos] ?? 99)) return 'Rebuilding: don’t pay for veterans. Their value won’t last until you’re contending.'
  return null
}

export function sellReasons(a: Asset, c: StrategyCtx): Reason[] {
  const out: Reason[] = []
  const m = mineOf(a)
  if (a.market != null && gapOf(a.val, m))
    out.push({ rule: 'Sell high', text: `The market pays ${Math.round((a.val / Math.max(m, 1) - 1) * 100)}% more than the sheet’s value.` })
  if (a.kind === 'player') {
    const knife = avoid(a, 'middle')
    if (knife && a.market != null) out.push({ rule: 'Someone else’s problem', text: knife.replace(': don’t catch a falling knife.', '. Sell before it falls further.') })
    if (a.pos === 'RB' && a.age != null && a.age >= RB_SELL_AGE && a.val >= 0.9 * m && !knife)
      out.push({ rule: 'RB age wall', text: `RB at ${a.age}: sell while the market still pays. Rushing efficiency dies at 29.` })
    if (c.mode === 'rebuild' && a.age != null && a.age >= (VET_AGE[a.pos] ?? 99) && !out.some(r => r.rule === 'RB age wall'))
      out.push({ rule: 'Rebuild', text: 'Rebuilding: turn veterans into future picks, aimed at teams off to strong starts.' })
  }
  if (a.kind === 'pick' && c.phase === 'drafting' && a.season === c.nextSeason)
    out.push({ rule: 'Rookie fever', text: 'Picks are never worth more than during the rookie draft. Sell into it, or trade out for a veteran.' })
  return out
}

export const BLOCK_RULE = 'On the block'

export function buyReasons(a: Asset, c: StrategyCtx): Reason[] {
  const out: Reason[] = []
  const m = mineOf(a)
  // Listed by his own team: a reason to ask, though the deal still has to be one you win.
  if (a.kind === 'player' && c.block?.includes(a.id)) out.push({ rule: BLOCK_RULE, text: 'His team listed him on their trade block in Sleeper, so they’re open to moving him.' })
  if (a.market != null && gapOf(m, a.val))
    out.push({ rule: 'Undervalued', text: `The market is ${Math.round((1 - a.val / Math.max(m, 1)) * 100)}% below the sheet’s value.` })
  if (a.kind === 'pick') {
    if (c.phase !== 'drafting' && m >= 0.9 * a.val) {
      out.push(
        Number(a.season) > Number(c.nextSeason)
          ? { rule: 'Future picks', text: 'Future picks are often given away for nothing. Buy them a year or two early.' }
          : { rule: 'Picks before the draft', text: 'Buy picks before the rookie draft (ideally before the NFL Draft); flip them during it.' },
      )
      if (c.teamCount < 12 && m > a.val)
        out.push({ rule: 'League size', text: `In a ${c.teamCount}-team league a ${a.round === 1 ? '1st' : 'pick'} is a higher pick than the market's 12-team price assumes.` })
    }
  } else {
    if (c.phase === 'inSeason' && a.yearsExp === 0 && (a.pos === 'WR' || a.pos === 'TE') && m >= a.val) {
      const line = c.starterLine[a.pos]
      if (a.ppgRank == null || (line && a.ppgRank > line))
        out.push({ rule: 'Slow-start rookie', text: 'Rookie WRs and TEs mostly break out in the second half. Buy before he’s a weekly starter.' })
    }
    if (c.phase === 'drafting' && (a.yearsExp ?? 0) >= 2 && m > a.val)
      out.push({ rule: 'Trade out for veterans', text: 'Rookie fever: productive veterans are cheaper during the rookie draft than at any other time.' })
  }
  return out
}

// --------------------------------------------------------------------------- search
/** Every 1- or 2-asset give from `pool` for a fixed get, both sides winning, best for you first. */
export function findGives(get: Asset[], pool: Asset[], p: EvalParams, limit = 12): Array<Package & { give: Asset[] }> {
  const out: Array<Package & { give: Asset[] }> = []
  const consider = (give: Asset[]) => {
    const v = evaluate(give, get, p)
    if (v.em > 0 && v.et > 0) out.push({ get, give, verdict: v })
  }
  for (let i = 0; i < pool.length; i++) {
    consider([pool[i]])
    for (let j = i + 1; j < pool.length; j++) consider([pool[i], pool[j]])
  }
  return out.sort((a, b) => b.verdict.em - a.verdict.em).slice(0, limit)
}

/** Ask and settle out of one partner's candidates (sorted best for you first), past the minimum gain
 *  and the future-pick bar. */
function askSettle(cands: IdeaDeal[], gamma: number): { ask: IdeaDeal; settle: IdeaDeal | null } | null {
  const ok = cands.filter(d => d.verdict.em > Math.max(MIN_GAIN, futureBar(d.give, gamma)))
  if (!ok.length) return null
  const ask = ok[0]
  const settle = ok.find(d => d.verdict.et > ET_NOISE) ?? null
  return { ask, settle: settle === ask ? null : settle }
}

/**
 * A short list for the empty side of a trade being built: deals they clearly say yes to first, then
 * coin flips, each best for you first. One deal per lead asset (the most valuable on the side being
 * filled), or the list is one player with five different throw-ins; `perPartner` does the same for
 * teams when shopping the whole league.
 */
export function shortlist(cands: IdeaDeal[], side: 'give' | 'get', gamma: number, limit: number, perPartner = limit): IdeaDeal[] {
  const clear = (d: IdeaDeal) => Number(d.verdict.et > ET_NOISE)
  const ok = cands
    .filter(d => d.verdict.et > 0 && d.verdict.em > Math.max(MIN_GAIN, futureBar(d.give, gamma)))
    .sort((a, b) => clear(b) - clear(a) || b.verdict.em - a.verdict.em)
  const leads = new Set<string>()
  const perTeam = new Map<number, number>()
  const out: IdeaDeal[] = []
  for (const d of ok) {
    if (out.length === limit) break
    const lead = d[side].reduce((best, a) => (mineOf(a) > mineOf(best) ? a : best)).id
    const n = perTeam.get(d.partner) ?? 0
    if (leads.has(lead) || n >= perPartner) continue
    leads.add(lead)
    perTeam.set(d.partner, n + 1)
    out.push(d)
  }
  return out
}

/**
 * When no deal is a clear gain for you that they would take, the nearest ones: ranked by the worse-off side's result, so
 * whoever loses, loses least. A best guess to start from, not a recommendation. One per lead asset
 * and `perPartner` per team, as in shortlist.
 */
export function closest(cands: IdeaDeal[], side: 'give' | 'get', limit: number, perPartner = limit): IdeaDeal[] {
  const worse = (d: IdeaDeal) => Math.min(d.verdict.em, d.verdict.et)
  const leads = new Set<string>()
  const perTeam = new Map<number, number>()
  const out: IdeaDeal[] = []
  for (const d of [...cands].sort((a, b) => worse(b) - worse(a) || b.verdict.em - a.verdict.em)) {
    if (out.length === limit) break
    const lead = d[side].reduce((best, a) => (mineOf(a) > mineOf(best) ? a : best)).id
    const n = perTeam.get(d.partner) ?? 0
    if (leads.has(lead) || n >= perPartner) continue
    leads.add(lead)
    perTeam.set(d.partner, n + 1)
    out.push(d)
  }
  return out
}

/** Every one- and two-asset basket out of a pool, leaving out what is worth nothing to anyone. */
function baskets(pool: Asset[]): Asset[][] {
  const live = pool.filter(a => mineOf(a) > 0 || a.val > 0)
  const out: Asset[][] = []
  for (let i = 0; i < live.length; i++) {
    out.push([live[i]])
    for (let j = i + 1; j < live.length; j++) out.push([live[i], live[j]])
  }
  return out
}

/** Options for the empty side of a trade. `guess`: nothing passed shortlist (a clear gain for you that they'd take), so these are the nearest. */
export type Suggestions = { side: 'give' | 'get'; deals: IdeaDeal[]; guess: boolean }

const SUGGEST = 5
const SUGGEST_PER_TEAM = 2
const GUESSES = 3

/**
 * Build's options for the side still empty, priced like the trade itself so each shows the verdict
 * it opens with. The side you filled is your call; the side Monte fills keeps to the strategy (no
 * held picks, nobody you'd avoid). Deals where you both gain come first; with none, the closest.
 * Null when both sides are filled, both are empty, or the get side has no partner.
 */
export function suggest(c: {
  give: Asset[]
  get: Asset[]
  partner: number | null
  me: number
  assets: Asset[]
  teams: Array<{ roster_id: number; full: boolean }>
  meFull: boolean
  gamma: number
  spotCost: number
  mode: Mode
  nextSeason: string
  demandOf: (rid: number) => EvalParams['demand']
}): Suggestions | null {
  const params = (rid: number): EvalParams => ({ gamma: c.gamma, spotCost: c.spotCost, meFull: c.meFull, themFull: !!c.teams.find(t => t.roster_id === rid)?.full, demand: c.demandOf(rid) })
  const pick = (side: 'give' | 'get', cands: IdeaDeal[], perPartner: number): Suggestions => {
    const deals = shortlist(cands, side, c.gamma, SUGGEST, perPartner)
    return deals.length ? { side, deals, guess: false } : { side, deals: closest(cands, side, GUESSES, Math.min(perPartner, GUESSES)), guess: true }
  }
  if (c.get.length && !c.give.length && c.partner != null) {
    const partner = c.partner
    const p = params(partner)
    const pool = c.assets.filter(a => a.owner === c.me && mineOf(a) > 0 && !heldPick(a, c.me, c.nextSeason))
    return pick('give', baskets(pool).map(give => ({ give, get: c.get, partner, verdict: evaluate(give, c.get, p) })), SUGGEST)
  }
  if (c.give.length && !c.get.length) {
    const cands = c.teams
      .filter(t => t.roster_id !== c.me && (c.partner == null || t.roster_id === c.partner))
      .flatMap(t => {
        const p = params(t.roster_id)
        return baskets(c.assets.filter(a => a.owner === t.roster_id && !avoid(a, c.mode))).map(get => ({ give: c.give, get, partner: t.roster_id, verdict: evaluate(c.give, get, p) }))
      })
    return pick('get', cands, c.partner == null ? SUGGEST_PER_TEAM : SUGGEST)
  }
  return null
}

/** `parts` are the factors behind `mult`, each with its own multiple; `why` is them as text. */
export type Demand = { mult: number; why: string[]; parts: Array<{ text: string; x: number }> }

/**
 * How much more (or less) than the market each team pays for an asset, with the reasons. Strength
 * at a position is the market value of a team's would-be starters there (as many as the league
 * starts per team), against the league median.
 */
export function demandModel(c: { assets: Asset[]; teams: StrategyTeam[]; phase: Phase; starterLine: Record<string, number>; teamCount: number; scout?: ScoutDemand }) {
  const POS = ['QB', 'RB', 'WR', 'TE']
  const modes = new Map(c.teams.map(t => [t.roster_id, teamMode(t, c.phase)]))
  const strength = new Map<string, number>()
  for (const pos of POS) {
    const k = Math.max(1, Math.round((c.starterLine[pos] ?? 0) / Math.max(1, c.teamCount)))
    const tot = c.teams.map(t => {
      const v = c.assets
        .filter(a => a.owner === t.roster_id && a.pos === pos)
        .map(a => a.val)
        .sort((x, y) => y - x)
        .slice(0, k)
        .reduce((s, v) => s + v, 0)
      return [t.roster_id, v] as const
    })
    const sorted = tot.map(([, v]) => v).sort((x, y) => x - y)
    const median = sorted[Math.floor(sorted.length / 2)] || 1
    for (const [rid, v] of tot) strength.set(`${rid}:${pos}`, v / median)
  }
  const names = new Map(c.teams.map(t => [t.roster_id, t]))
  const cache = new Map<string, Demand>()
  return (a: Asset, rid: number): Demand => {
    const key = `${a.id}|${rid}`
    const hit = cache.get(key)
    if (hit) return hit
    const t = names.get(rid)
    const mode = modes.get(rid)?.mode ?? 'middle'
    let m = 1
    const parts: Demand['parts'] = []
    const pct = (x: number) => `${x > 1 ? '+' : '−'}${Math.round(Math.abs(x - 1) * 100)}%`
    const add = (x: number, text: string) => {
      m *= x
      parts.push({ text: `${text} (${pct(x)})`, x })
    }
    const nm = t?.name ?? 'They'
    if (a.kind === 'pick') {
      if (mode === 'contend') add(DEMAND.contendPick, `${nm} is contending: picks score nothing for them this year`)
      if (mode === 'rebuild') add(DEMAND.rebuildPick, `${nm} is rebuilding: picks are what they want`)
    } else {
      const vet = a.age != null && a.age >= (VET_AGE[a.pos] ?? 99)
      const young = a.age != null && a.age <= YOUTH_AGE
      if (mode === 'contend' && vet) add(DEMAND.contendVet, `${nm} is contending: veterans are worth more to them`)
      if (mode === 'rebuild' && vet) add(DEMAND.rebuildVet, `${nm} is rebuilding: veterans are worth less to them`)
      if (mode === 'rebuild' && young) add(DEMAND.rebuildYouth, `${nm} is rebuilding: young players are worth more to them`)
      const st = strength.get(`${rid}:${a.pos}`)
      if (st != null && st < THIN) add(DEMAND.thin, `${nm} is thin at ${a.pos}`)
      else if (st != null && st > STACKED) add(DEMAND.stacked, `${nm} is already stacked at ${a.pos}`)
      const hole = mode !== 'rebuild' && t?.holes.find(h => h.pos === a.pos && h.name !== a.name)
      if (hole) add(DEMAND.hole, `${nm} is without ${hole.name} (${hole.status}) this week`)
    }
    // The person, after the situation: who they hold and chase everywhere, inside the same cap.
    for (const q of c.scout?.(a, rid, nm) ?? []) add(q.x, q.text)
    const out = { mult: Math.min(1 + DEMAND_CAP, Math.max(1 - DEMAND_CAP, m)), why: parts.map(q => q.text), parts }
    cache.set(key, out)
    return out
  }
}

/**
 * Two linked trades: your X to one team for Y, then Y to another team for Z. Each step is an
 * ordinary two-team offer; the chain exists because the two teams value Y differently.
 */
export type Chain = {
  first: IdeaDeal
  second: IdeaDeal
  /** your effective gain over both steps */
  total: number
  /** the best you could do selling X directly, one step */
  direct: number
  why: string[]
}
export type Ideas = { mode: Mode; sells: Idea[]; buys: Idea[]; chains: Chain[] }

/** A chain must beat selling X directly by more than the model's error bar, or the extra step is noise. */
const CHAIN_EDGE = ET_NOISE
/** Only middle assets some other team values this much more than the seller does. */
const CHAIN_SPREAD = 1.05
/** Your assets shopped as a chain's first leg, highest value first. */
const CHAIN_TOP = 12

export function buildIdeas(c: StrategyCtx, limit = 8): Ideas {
  const held = (a: Asset) => !!heldPick(a, c.me, c.nextSeason)
  const mine = c.assets.filter(a => a.owner === c.me && mineOf(a) > 0)
  const demand = demandModel(c)
  const params = (t: StrategyTeam): EvalParams => ({
    gamma: c.gamma,
    spotCost: c.spotCost,
    meFull: !!c.teams.find(x => x.roster_id === c.me)?.full,
    themFull: t.full,
    demand: a => demand(a, t.roster_id).mult,
  })
  const partners = c.teams.filter(t => t.roster_id !== c.me)
  const depthNote = (d: IdeaDeal) =>
    c.phase === 'inSeason' && c.mode === 'contend' && d.give.length > d.get.length
      ? ['Thins your depth: it takes more depth than it looks to get through a season.']
      : []

  // Sell: each asset you'd move, shopped alone to every partner; you take nothing you'd avoid.
  const sells: Array<Idea & { score: number }> = []
  for (const a of mine) {
    if (held(a)) continue
    const reasons = sellReasons(a, c)
    if (!reasons.length) continue
    let best: (Idea & { score: number }) | null = null
    for (const t of partners) {
      const pool = c.assets.filter(x => x.owner === t.roster_id && !avoid(x, c.mode))
      const cands = findPackages([a], pool, params(t), 40).map(p => ({ ...p, partner: t.roster_id, give: [a] }))
      const as = askSettle(cands, c.gamma)
      if (!as) continue
      // Only what makes them pay more is a reason to sell to them.
      const partnerWhy = demand(a, t.roster_id).parts.filter(q => q.x > 1).map(q => q.text)
      const wantsPicks = c.mode === 'rebuild' && as.ask.get.some(g => g.kind === 'pick')
      const score = as.ask.verdict.em + (wantsPicks ? PICKS_BONUS : 0)
      if (!best || score > best.score) best = { kind: 'sell', asset: a, reasons, ...as, partnerWhy, notes: depthNote(as.ask), score }
    }
    if (best) sells.push(best)
  }

  // Buy: each target worth chasing, paid for out of what you can give.
  const givePool = mine.filter(a => !held(a))
  const buys: Array<Idea & { score: number }> = []
  for (const t of partners) {
    for (const a of c.assets) {
      if (a.owner !== t.roster_id || avoid(a, c.mode)) continue
      const reasons = buyReasons(a, c)
      if (!reasons.length) continue
      const cands = findGives([a], givePool, params(t), 40).map(p => ({ ...p, partner: t.roster_id }))
      const as = askSettle(cands, c.gamma)
      if (!as) continue
      buys.push({ kind: 'buy', asset: a, reasons, ...as, partnerWhy: demand(a, t.roster_id).parts.filter(q => q.x < 1).map(q => q.text), notes: depthNote(as.ask), score: as.ask.verdict.em })
    }
  }

  const top = (xs: Array<Idea & { score: number }>) => xs.sort((x, y) => y.score - x.score).slice(0, limit).map(({ score: _, ...i }) => i)
  return { mode: c.mode, sells: top(sells), buys: top(buys), chains: buildChains(c, demand, params, held, limit) }
}

/** Per position, the PPG rank a weekly starter clears in this league: teams × (slots + flex share). */
export function starterLine(positions: string[], teams: number): Record<string, number> {
  const share: Record<string, Record<string, number>> = {
    QB: { QB: 1 },
    RB: { RB: 1 },
    WR: { WR: 1 },
    TE: { TE: 1 },
    FLEX: { RB: 0.4, WR: 0.5, TE: 0.1 },
    WRRB_FLEX: { RB: 0.5, WR: 0.5 },
    REC_FLEX: { WR: 0.7, TE: 0.3 },
    SUPER_FLEX: { QB: 0.9, RB: 0.04, WR: 0.05, TE: 0.01 },
  }
  const n: Record<string, number> = { QB: 0, RB: 0, WR: 0, TE: 0 }
  for (const p of positions) for (const [pos, s] of Object.entries(share[p] ?? {})) n[pos] += s
  return Object.fromEntries(Object.entries(n).map(([pos, k]) => [pos, Math.round(k * teams)]))
}

/**
 * Chains: X (yours) to B for Y, then Y to C for Z. Both steps must be a clear yes (two managers have
 * to agree, so no coin flips); step one alone must not lose you value on the sheet, so being
 * stuck holding Y is fine; and the whole must beat selling X directly by CHAIN_EDGE.
 */
function buildChains(
  c: StrategyCtx,
  demand: ReturnType<typeof demandModel>,
  params: (t: StrategyTeam) => EvalParams,
  held: (a: Asset) => boolean,
  limit: number,
): Chain[] {
  const partners = c.teams.filter(t => t.roster_id !== c.me)
  const poolOf = new Map(partners.map(t => [t.roster_id, c.assets.filter(a => a.owner === t.roster_id && !avoid(a, c.mode))]))
  const shop = c.assets
    .filter(a => a.owner === c.me && mineOf(a) > 0 && !held(a))
    .sort((a, b) => mineOf(b) - mineOf(a))
    .slice(0, CHAIN_TOP)
  // "Team #3 is contending: veterans are worth more to them (+8%)" -> "contending: veterans are worth more to them"
  const reasons = (a: Asset, t: StrategyTeam) => demand(a, t.roster_id).parts.map(q => q.text.replace(/ \([^)]*\)$/, '').replace(`${t.name} is `, '')).join('; ')
  const pct = (x: number) => `${Math.round(x * 100)}%`
  const out: Chain[] = []
  for (const x of shop) {
    // The bar: X's best direct sale to anyone, held to the same clear yes as each chain step.
    let direct = 0
    for (const t of partners) {
      const best = bestSale(x, poolOf.get(t.roster_id)!, params(t))
      if (best) direct = Math.max(direct, best.verdict.em)
    }
    let best: Chain | null = null
    for (const b of partners) {
      for (const y of poolOf.get(b.roster_id)!) {
        // You hold Y between the steps, so it must be a pick the rules let you flip.
        if (heldPick({ ...y, owner: c.me }, c.me, c.nextSeason)) continue
        const dB = demand(y, b.roster_id).mult
        const buyers = partners.filter(t => t.roster_id !== b.roster_id && demand(y, t.roster_id).mult >= dB * CHAIN_SPREAD)
        if (!buyers.length) continue
        const first = evaluate([x], [y], params(b))
        if (first.em < 0 || first.et <= ET_NOISE) continue
        for (const t of buyers) {
          const second = bestSale(y, poolOf.get(t.roster_id)!, params(t))
          if (!second) continue
          const total = first.em + second.verdict.em
          if (total < direct + CHAIN_EDGE || total < futureBar([y], c.gamma)) continue
          if (best && total <= best.total) continue
          const dT = demand(y, t.roster_id).mult
          best = {
            first: { get: [y], give: [x], verdict: first, partner: b.roster_id },
            second: { ...second, give: [y], partner: t.roster_id },
            total,
            direct,
            why: [
              `${b.name} values ${y.name} at ${pct(dB)} of the market${dB !== 1 ? `: ${reasons(y, b)}` : ''}.`,
              `${t.name} values him at ${pct(dT)}: ${reasons(y, t)}.`,
            ],
          }
        }
      }
    }
    if (best) out.push(best)
  }
  return out.sort((a, b) => b.total - b.direct - (a.total - a.direct)).slice(0, limit)
}

/**
 * The best 1- or 2-asset return for selling `a` alone where they clearly say yes: the same answer
 * as findPackages(...).find(et > ET_NOISE), without building and sorting every package. Each
 * asset's value to you and to them is computed once; the winner is re-scored by evaluate().
 */
function bestSale(a: Asset, pool: Asset[], p: EvalParams): Package | null {
  const me = pool.map(z => eff(mineOf(z), p.gamma))
  const them = pool.map(z => eff(z.val * (p.demand?.(z) ?? 1), p.gamma))
  const out = eff(mineOf(a), p.gamma)
  const inn = eff(a.val * (p.demand?.(a) ?? 1), p.gamma)
  const spot = p.meFull ? p.spotCost : 0
  let bi = -1
  let bj = -1
  let bem = 0
  for (let i = 0; i < pool.length; i++) {
    if (inn - them[i] > ET_NOISE && me[i] - out > bem) [bi, bj, bem] = [i, -1, me[i] - out]
    for (let j = i + 1; j < pool.length; j++) {
      const em = me[i] + me[j] - out - spot
      if (em > bem && inn - them[i] - them[j] > ET_NOISE) [bi, bj, bem] = [i, j, em]
    }
  }
  if (bi < 0) return null
  const get = bj < 0 ? [pool[bi]] : [pool[bi], pool[bj]]
  return { get, verdict: evaluate([a], get, p) }
}

/** The teams that pay over the market for an asset, the keenest first, with why. */
export function buyersFor(a: Asset, rids: number[], demand: (a: Asset, rid: number) => Demand): Array<{ rid: number; mult: number; why: string[] }> {
  return rids
    .filter(rid => rid !== a.owner)
    .map(rid => {
      const d = demand(a, rid)
      return { rid, mult: d.mult, why: d.parts.filter(q => q.x > 1).map(q => q.text) }
    })
    .filter(b => b.mult > 1.005 && b.why.length > 0)
    .sort((x, y) => y.mult - x.mult)
}
