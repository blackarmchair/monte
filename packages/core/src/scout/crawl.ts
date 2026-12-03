// Scouting's reader: everything one manager did in every league they play in, this season and a
// couple back, from Sleeper's public API. A league-season is kept as one slim blob: a finished one
// never changes and is fetched once; the current one re-reads only its rosters and latest weeks.
// League-mates share leagues, so blobs are keyed by league and reused across managers.
//
// The host supplies fetching and storage (see ScoutHost), so this runs the same on both apps and
// against fixtures in tests.

export type ScoutHost = {
  /** GET a Sleeper v1 path as JSON; throws on failure */
  get<T = any>(path: string): Promise<T>
  read<T>(key: string): Promise<T | null>
  write(key: string, value: unknown): Promise<void>
  now(): number
}

export type SlimLeague = {
  id: string
  name: string
  season: string
  status: string
  teams: number
  /** Sleeper's league type 2. Keeper and redraft leagues count for behaviour only. */
  dynasty: boolean
  superflex: boolean
  tePremium: number
  /** each team's FAAB for the season; null when waivers aren't bid on */
  faab: number | null
}
/** A finished rookie draft: who took whom. Startup drafts are left out (they say nothing about rookie habits). */
export type SlimDraft = { id: string; season: string; rounds: number; picks: Array<{ no: number; round: number; by: string | null; pid: string }> }
export type SlimRoster = { rid: number; owner: string | null; co: string[]; players: string[]; wins: number; losses: number }
export type SlimPick = { season: string; round: number; orig: number; to: number; from: number }
export type SlimTx = {
  id: string
  type: string
  status: string
  created: number
  updated: number
  /** the user who proposed a trade or put in a claim */
  creator: string | null
  rosters: number[]
  /** player id -> the roster he joined / left */
  adds: Record<string, number>
  drops: Record<string, number>
  picks: SlimPick[]
  bid: number | null
  counter: boolean
}
export type LeagueBlob = {
  league: SlimLeague
  rosters: SlimRoster[]
  tx: SlimTx[]
  /** finished rookie drafts (dynasty leagues only) */
  drafts: SlimDraft[]
  /** every draft the league has is finished and in `drafts`, so they needn't be asked for again */
  draftsDone: boolean
  /** the shape of this record: an older one is read again */
  v: number
  /** the last week whose transactions are in `tx` */
  throughWeek: number
  /** the season is over: nothing here can change */
  final: boolean
  fetchedAt: string
}

/** A current league is re-read at most this often. */
export const BLOB_FRESH_MS = 6 * 3600 * 1000
const LAST_WEEK = 18
/** Bump when a blob gains a field: saved ones without it are re-read in place. 2: FAAB budgets and rookie drafts. */
const BLOB_V = 2
/** More rounds than this is a startup draft. */
const ROOKIE_ROUNDS = 8
const blobKey = (leagueId: string) => `scout_lg_${leagueId}.json`

export function slimLeague(l: any): SlimLeague {
  const positions: string[] = l.roster_positions ?? []
  return {
    id: String(l.league_id),
    name: String(l.name ?? ''),
    season: String(l.season),
    status: String(l.status ?? ''),
    teams: Number(l.total_rosters) || 0,
    dynasty: Number(l.settings?.type) === 2,
    superflex: positions.includes('SUPER_FLEX') || positions.filter(p => p === 'QB').length > 1,
    tePremium: Number(l.scoring_settings?.bonus_rec_te ?? 0),
    faab: Number(l.settings?.waiver_type) === 2 && Number(l.settings?.waiver_budget) > 0 ? Number(l.settings.waiver_budget) : null,
  }
}

export const slimRoster = (r: any): SlimRoster => ({
  rid: Number(r.roster_id),
  owner: r.owner_id ? String(r.owner_id) : null,
  co: (r.co_owners ?? []).map(String),
  players: (r.players ?? []).map(String),
  wins: Number(r.settings?.wins ?? 0),
  losses: Number(r.settings?.losses ?? 0),
})

const KEPT = new Set(['trade', 'waiver', 'free_agent'])

/** One Sleeper transaction, or null for kinds scouting doesn't read (commissioner moves). */
export function slimTx(t: any): SlimTx | null {
  if (!t || !KEPT.has(t.type)) return null
  // A trade only counts once it went through; claims are kept won or lost, for the bids.
  if (t.type !== 'waiver' && t.status !== 'complete') return null
  const num = (o: any) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, Number(v)]))
  return {
    id: String(t.transaction_id),
    type: t.type,
    status: String(t.status),
    created: Number(t.created ?? 0),
    updated: Number(t.status_updated ?? t.created ?? 0),
    creator: t.creator ? String(t.creator) : null,
    rosters: (t.roster_ids ?? []).map(Number),
    adds: num(t.adds),
    drops: num(t.drops),
    picks: (t.draft_picks ?? []).map((p: any) => ({ season: String(p.season), round: Number(p.round), orig: Number(p.roster_id), to: Number(p.owner_id), from: Number(p.previous_owner_id) })),
    bid: t.settings?.waiver_bid != null ? Number(t.settings.waiver_bid) : null,
    counter: !!t.settings?.is_counter,
  }
}

/**
 * At most `perSec` starts a second and `wide` in flight, shared by every crawl on this service:
 * Sleeper allows about 1,000 calls a minute per address, and Monte's screens need some of that.
 */
export function createLimiter(perSec = 8, wide = 6, sleep: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms))) {
  let active = 0
  let nextStart = 0
  const waiting: Array<() => void> = []
  const release = () => {
    active--
    waiting.shift()?.()
  }
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= wide) await new Promise<void>(r => waiting.push(r))
    active++
    try {
      const now = Date.now()
      const at = Math.max(now, nextStart)
      nextStart = at + 1000 / perSec
      if (at > now) await sleep(at - now)
      return await fn()
    } finally {
      release()
    }
  }
}

export type CrawlOpts = {
  /** the NFL season in play, e.g. "2026" */
  season: string
  /** the current week of it (1–18) */
  week: number
  seasonsBack: number
  /** read this season's leagues again now, however recently they were read */
  force?: boolean
  limit: <T>(fn: () => Promise<T>) => Promise<T>
}

/** One league-season, from the cache when it can't have changed (or was read recently). */
export async function leagueBlob(host: ScoutHost, raw: any, o: CrawlOpts): Promise<LeagueBlob> {
  const league = slimLeague(raw)
  const saved = await host.read<LeagueBlob>(blobKey(league.id))
  const cached = saved?.v === BLOB_V ? saved : null
  if (cached?.final) return cached
  if (cached && !o.force && host.now() - Date.parse(cached.fetchedAt) < BLOB_FRESH_MS) return cached
  const past = league.season < o.season
  const last = past ? LAST_WEEK : Math.max(1, Math.min(LAST_WEEK, o.week))
  // The newest cached week may have gained transactions since; older ones are settled.
  const from = cached ? Math.max(1, cached.throughWeek) : 1
  const weeks = Array.from({ length: Math.max(0, last - from + 1) }, (_, i) => from + i)
  const [rosters, ...legs] = await Promise.all([
    o.limit(() => host.get<any[]>(`/league/${league.id}/rosters`)),
    ...weeks.map(w => o.limit(() => host.get<any[]>(`/league/${league.id}/transactions/${w}`).catch(() => [] as any[]))),
  ])
  const byId = new Map<string, SlimTx>((cached?.tx ?? []).map(t => [t.id, t]))
  for (const t of legs.flat()) {
    const s = slimTx(t)
    if (s) byId.set(s.id, s)
  }
  // Rookie drafts: asked for once they can't change. A failure only leaves them out until next time.
  let drafts = cached?.drafts ?? []
  let draftsDone = cached?.draftsDone ?? false
  if (league.dynasty && !draftsDone) {
    try {
      const list = ((await o.limit(() => host.get<any[]>(`/league/${league.id}/drafts`))) ?? []).filter(d => Number(d.settings?.rounds) <= ROOKIE_ROUNDS)
      const done = list.filter(d => d.status === 'complete')
      drafts = await Promise.all(
        done.map(async d => ({
          id: String(d.draft_id),
          season: String(d.season),
          rounds: Number(d.settings?.rounds) || 0,
          picks: ((await o.limit(() => host.get<any[]>(`/draft/${d.draft_id}/picks`))) ?? []).map(p => ({ no: Number(p.pick_no), round: Number(p.round), by: p.picked_by ? String(p.picked_by) : null, pid: String(p.player_id) })),
        })),
      )
      draftsDone = done.length === list.length
    } catch {
      /* next read tries again */
    }
  }
  const blob: LeagueBlob = {
    league,
    drafts,
    draftsDone,
    v: BLOB_V,
    rosters: (rosters ?? []).map(slimRoster),
    tx: [...byId.values()].sort((a, b) => a.updated - b.updated),
    throughWeek: last,
    final: past || league.status === 'complete',
    fetchedAt: new Date(host.now()).toISOString(),
  }
  await host.write(blobKey(league.id), blob).catch(() => undefined)
  return blob
}

export type Crawl = { blobs: LeagueBlob[]; seasons: string[]; failed: number }

/** Every league-season this user has a team in, newest season first. One league failing only leaves it out. */
export async function crawlManager(host: ScoutHost, userId: string, o: CrawlOpts): Promise<Crawl> {
  const seasons = Array.from({ length: o.seasonsBack + 1 }, (_, i) => String(Number(o.season) - i))
  const lists = await Promise.all(
    seasons.map(async s => {
      // A past season's league list is settled; this season's can still gain a league.
      const key = `scout_ul_${userId}_${s}.json`
      const kept = s < o.season ? await host.read<any[]>(key) : null
      if (kept && kept.every(l => l.v === BLOB_V)) return kept
      const list = (await o.limit(() => host.get<any[]>(`/user/${userId}/leagues/nfl/${s}`))) ?? []
      if (s < o.season) await host.write(key, list.map(l => ({ league_id: l.league_id, name: l.name, season: l.season, status: l.status, total_rosters: l.total_rosters, settings: { type: l.settings?.type, waiver_type: l.settings?.waiver_type, waiver_budget: l.settings?.waiver_budget }, v: BLOB_V, roster_positions: l.roster_positions, scoring_settings: { bonus_rec_te: l.scoring_settings?.bonus_rec_te } }))).catch(() => undefined)
      return list
    }),
  )
  let failed = 0
  const blobs = await Promise.all(
    lists.flat().map(raw =>
      leagueBlob(host, raw, o).catch(() => {
        failed++
        return null
      }),
    ),
  )
  const mine = (b: LeagueBlob | null): b is LeagueBlob => !!b && b.rosters.some(r => r.owner === userId || r.co.includes(userId))
  return { blobs: blobs.filter(mine), seasons, failed }
}
