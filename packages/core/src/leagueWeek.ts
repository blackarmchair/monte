// League tabs beyond Standings: this week's matchups with Monte's win chance, and the league's
// trades (completed from the public API, your pending offers from Sleeper's GraphQL with the
// session token).
//
// Win chance: Sleeper publishes none (not in REST, not in its GraphQL), so Monte estimates it.
// Every starter's points are his stat line times the league's scoring_settings, which reproduces
// Sleeper's own players_points exactly; projections are Sleeper's own weekly projection lines,
// scored the same way. A finished game counts as banked, a live one as banked plus half of what
// his projection says is still to come, an unplayed one as its projection. The spread is a normal
// curve with each unplayed starter carrying sd ≈ 55% of his projection (a live one half that).
import { pickOrder } from './draft'
import { gql } from './sleeperLineup'
import { userAvatar } from './values'

export type GameState = 'pre' | 'live' | 'done' | 'bye' | 'empty'

export type MatchPlayer = {
  id: string
  name: string
  pos: string
  team: string
  points: number
  proj: number
  state: GameState
  /** on the roster's IR or taxi squad today, so he can't be started; absent otherwise */
  off?: 'IR' | 'Taxi'
}

export type MatchSide = {
  rosterId: number
  team: string
  avatar: string | null
  /** points banked so far (Sleeper's own number) */
  points: number
  /** Monte's expected final */
  projected: number
  /** 0..1 */
  winPct: number
  starters: MatchPlayer[]
  /** everyone else on the roster this week (bench, IR, taxi), best projection first; absent on older data */
  bench?: MatchPlayer[]
}

export type Matchup = { id: number; sides: [MatchSide, MatchSide] }

/** Whether any starter on either side has played or is playing. Before then a matchup leads with
 *  projections, since every score is 0.0. */
export const hasKickedOff = (sides: readonly MatchSide[]): boolean =>
  sides.some(s => s.points > 0 || s.starters.some(p => p.state === 'live' || p.state === 'done'))

/** These sides' game is over: every starter has finished (or sat on a bye, or the slot was empty) and
 *  at least one played. From then on it reads as a result, with no odds, projections or lineup advice. */
export const isFinal = (sides: readonly MatchSide[]): boolean => {
  const all = sides.flatMap(s => s.starters)
  return all.some(p => p.state === 'done') && !all.some(p => p.state === 'pre' || p.state === 'live')
}

/** A win chance in words. A game still to be decided never reads a flat 0% or 100%. */
export const winLabel = (p: number): string => (p < 0.01 ? '<1%' : p > 0.99 ? '>99%' : `${Math.round(p * 100)}%`)

/** `playoffs`: the week is at or past the league's playoff start, where only bracket games pair up. */
export type LeagueWeek = {
  season: string
  week: number
  playoffs: boolean
  matchups: Matchup[]
  builtAt: string
  /** the league's starting slots in Sleeper's order (QB, RB, FLEX, SUPER_FLEX…), as `starters` are; absent on older data */
  slots?: string[]
  /** the week Sleeper is showing now, and the last one the league scores: what a week picker can offer */
  currentWeek?: number
  lastWeek?: number
}

export type TradeAssetMove = { id: string; name: string; pos: string; team: string }
export type TradePickMove = {
  season: string
  round: number
  /** roster the pick originally belonged to */
  orig: number
  /** who the pick was spent on, once it has been made (see withPickOutcomes); absent until then */
  became?: { id: string; name: string; pos: string; team: string; /** where it fell, e.g. "3.04" */ label: string }
}

export type TradeTx = {
  id: string
  status: 'proposed' | 'complete'
  /** ms since epoch */
  created: number
  week: number
  /** roster that sent the offer, when Sleeper says */
  creator: number | null
  /** rosters that have agreed so far */
  consenters: number[]
  /** what each roster receives */
  sides: Array<{ rosterId: number; players: TradeAssetMove[]; picks: TradePickMove[] }>
  /** on an open offer you sent: whether every other manager in it has read your DM with them since it
   *  went out (Sleeper has no "viewed" flag on an offer; its DM about the offer is the nearest sign).
   *  null when that couldn't be read; absent on anything else. */
  seen?: boolean | null
  /** when an open offer lapses (ms since epoch), if whoever sent it set a time; null or absent: it stays open */
  expiresAt?: number | null
}

/** When a raw Sleeper offer lapses, in ms, or null. Sleeper keeps `settings.expires_at` in seconds
 *  (sleeper-graphql docs: propose_trade expires_at); a value already in ms is taken as it is. */
export function offerExpiry(raw: any): number | null {
  const v = Number(raw?.settings?.expires_at)
  return v > 0 ? (v > 1e11 ? v : v * 1000) : null
}

export type LeagueTrades = {
  /** your open offers, sent and received; null when Sleeper isn't connected */
  pending: TradeTx[] | null
  /** why pending is null or partial */
  pendingNote: string | null
  /** completed trades this season, newest first */
  recent: TradeTx[]
}

type Meta = Record<string, any>
type Stats = Record<string, number>

/** A stat line in this league's scoring: Sleeper's own formula. */
export function leagueScore(stats: Stats | undefined, scoring: Record<string, number>): number {
  if (!stats) return 0
  let t = 0
  for (const k in stats) {
    const w = scoring[k]
    if (w != null && typeof stats[k] === 'number') t += stats[k] * w
  }
  return Math.round(t * 100) / 100
}

/** What a starter counts for in the expected final: banked, banked plus half the rest, or projection. */
export function expectedOf(s: MatchPlayer): number {
  if (s.state === 'done' || s.state === 'bye' || s.state === 'empty') return s.points
  if (s.state === 'live') return s.points + 0.5 * Math.max(0, s.proj - s.points)
  return s.proj
}

// Abramowitz–Stegun erf, good to 1.5e-7: plenty for a percentage.
function phi(z: number) {
  const x = Math.abs(z) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * x)
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2
}

const nameOf = (id: string, p: any) => (p ? (p.position === 'DEF' ? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || id : `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()) : id)

export function teamNames(rosters: any[], users: any[]) {
  const userOf = new Map(users.map(u => [u.user_id, u]))
  return new Map<number, { name: string; avatar: string | null }>(
    rosters.map(r => {
      const u = userOf.get(r.owner_id)
      return [r.roster_id, { name: u?.metadata?.team_name || u?.display_name || `Roster ${r.roster_id}`, avatar: userAvatar(u) }]
    }),
  )
}

export function buildLeagueWeek(o: {
  league: any
  rosters: any[]
  users: any[]
  /** REST /league/{id}/matchups/{week} */
  matchups: any[]
  /** Sleeper's weekly projections: player id -> stat line */
  projections: Record<string, Stats>
  /** NFL team -> week -> game status (pre_game / in_game / complete) */
  schedule: Record<string, Record<number, string>>
  meta: Meta
  season: string
  week: number
  /** forecast as of before kickoff, ignoring every result: for scoring the model afterwards */
  pregame?: boolean
  /** the week Sleeper is showing now, when `week` is another one */
  currentWeek?: number
}): LeagueWeek {
  const scoring: Record<string, number> = o.league.scoring_settings ?? {}
  const names = teamNames(o.rosters, o.users)
  const stateOf = (team: string): GameState => {
    const s = o.schedule[team]?.[o.week]
    return s == null ? 'bye' : s === 'complete' ? 'done' : s === 'in_game' ? 'live' : 'pre'
  }
  const side = (m: any) => {
    const roster = o.rosters.find(r => r.roster_id === m.roster_id)
    const reserve = new Set<string>((roster?.reserve ?? []).map(String))
    const taxi = new Set<string>((roster?.taxi ?? []).map(String))
    const player = (raw: any): MatchPlayer => {
      const id = String(raw ?? '0')
      if (id === '0') return { id, name: 'Empty', pos: '', team: '', points: 0, proj: 0, state: 'empty' as const }
      const p = o.meta[id]
      const team = p?.position === 'DEF' ? id : p?.team ?? ''
      const points = Number(m.players_points?.[id] ?? 0)
      const state = o.pregame ? 'pre' : team ? stateOf(team) : 'bye'
      const off = reserve.has(id) ? ('IR' as const) : taxi.has(id) ? ('Taxi' as const) : undefined
      return { id, name: nameOf(id, p), pos: p?.position ?? '', team, points, proj: leagueScore(o.projections[id], scoring), state, ...(off ? { off } : null) }
    }
    const starters: MatchPlayer[] = (m.starters ?? []).map(player)
    const starting = new Set(starters.map(s => s.id))
    const bench: MatchPlayer[] = (m.players ?? [])
      .filter((id: any) => id != null && !starting.has(String(id)))
      .map(player)
      .sort((a: MatchPlayer, b: MatchPlayer) => b.proj - a.proj || b.points - a.points)
    let mean = 0
    let v = 0
    for (const s of starters) {
      mean += expectedOf(s)
      if (s.state === 'live') v += (0.275 * s.proj) ** 2
      else if (s.state === 'pre') v += (0.55 * s.proj) ** 2
    }
    const n = names.get(m.roster_id)
    return {
      side: { rosterId: m.roster_id, team: n?.name ?? `Roster ${m.roster_id}`, avatar: n?.avatar ?? null, points: Number(m.points ?? 0), projected: Math.round(mean * 10) / 10, winPct: 0.5, starters, bench },
      v,
    }
  }
  const byId = new Map<number, any[]>()
  for (const m of o.matchups) if (m.matchup_id != null) byId.set(m.matchup_id, [...(byId.get(m.matchup_id) ?? []), m])
  const matchups: Matchup[] = []
  for (const [id, pair] of [...byId].sort((a, b) => a[0] - b[0])) {
    if (pair.length !== 2) continue
    const [a, b] = pair.map(side)
    const sd = Math.sqrt(a.v + b.v)
    const d = a.side.projected - b.side.projected
    const pa = sd > 0 ? phi(d / sd) : d > 0 ? 1 : d < 0 ? 0 : 0.5
    a.side.winPct = pa
    b.side.winPct = 1 - pa
    matchups.push({ id, sides: [a.side, b.side] })
  }
  const poStart = Number(o.league.settings?.playoff_week_start) || 0
  const slots = ((o.league.roster_positions ?? []) as string[]).filter(s => !['BN', 'IR', 'TAXI'].includes(s))
  const lastWeek = Math.max(o.week, Math.min(18, Number(o.league.settings?.last_scored_leg) || 17))
  return { season: o.season, week: o.week, playoffs: poStart > 0 && o.week >= poStart, matchups, builtAt: new Date().toISOString(), slots, currentWeek: o.currentWeek ?? o.week, lastWeek }
}

/** How often to re-read an open Matchups screen: fast with a game on, slowly until kickoff, not at all once the week is done. */
export function matchupPollMs(week: LeagueWeek | null): number | null {
  const states = (week?.matchups ?? []).flatMap(m => m.sides.flatMap(s => s.starters.map(p => p.state)))
  if (states.includes('live')) return 60_000
  return states.includes('pre') ? 300_000 : null
}

/** One Sleeper trade (REST or GraphQL shape) as what each roster receives. */
export function normaliseTrade(t: any, meta: Meta, creatorRoster: (userId: string) => number | null): TradeTx {
  const rosters: number[] = (t.roster_ids ?? []).map(Number)
  const sides = new Map<number, TradeTx['sides'][number]>(rosters.map(r => [r, { rosterId: r, players: [], picks: [] }]))
  const at = (r: number) => sides.get(r) ?? sides.set(r, { rosterId: r, players: [], picks: [] }).get(r)!
  for (const [id, to] of Object.entries((t.adds ?? {}) as Record<string, number>)) {
    const p = meta[id] ?? t.player_map?.[id]
    at(Number(to)).players.push({ id, name: nameOf(id, p), pos: p?.position ?? '', team: p?.team ?? '' })
  }
  // REST: objects { season, round, roster_id (original), owner_id (new) }; GraphQL: "orig,season,round,new,prev".
  for (const raw of t.draft_picks ?? []) {
    const pk =
      typeof raw === 'string'
        ? (() => {
            const [orig, season, round, to] = raw.split(',')
            return { orig: Number(orig), season, round: Number(round), to: Number(to) }
          })()
        : { orig: Number(raw.roster_id), season: String(raw.season), round: Number(raw.round), to: Number(raw.owner_id) }
    at(pk.to).picks.push({ season: pk.season, round: pk.round, orig: pk.orig })
  }
  for (const s of sides.values()) s.players.sort((a, b) => a.name.localeCompare(b.name))
  return {
    id: String(t.transaction_id),
    status: t.status === 'complete' ? 'complete' : 'proposed',
    created: Number(t.created ?? t.status_updated ?? 0),
    week: Number(t.leg ?? 0),
    creator: t.creator ? creatorRoster(String(t.creator)) : null,
    consenters: (t.consenter_ids ?? []).map(Number),
    sides: [...sides.values()],
    ...(t.status !== 'complete' && offerExpiry(t) != null ? { expiresAt: offerExpiry(t) } : {}),
  }
}

/**
 * Completed trades with each traded pick's outcome filled in: the player it was spent on and where
 * it fell, for picks in a draft this league-season has already made (a startup, or this year's
 * rookie draft). `drafts` are Sleeper's draft records with their picks so far.
 *
 * A traded pick names only its season, round and original roster, not its draft. With two drafts in
 * a season (startup, then rookies) it is taken as the earliest one still going when the trade was
 * made: a pick can't be traded once it's spent.
 */
export function withPickOutcomes(trades: TradeTx[], drafts: Array<{ draft: any; picks: any[] }>, rosters: any[]): TradeTx[] {
  const read = drafts
    .map(d => {
      const order = new Map(pickOrder(d.draft, rosters, []).map(s => [s.pickNo, s]))
      const made = new Map<string, NonNullable<TradePickMove['became']>>()
      for (const p of d.picks ?? []) {
        const s = order.get(Number(p.pick_no))
        if (!s || s.originalRosterId == null || !p.player_id) continue
        const m = p.metadata ?? {}
        made.set(`${s.round}:${s.originalRosterId}`, { id: String(p.player_id), name: `${m.first_name ?? ''} ${m.last_name ?? ''}`.trim() || String(p.player_id), pos: String(m.position ?? '').toUpperCase(), team: m.team ?? '', label: s.label })
      }
      const done = d.draft.status === 'complete' ? Number(d.draft.last_picked) || Infinity : Infinity
      return { season: String(d.draft.season), start: Number(d.draft.start_time) || 0, done, made }
    })
    .sort((a, b) => a.start - b.start)
  if (!read.some(d => d.made.size)) return trades
  return trades.map(t => ({
    ...t,
    sides: t.sides.map(s => ({
      ...s,
      picks: s.picks.map(p => {
        const became = read.find(d => d.season === p.season && t.created <= d.done && d.made.has(`${p.round}:${p.orig}`))?.made.get(`${p.round}:${p.orig}`)
        return became ? { ...p, became } : p
      }),
    })),
  }))
}

/** A traded pick's second line: whose it was, and who it became once made. */
export const pickSub = (p: TradePickMove, own: boolean, teamName: (rid: number) => string) =>
  [own ? 'own pick' : `via ${teamName(p.orig)}`, p.became ? `became ${p.became.label} ${p.became.name}` : null].filter(Boolean).join(' · ')

// The poller Sleeper's own apps use for open offers; `status: "proposed"` (not "pending").
// Source: github.com/Filip-Kin/sleeper-graphql (docs/queries.md: league_transactions_by_status).
const PENDING = `query pending($league_id: Snowflake!, $leg: Int!) {
  league_transactions_by_status(league_id: $league_id, leg: $leg, status: "proposed") {
    transaction_id type status created creator leg roster_ids consenter_ids adds drops draft_picks player_map settings
  }
}`

/** Open trade offers in these legs (weeks). Throws SleeperAuthError when the token is refused. */
export async function fetchPending(leagueId: string, legs: number[], token: string, fetchFn: typeof fetch = fetch): Promise<any[]> {
  const out = await Promise.all(
    legs.map(leg => gql<{ league_transactions_by_status: any[] | null }>(PENDING, { league_id: leagueId, leg }, token, fetchFn).then(d => d.league_transactions_by_status ?? [])),
  )
  const seen = new Set<string>()
  return out.flat().filter(t => t?.type === 'trade' && !seen.has(String(t.transaction_id)) && seen.add(String(t.transaction_id)))
}

// ---- setting a lineup straight off a week's matchup (any week, with or without the sheet) ----------
/** Positions a starting slot takes; a slot not listed (K, DEF, an IDP slot) takes only its own. */
const SLOT_TAKES: Record<string, string[]> = { FLEX: ['RB', 'WR', 'TE'], WRRB_FLEX: ['RB', 'WR'], REC_FLEX: ['WR', 'TE'], SUPER_FLEX: ['QB', 'RB', 'WR', 'TE'], IDP_FLEX: ['DL', 'LB', 'DB'] }
export const slotTakes = (slot: string | undefined, pos: string) => !!slot && (SLOT_TAKES[slot] ?? [slot]).includes(pos)

/** His game has kicked off (or is over), so Sleeper has locked him where he is. */
export const gameLocked = (p: MatchPlayer | undefined): boolean => p?.state === 'live' || p?.state === 'done'

/** Whether `p` may go into starting slot `i` of `lineup` (ids, "0" = empty), given where he is now:
 *  a bench player needs a slot that takes him and can't be on IR or the taxi squad; a starter
 *  swapping slots also needs his own slot to take whoever he displaces. Nobody whose game has
 *  started moves, and nobody takes his place. */
export function canPlace(o: { slots: string[]; lineup: string[]; players: Map<string, MatchPlayer> }, p: MatchPlayer, i: number): boolean {
  if (p.off || !slotTakes(o.slots[i], p.pos) || o.lineup[i] === p.id) return false
  const other = o.players.get(o.lineup[i])
  if (gameLocked(p) || gameLocked(other)) return false
  const from = o.lineup.indexOf(p.id)
  if (from < 0) return true
  return !other || slotTakes(o.slots[from], other.pos)
}

/** `lineup` with `p` in slot `i`; a starter trades places with whoever was there. */
export function place(lineup: string[], p: MatchPlayer, i: number): string[] {
  const next = [...lineup]
  const from = lineup.indexOf(p.id)
  if (from >= 0) next[from] = lineup[i] ?? '0'
  next[i] = p.id
  return next
}
