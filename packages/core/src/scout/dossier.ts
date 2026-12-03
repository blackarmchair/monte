// A manager's dossier: the reads scouting takes from their events, each with how much there is
// behind it and which trades those are. Nothing here needs a price: who they hold, what they
// trade for and away, the shape and timing of their deals, and how they stand across leagues.
//
// Only completed trades are public, so every read is of what they said yes to; offers they turned
// down never show. Redraft and keeper leagues count for behaviour (who proposes, how fast, how
// often) and never for which players or kinds of player they like.
import { isSkill, playerName, type LeagueRef, type ScoutEvents, type ScoutMeta, type ScoutTrade } from './events'
import { priceRead, priceTrade, tradesToPrice, type PriceRead } from './prices'
import { draftRead, faabRead, type DraftRead, type FaabRead } from './habits'

export type Sample = { level: 0 | 1 | 2 | 3; label: 'Too few' | 'Thin' | 'Fair' | 'Solid'; n: number }
/** `n` events against the counts where a read becomes thin, fair and solid. */
export function sampleOf(n: number, [thin, fair, solid]: [number, number, number]): Sample {
  if (n >= solid) return { level: 3, label: 'Solid', n }
  if (n >= fair) return { level: 2, label: 'Fair', n }
  if (n >= thin) return { level: 1, label: 'Thin', n }
  return { level: 0, label: 'Too few', n }
}
export const sampleDots = (s: Sample) => '●'.repeat(s.level) + '○'.repeat(3 - s.level)

const TRADES: [number, number, number] = [3, 6, 12]
const LEAGUES: [number, number, number] = [2, 4, 6]

export type GuyRow = {
  id: string
  name: string
  pos: string
  team: string
  /** dynasty teams of theirs that hold him, of how many */
  held: number
  of: number
  /** dynasty leagues where they traded for him */
  tradedFor: number
  tradeIds: string[]
}
export type FadeRow = { id: string; name: string; pos: string; team: string; /** dynasty leagues where they traded him away */ sold: number; held: number; tradeIds: string[] }
/** `lean`: more (+1) or less (−1) of it than the teams around them; `subject`: the position or NFL team. */
export type TypeNote = { key: string; kind: 'pos' | 'age' | 'youth' | 'team'; lean: 1 | -1; subject?: string; title: string; detail: string }
export type Mode = 'contend' | 'middle' | 'rebuild'

export type Dossier = {
  userId: string
  asOf: string
  seasons: string[]
  counts: { teamsNow: number; dynastyNow: number; leagueSeasons: number; trades: number; dynastyTrades: number }
  /** leagues that couldn't be read this time */
  failed: number
  /** at least one of their teams has a co-owner, so some of this is two people */
  coOwned: boolean
  archetype: { label: string; why: string }
  headline: string
  guys: GuyRow[]
  fades: FadeRow[]
  types: TypeNote[]
  /** how they behave at the table, from every league */
  table: {
    sample: Sample
    /** share of their trades they sent (of those where Sleeper says who did) */
    proposedPct: number | null
    counterPct: number | null
    /** median hours to accept an offer sent to them */
    answerHours: number | null
    proposedIds: string[]
    answeredIds: string[]
  }
  activity: { tradesPerLeagueSeason: number; lastMoveAt: number | null; lastTradeAt: number | null }
  /** the shape of their dynasty trades */
  shape: {
    sample: Sample
    consolidatePct: number
    spreadPct: number
    /** picks gained per trade (negative: picks given) */
    picksNet: number
    firstsNet: number
    /** how much younger (−) or older (+) the players they get are than the ones they give, in years */
    ageDelta: number | null
    posNet: Record<string, number>
    ids: { consolidated: string[]; spread: string[]; pickBuys: string[]; pickSells: string[]; younger: string[]; older: string[] }
  }
  posture: { contend: number; middle: number; rebuild: number; leagues: Array<{ league: LeagueRef; mode: Mode; wins: number; losses: number }> }
  trades: ScoutTrade[]
  /** this year's trades against the market on the day; null when too few could be priced (scout/prices.ts) */
  prices: PriceRead | null
  /** how they bid on waivers, from every league; null with too few bids (scout/habits.ts) */
  faab: FaabRead | null
  /** what they take in rookie drafts; null with too few picks */
  draft: DraftRead | null
  /** skill players they picked up off waivers or as free agents in dynasty leagues lately, newest first (the radar) */
  recentAdds: Array<{ id: string; name: string; pos: string; team: string; at: number; league: LeagueRef }>
}

/** How far back `recentAdds` goes. */
export const RECENT_ADDS_DAYS = 14

const POS = ['QB', 'RB', 'WR', 'TE']
const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
const pct = (x: number) => `${Math.round(x * 100)}%`
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

type Tally = Map<string, { leagues: Set<string>; ids: string[] }>
/** Each skill player they traded for (`got`) or away (`gave`) in dynasty leagues, by league. */
function tally(ev: ScoutEvents, side: 'got' | 'gave'): Tally {
  const out: Tally = new Map()
  for (const t of ev.trades)
    if (t.league.dynasty)
      for (const a of t[side])
        if (a.kind === 'player' && isSkill(a.pos)) {
          const b = out.get(a.id) ?? { leagues: new Set<string>(), ids: [] }
          // A league carried over the seasons is one league.
          b.leagues.add(t.league.name || t.league.id)
          b.ids.push(t.id)
          out.set(a.id, b)
        }
  return out
}

/** Players held across enough of their dynasty teams, or traded for more than once: they pay up for these. */
export function theirGuys(ev: ScoutEvents, meta: ScoutMeta): GuyRow[] {
  const holds = ev.holds.filter(h => h.league.dynasty)
  const of = holds.length
  const held = new Map<string, number>()
  for (const h of holds) for (const id of new Set(h.players)) if (isSkill(meta[id]?.position)) held.set(id, (held.get(id) ?? 0) + 1)
  const bought = tally(ev, 'got')
  const sold = tally(ev, 'gave')
  const rows: GuyRow[] = []
  for (const id of new Set([...held.keys(), ...bought.keys()])) {
    const h = held.get(id) ?? 0
    const b = bought.get(id)
    const tradedFor = b?.leagues.size ?? 0
    // Holding someone twice happens by chance across a few leagues; three times, or twice with a
    // trade to get him, is a choice.
    const collects = h / Math.max(1, of) >= 0.4 && (h >= 3 || (h >= 2 && tradedFor >= 1))
    // A heavy trader buys and sells everyone: buying only counts when it outweighs the selling.
    const chases = tradedFor >= 2 && tradedFor > (sold.get(id)?.leagues.size ?? 0)
    if (!collects && !chases) continue
    const p = meta[id]
    rows.push({ id, name: playerName(id, p), pos: p?.position ?? '', team: p?.team ?? '', held: h, of, tradedFor, tradeIds: b?.ids ?? [] })
  }
  return rows.sort((a, b) => b.held + b.tradedFor - (a.held + a.tradedFor) || b.held - a.held || a.name.localeCompare(b.name)).slice(0, 12)
}

/** Players they traded away in more than one dynasty league and hardly hold now. */
export function theirFades(ev: ScoutEvents, meta: ScoutMeta): FadeRow[] {
  const holds = ev.holds.filter(h => h.league.dynasty)
  const heldIn = (id: string) => holds.filter(h => h.players.includes(id)).length
  const sold = tally(ev, 'gave')
  const bought = tally(ev, 'got')
  return [...sold.entries()]
    // Sold more often than bought, and all but gone from their teams.
    .filter(([id, s]) => s.leagues.size >= 2 && s.leagues.size > (bought.get(id)?.leagues.size ?? 0) && heldIn(id) <= Math.floor(holds.length * 0.2))
    .map(([id, s]) => ({ id, name: playerName(id, meta[id]), pos: meta[id]?.position ?? '', team: meta[id]?.team ?? '', sold: s.leagues.size, held: heldIn(id), tradeIds: s.ids }))
    .sort((a, b) => b.sold - a.sold || a.name.localeCompare(b.name))
    .slice(0, 8)
}

const POS_GAP = 0.06
const AGE_GAP = 0.8
const YOUTH_GAP = 0.07
const TEAM_LIFT = 2.5
const TEAM_MIN = 5

/**
 * The kinds of player they collect, against the other teams in the same leagues. `weigh` weighs
 * a player (today's market value: these are today's rosters); without it every player counts once.
 */
export function theirTypes(ev: ScoutEvents, meta: ScoutMeta, weigh: (id: string) => number = () => 1): TypeNote[] {
  const holds = ev.holds.filter(h => h.league.dynasty)
  if (holds.length < 2) return []
  const shape = (rosters: string[][]) => {
    const pos: Record<string, number> = {}
    const teams = new Map<string, number>()
    let w = 0
    let ageW = 0
    let ageSum = 0
    let youth = 0
    let n = 0
    for (const r of rosters)
      for (const id of r) {
        const p = meta[id]
        if (!isSkill(p?.position)) continue
        const v = Math.max(0, weigh(id))
        pos[p!.position!] = (pos[p!.position!] ?? 0) + v
        w += v
        if (p?.age != null) {
          ageSum += p.age * v
          ageW += v
        }
        if ((p?.years_exp ?? 9) <= 1) youth += v
        if (p?.team) teams.set(p.team, (teams.get(p.team) ?? 0) + 1)
        n++
      }
    return { pos, w, age: ageW ? ageSum / ageW : null, youth: w ? youth / w : 0, teams, n }
  }
  const mine = shape(holds.map(h => h.players))
  const base = shape(holds.flatMap(h => h.others))
  if (!mine.w || !base.w) return []
  const out: Array<TypeNote & { size: number }> = []
  for (const p of POS) {
    const a = (mine.pos[p] ?? 0) / mine.w
    const b = (base.pos[p] ?? 0) / base.w
    if (Math.abs(a - b) >= POS_GAP)
      out.push({ key: `pos-${p}`, kind: 'pos', lean: a > b ? 1 : -1, subject: p, title: a > b ? `Heavy at ${p}` : `Light at ${p}`, detail: `${pct(a)} of their roster value is ${p}, against ${pct(b)} for the teams around them.`, size: Math.abs(a - b) / POS_GAP })
  }
  if (mine.age != null && base.age != null && Math.abs(mine.age - base.age) >= AGE_GAP)
    out.push({ key: 'age', kind: 'age', lean: mine.age > base.age ? 1 : -1, title: mine.age < base.age ? 'Runs young' : 'Runs old', detail: `Their rosters average ${mine.age.toFixed(1)} years old by value, against ${base.age.toFixed(1)}.`, size: Math.abs(mine.age - base.age) / AGE_GAP })
  if (Math.abs(mine.youth - base.youth) >= YOUTH_GAP)
    out.push({ key: 'youth', kind: 'youth', lean: mine.youth > base.youth ? 1 : -1, title: mine.youth > base.youth ? 'Loads up on rookies and second-years' : 'Avoids rookies and second-years', detail: `${pct(mine.youth)} of their roster value is in a first or second season, against ${pct(base.youth)}.`, size: Math.abs(mine.youth - base.youth) / YOUTH_GAP })
  // One NFL team all over their rosters: counted in roster spots, since a homer keeps the backups too.
  const top = [...mine.teams.entries()].sort((a, b) => b[1] - a[1])[0]
  if (top && top[1] >= TEAM_MIN && mine.n && base.n) {
    const lift = top[1] / mine.n / Math.max(1e-9, (base.teams.get(top[0]) ?? 0) / base.n)
    // Always kept when found: it is a different kind of read from the roster-shape ones.
    if (lift >= TEAM_LIFT) out.push({ key: 'team', kind: 'team', lean: 1, subject: top[0], title: `Collects ${top[0]} players`, detail: `${top[1]} ${top[0]} players across ${holds.length} teams, ${lift >= 10 ? 'far more than' : `${lift.toFixed(1)}× what`} the teams around them hold.`, size: Infinity })
  }
  return out
    .sort((a, b) => b.size - a.size)
    .slice(0, 4)
    .map(({ size: _size, ...n }) => n)
}

export function tableRead(trades: ScoutTrade[]): Dossier['table'] {
  const known = trades.filter(t => t.proposed != null)
  const proposed = known.filter(t => t.proposed)
  const answered = known.filter(t => t.proposed === false)
  const lags = answered.map(t => t.lagHours).filter((h): h is number => h != null)
  return {
    sample: sampleOf(known.length, TRADES),
    proposedPct: known.length ? proposed.length / known.length : null,
    counterPct: known.length ? known.filter(t => t.counter).length / known.length : null,
    answerHours: lags.length >= 2 ? median(lags) : null,
    proposedIds: proposed.map(t => t.id),
    answeredIds: answered.map(t => t.id),
  }
}

/**
 * The three hours of the day they most often act in (send an offer, or accept one), when there
 * is a pattern: a third of their trades or more. `hourOf` is the viewer's clock.
 */
export function busyHours(trades: ScoutTrade[], hourOf: (ms: number) => number = ms => new Date(ms).getHours()): { from: number; to: number; share: number } | null {
  if (trades.length < 6) return null
  const by = Array<number>(24).fill(0)
  for (const t of trades) by[hourOf(t.actedAt)]++
  let best = 0
  let at = 0
  for (let h = 0; h < 24; h++) {
    const n = by[h] + by[(h + 1) % 24] + by[(h + 2) % 24]
    if (n > best) [best, at] = [n, h]
  }
  const share = best / trades.length
  return share >= 1 / 3 ? { from: at, to: (at + 3) % 24, share } : null
}

export function shapeRead(all: ScoutTrade[]): Dossier['shape'] {
  const trades = all.filter(t => t.league.dynasty)
  const n = trades.length
  const picks = (t: ScoutTrade, side: 'got' | 'gave', round?: number) => t[side].filter(a => a.kind === 'pick' && (round == null || a.round === round)).length
  const ages = (t: ScoutTrade, side: 'got' | 'gave') => t[side].flatMap(a => (a.kind === 'player' && a.age != null && isSkill(a.pos) ? [a.age] : []))
  const consolidated = trades.filter(t => t.got.length < t.gave.length)
  const spread = trades.filter(t => t.got.length > t.gave.length)
  const net = (t: ScoutTrade) => picks(t, 'got') - picks(t, 'gave')
  const deltas = trades.flatMap(t => {
    const a = mean(ages(t, 'got'))
    const b = mean(ages(t, 'gave'))
    return a != null && b != null ? [{ id: t.id, d: a - b }] : []
  })
  const posNet: Record<string, number> = {}
  for (const t of trades) {
    for (const a of t.got) if (a.kind === 'player' && isSkill(a.pos)) posNet[a.pos] = (posNet[a.pos] ?? 0) + 1
    for (const a of t.gave) if (a.kind === 'player' && isSkill(a.pos)) posNet[a.pos] = (posNet[a.pos] ?? 0) - 1
  }
  return {
    sample: sampleOf(n, TRADES),
    consolidatePct: n ? consolidated.length / n : 0,
    spreadPct: n ? spread.length / n : 0,
    picksNet: n ? trades.reduce((s, t) => s + net(t), 0) / n : 0,
    firstsNet: trades.reduce((s, t) => s + picks(t, 'got', 1) - picks(t, 'gave', 1), 0),
    ageDelta: deltas.length >= 3 ? Math.round(mean(deltas.map(x => x.d))! * 10) / 10 : null,
    posNet,
    ids: {
      consolidated: consolidated.map(t => t.id),
      spread: spread.map(t => t.id),
      pickBuys: trades.filter(t => net(t) > 0).map(t => t.id),
      pickSells: trades.filter(t => net(t) < 0).map(t => t.id),
      younger: deltas.filter(x => x.d <= -1).map(x => x.id),
      older: deltas.filter(x => x.d >= 1).map(x => x.id),
    },
  }
}

const MIN_GAMES = 4
/** By record alone: Monte's sim isn't run for every league a league-mate plays in. */
export function postureRead(ev: ScoutEvents): Dossier['posture'] {
  const leagues = ev.holds
    .filter(h => h.league.dynasty && h.wins + h.losses >= MIN_GAMES)
    .map(h => {
      const p = h.wins / (h.wins + h.losses)
      return { league: h.league, mode: (p >= 0.6 ? 'contend' : p <= 0.35 ? 'rebuild' : 'middle') as Mode, wins: h.wins, losses: h.losses }
    })
  const count = (m: Mode) => leagues.filter(l => l.mode === m).length
  return { contend: count('contend'), middle: count('middle'), rebuild: count('rebuild'), leagues }
}

function archetype(d: Pick<Dossier, 'guys' | 'shape' | 'activity' | 'counts'>): Dossier['archetype'] {
  const { shape, activity, counts } = d
  const rate = activity.tradesPerLeagueSeason
  if (counts.trades === 0 || rate < 0.75) return { label: 'Quiet', why: `${counts.trades} trade${counts.trades === 1 ? '' : 's'} across ${counts.leagueSeasons} league-season${counts.leagueSeasons === 1 ? '' : 's'}.` }
  const core = d.guys.filter(g => g.held >= 3 && g.held / g.of >= 0.5)
  if (core.length >= 3) return { label: 'Collector', why: `Holds ${core.length} players on half or more of their dynasty teams.` }
  if (shape.sample.level >= 2 && shape.picksNet >= 0.4) return { label: 'Pick buyer', why: `Gains ${shape.picksNet.toFixed(1)} picks a trade on average.` }
  if (shape.sample.level >= 2 && shape.picksNet <= -0.4) return { label: 'Pick seller', why: `Gives ${Math.abs(shape.picksNet).toFixed(1)} picks a trade on average.` }
  if (rate >= 5) return { label: 'Dealer', why: `About ${Math.round(rate)} trades per league each season.` }
  return { label: 'Balanced', why: 'No strong lean in how they trade.' }
}

const hoursText = (h: number) => (h < 1 ? 'under an hour' : h < 36 ? `about ${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}` : `about ${Math.round(h / 24)} days`)

function headline(d: Pick<Dossier, 'guys' | 'table' | 'shape' | 'counts' | 'fades'>): string {
  if (d.counts.trades < 3) return `Only ${d.counts.trades} trade${d.counts.trades === 1 ? '' : 's'} across ${d.counts.leagueSeasons} league-season${d.counts.leagueSeasons === 1 ? '' : 's'}: not much to read yet.`
  const out: string[] = []
  const t = d.table
  if (t.sample.level >= 1 && t.proposedPct != null) {
    const who = t.proposedPct >= 0.65 ? `Sends most of the offers in their trades (${pct(t.proposedPct)})` : t.proposedPct <= 0.35 ? `Mostly answers offers rather than sending them (sent ${pct(t.proposedPct)})` : 'Sends and answers offers about evenly'
    out.push(t.answerHours != null ? `${who}, and has accepted in ${hoursText(t.answerHours)}.` : `${who}.`)
  }
  const s = d.shape
  if (s.sample.level >= 1) {
    const bits = [
      s.picksNet >= 0.4 ? 'buys picks' : s.picksNet <= -0.4 ? 'sells picks' : null,
      s.ageDelta != null && s.ageDelta <= -1 ? 'gets younger' : s.ageDelta != null && s.ageDelta >= 1 ? 'gets older' : null,
    ].filter(Boolean)
    if (bits.length) out.push(`In dynasty trades: ${bits.join(', ')}.`)
  }
  const top = d.guys[0]
  if (top) out.push(top.held >= 2 ? `Holds ${top.name} on ${top.held} of ${top.of} dynasty teams${top.tradedFor ? `, and traded for him in ${top.tradedFor}` : ''}.` : `Has traded for ${top.name} in ${top.tradedFor} leagues.`)
  return out.join(' ') || 'No strong lean in how they trade.'
}

export function buildDossier(o: { userId: string; events: ScoutEvents; meta: ScoutMeta; seasons: string[]; failed: number; asOf: string; weigh?: (id: string) => number; now?: number; /** an asset's market value on a day in a 1QB or superflex league; null = unknown */ valueAt?: (key: string, day: string, superflex: boolean) => number | null }): Dossier {
  const ev = o.events
  const dynastyTrades = ev.trades.filter(t => t.league.dynasty)
  const counts = { teamsNow: ev.holds.length, dynastyNow: ev.holds.filter(h => h.league.dynasty).length, leagueSeasons: ev.leagueSeasons, trades: ev.trades.length, dynastyTrades: dynastyTrades.length }
  const activity = {
    tradesPerLeagueSeason: ev.leagueSeasons ? ev.trades.length / ev.leagueSeasons : 0,
    lastMoveAt: Math.max(ev.trades[0]?.actedAt ?? 0, ev.moves[0]?.at ?? 0) || null,
    lastTradeAt: ev.trades[0]?.at ?? null,
  }
  const core = { guys: theirGuys(ev, o.meta), fades: theirFades(ev, o.meta), table: tableRead(ev.trades), shape: shapeRead(ev.trades), activity, counts }
  return {
    userId: o.userId,
    asOf: o.asOf,
    seasons: o.seasons,
    failed: o.failed,
    coOwned: ev.holds.some(h => h.coOwned),
    ...core,
    types: theirTypes(ev, o.meta, o.weigh),
    posture: postureRead(ev),
    archetype: archetype(core),
    headline: headline(core),
    trades: ev.trades,
    prices: o.valueAt
      ? priceRead(
          tradesToPrice(ev.trades, new Date(o.now ?? Date.now()).toISOString().slice(0, 4)).flatMap(t => priceTrade(t, (key, day) => o.valueAt!(key, day, t.league.superflex)) ?? []),
          ev.trades,
          core.guys,
        )
      : null,
    faab: faabRead(ev.claims ?? [], o.meta),
    draft: draftRead(ev.picks ?? [], ev.draftBase ?? {}, o.meta),
    recentAdds: ev.moves
      .filter(m => m.kind === 'add' && m.league.dynasty && isSkill(o.meta[m.id]?.position) && (o.now ?? Date.now()) - m.at < RECENT_ADDS_DAYS * 86_400_000)
      .map(m => ({ id: m.id, name: playerName(m.id, o.meta[m.id]), pos: o.meta[m.id]?.position ?? '', team: o.meta[m.id]?.team ?? '', at: m.at, league: m.league })),
  }
}

/** A league in another manager's history, without its name when names are hidden. */
export const leagueLine = (l: LeagueRef, hide: boolean) =>
  [hide ? null : l.name, l.season, `${l.teams}-team`, l.superflex ? 'SF' : '1QB', l.tePremium > 0 ? `${l.tePremium} TEP` : null, l.dynasty ? null : 'redraft'].filter(Boolean).join(' · ')

export const assetLabel = (a: ScoutTrade['got'][number]) => (a.kind === 'player' ? a.name : `${a.season} ${['', '1st', '2nd', '3rd', '4th', '5th'][a.round] ?? `R${a.round}`}`)
