// Everything Monte does between "the user asked for a screen" and "here is its data": Sleeper,
// KeepTradeCut/FantasyCalc and schedule fetches, short-lived caches, and the screen builders. The host (the
// Electron main process, or the phone) supplies settings, storage, the workbook and the engine,
// so the same code serves both apps.
import { Config } from 'sleeper-standings/dist/config.js'
import { buildLeagueRules, type LeagueRules } from './leagueRules'
import { buildDraft, buildPoll, defaultDraft, summariseDraft } from './draft'
import type { EngineJob } from './engine'
import { overridesFor } from './injuries'
import { offersInLeague, type FoundOffer } from './offerWatch'
import { buildOverview } from './overview'
import { readTradeBlock } from './sleeperBlock'
import { ownedPicks, pickOwners } from './picks'
import { buildRanks, boardIndex } from './ranks'
import { rosterSig, simCacheKey, simResultFresh } from './simCache'
import { draftOrderFor } from './draftOrder'
import { findDms, readMarkers, snowflakeAfter, type Chat, type Read, type WatchedUser } from './presence'
import { buildTradeDm, postTradeDm } from './sleeperTradeDm'
import { fetchDms, fetchLeagueThreads, fetchThread, markRead, sendMessage, sendPicture, setReaction, sortThreads, withOfferStates, type ChatFileInfo, type ChatInbox, type ChatMessage, type ChatPage, type ChatRef, type ChatThread, type LeagueOffers } from './chat'
import { addFreeAgent, bidProblem, cancelClaim, claimProblem, irProblem, isOnWaivers, liveRosters, moveIr, moveTaxi, overlayRosters, submitClaim, taxiProblem, taxiSlots, updateClaimBid, type AddResult, type ClaimRef, type IrMove, type TaxiMove, type WaiverClaim } from './sleeperWaivers'
import { buildWaiverDesk, fetchLegTransactions, fetchPendingClaims, pendingClaimsIn, type WaiverDesk } from './waivers'
import { claimAlerts, deadlineAlerts, faabLeft, lineupAlerts, tokenAlerts, waiverResultAlerts, type Alert, type WeekPlayer } from './alerts'
import { forecastGames, scoreForecasts, type ScoredGame, type TrackRecord } from './trackRecord'
import { buildStartSit, type SeasonStats } from './startSit'
import { buildTrades, fromFantasyCalc, type FcRow, type Market } from './trades'
import { ktcTier, parseKtc, type KtcRow } from './ktc'
import { buildSchedule, regularWeeks, type LeagueSchedule } from './schedule'
import { teamWeeks, type NflGame } from './nflSchedule'
import { buildLeagueWeek, fetchPending, normaliseTrade, offerExpiry, withPickOutcomes, type LeagueTrades, type LeagueWeek, type TradeTx } from './leagueWeek'
import { readToken, SLEEPER_GRAPHQL, SleeperAuthError, type TradeProposal } from './sleeperTrade'
import { playerNewsQuery, slimNews, type NewsItem } from './playerNews'
import { bigPlaysIn, type BigPlay, type BigPlayMode, type WatchedLeague } from './bigPlays'
import { gamePlayers, gameQuery, playsQuery, scoresQuery, slimPlays, slimScore, slimScores, type NflGameView, type NflWeekView } from './nflLive'
import { FC_SCORING } from './tradeMath'
import { crawlManager, createLimiter, type ScoutHost } from './scout/crawl'
import { buildEvents } from './scout/events'
import { buildDossier, type Dossier } from './scout/dossier'
import { buildRadar, radarAlerts } from './scout/radar'
import { slimMarketTrades, valueHistory, type MarketTrade, type ValuePoint } from './marketTrades'
import { dayOf, historyLookup, priceKey, tradesToPrice } from './scout/prices'
import type { ScoutTrade } from './scout/events'
import type {
  BBResult,
  DraftData,
  DraftPoll,
  LeagueContext,
  LeagueSummary,
  ManualInjury,
  OverviewData,
  GameLog,
  PickOddsOpts,
  PlayerHit,
  PlayerInfo,
  PWOPRResult,
  RanksData,
  Result,
  RosterInfo,
  Settings,
  StartSitData,
  TradeData,
} from './types'
import { userAvatar } from './values'
import { playerHistory, type PlayerEvent, type SeasonLog } from './playerHistory'
import { buildPlayoffs, roundWeeks, type Playoffs } from './playoffs'
import type { Book } from './xlsx'
import { rosterSpots, type Portfolio } from './portfolio'

const SLEEPER = 'https://api.sleeper.app/v1'
// Injury tags drive the sim's zeroing, so this cache must stay short. A 7-day cache once left
// 46 of 281 injury fields wrong after three days.
const PLAYERS_TTL_MS = 6 * 3600 * 1000

// Model B with strength CV 0.04 beat model A at 0.08 on held-out 2025 league-seasons on draft
// slots, playoffs and matchups (sleeperStandings backtest, paired bootstrap).
export const DEFAULT_SETTINGS: Settings = { sims: 3000, strengthCV: 0.04, seed: 1, model: 'B' }

// sleeperStandings' hard-coded injury notes, copied at load: on the phone the engine runs in this
// same JS context and overwrites Config.bb.returnWeek with the user's overrides on every run.
const BUNDLED_INJURIES = {
  returnWeek: { ...(Config.bb.returnWeek as Record<string, number>) },
  seasonEnders: [...(Config.bb.seasonEnders as string[])],
}

/** What a platform provides. Cache keys are flat file-like names ("players_nfl.json"). */
export type Host = {
  settings(): Promise<Settings>
  cacheRead(key: string): Promise<string | null>
  cacheWrite(key: string, data: string): Promise<void>
  /** the user's rankings workbook; throws a user-facing message when there is none */
  loadBook(): Promise<Book>
  runEngine(job: EngineJob): Promise<unknown>
}

/** Turn a throwing call into the Result shape the screens read. */
export async function toResult<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * Every read gets a deadline: a hung request otherwise leaves its screen loading forever (phones on
 * a bad signal). Writes to Sleeper don't come through here: a timed-out write may still have landed.
 */
async function get(url: string, init?: RequestInit, ms = 20_000): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(ms) })
  } catch (e) {
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new Error(`${url.split('/')[2]} didn't answer within ${ms / 1000}s.`)
    throw e
  }
}

async function sleeper<T = any>(path: string, ms?: number): Promise<T> {
  const res = await get(SLEEPER + path, undefined, ms)
  if (!res.ok) throw new Error(`Sleeper ${path} returned ${res.status}`)
  return res.json() as Promise<T>
}

export function summarise(l: any): LeagueSummary {
  const positions: string[] = l.roster_positions ?? []
  return {
    league_id: l.league_id,
    name: l.name,
    season: String(l.season),
    status: l.status,
    total_rosters: l.total_rosters,
    superflex: positions.includes('SUPER_FLEX') || positions.filter(p => p === 'QB').length > 1,
    tePremium: Number(l.scoring_settings?.bonus_rec_te ?? 0),
    avatar: l.avatar ? `https://sleepercdn.com/avatars/thumbs/${l.avatar}` : null,
  }
}

const SKILL = new Set(['QB', 'RB', 'WR', 'TE'])
const nameOf = (p: any) => (p.full_name ?? `${p.first_name ?? ''} ${p.last_name ?? ''}`).trim()
const normName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[.'’`]/g, '')
    .replace(/-/g, ' ')
    .replace(/\s+(jr|sr|ii|iii|iv|v)$/, '')
    .replace(/\s+/g, ' ')
    .trim()

export function createMonteService(host: Host) {
  async function cachedJson<T>(key: string): Promise<T | null> {
    try {
      const raw = await host.cacheRead(key)
      return raw == null ? null : (JSON.parse(raw) as T)
    } catch {
      return null
    }
  }

  // Sleeper's whole player table (~5 MB): cached for a few hours, never longer (see TTL note).
  // Kept in memory too, since every screen asks for it and parsing it is not free on a phone.
  let metaMem: { at: number; players: Record<string, any> } | null = null
  async function playersMeta(): Promise<Record<string, any>> {
    if (metaMem && Date.now() - metaMem.at < PLAYERS_TTL_MS) return metaMem.players
    const cached = await cachedJson<{ fetchedAt: string; players: Record<string, any> }>('players_nfl.json')
    if (cached && Date.now() - Date.parse(cached.fetchedAt) < PLAYERS_TTL_MS) {
      metaMem = { at: Date.parse(cached.fetchedAt), players: cached.players }
      return cached.players
    }
    let players: Record<string, any>
    try {
      players = await sleeper<Record<string, any>>('/players/nfl', 90_000)
    } catch (e) {
      // An old table beats no screens at all; try again in ten minutes.
      if (!cached) throw e
      metaMem = { at: Date.now() - PLAYERS_TTL_MS + 10 * 60 * 1000, players: cached.players }
      return cached.players
    }
    await host.cacheWrite('players_nfl.json', JSON.stringify({ fetchedAt: new Date().toISOString(), players }))
    metaMem = { at: Date.now(), players }
    return players
  }

  // Last season's stats never change once it's over, so they are fetched once and kept.
  async function seasonStats(season: number): Promise<SeasonStats> {
    const cached = await cachedJson<SeasonStats>(`stats_${season}.json`)
    if (cached) return cached
    const stats = await sleeper<SeasonStats>(`/stats/nfl/regular/${season}`)
    await host.cacheWrite(`stats_${season}.json`, JSON.stringify(stats))
    return stats
  }

  /** This season's stats so far: 12h cache, and a failure only costs the PPG ranks. */
  async function liveStats(season: number): Promise<SeasonStats | undefined> {
    const key = `stats_live_${season}.json`
    const cached = await cachedJson<{ asOf: string; stats: SeasonStats }>(key)
    if (cached && Date.now() - Date.parse(cached.asOf) < 12 * 3600 * 1000) return cached.stats
    try {
      const stats = await sleeper<SeasonStats>(`/stats/nfl/regular/${season}`)
      await host.cacheWrite(key, JSON.stringify({ asOf: new Date().toISOString(), stats }))
      return stats
    } catch {
      return cached?.stats
    }
  }

  // the board by Sleeper id, rebuilt only when the sheet file changes. No sheet: null.
  let boardMem: { key: string; index: ReturnType<typeof boardIndex> } | null = null
  async function boardRanks() {
    try {
      const [book, meta] = await Promise.all([host.loadBook(), playersMeta()])
      const key = `${book.path}|${book.modifiedAt}`
      if (boardMem?.key !== key) boardMem = { key, index: boardIndex(book.wb, meta) }
      return boardMem.index
    } catch {
      return null
    }
  }

  // A player's weeks: a game a week. This season's are kept an hour, since this week's can still
  // change; a finished season's never change, so they're kept for the session.
  const logMem = new Map<string, { at: number; games: GameLog[] }>()
  // leagueSchedule: league|season|week -> that week's matchups, once its scores can't move.
  const schedMem = new Map<string, any[]>()
  async function gameLogs(id: string, season: string, current?: string): Promise<GameLog[]> {
    if (!/^\d{4}$/.test(season)) throw new Error(`Not a season: ${season}`)
    const key = `${id}|${season}`
    const hit = logMem.get(key)
    if (hit && ((current && season < current) || Date.now() - hit.at < 3600 * 1000)) return hit.games
    const res = await get(`https://api.sleeper.com/stats/nfl/player/${id}?season_type=regular&season=${season}&grouping=week`)
    if (!res.ok) throw new Error(`Sleeper's weekly stats returned ${res.status}`)
    const byWeek = ((await res.json()) ?? {}) as Record<string, any>
    const games = Object.values(byWeek)
      .filter(w => w && w.stats && Number(w.stats.gp) > 0)
      .map(w => ({ week: Number(w.week), opp: String(w.opponent ?? ''), away: Boolean(w.is_away_team), stats: w.stats as Record<string, number> }))
      .sort((a, b) => a.week - b.week)
    logMem.set(key, { at: Date.now(), games })
    return games
  }

  // Game status moves during a slate (pre_game -> in_game -> complete), so this cache is short.
  let schedCache: { season: string; at: number; list: NflGame[]; games: Record<string, Record<number, string>> } | null = null
  async function nflGames(season: string) {
    if (schedCache && schedCache.season === season && Date.now() - schedCache.at < 5 * 60 * 1000) return schedCache
    const res = await get(`https://api.sleeper.app/schedule/nfl/regular/${season}`)
    if (!res.ok) throw new Error(`NFL schedule unavailable (${res.status}); byes can't be guessed, so no lineup.`)
    const list = ((await res.json()) as any[])
      .filter(g => g && g.status !== 'canceled')
      .map(g => ({ week: Number(g.week), home: String(g.home), away: String(g.away), date: String(g.date ?? ''), status: String(g.status || 'pre_game') }))
    const games: Record<string, Record<number, string>> = {}
    for (const g of list) for (const t of [g.home, g.away]) (games[t] ??= {})[g.week] = g.status
    schedCache = { season, at: Date.now(), list, games }
    return schedCache
  }
  /** NFL team -> week -> game status (pre_game / in_game / complete); no entry = bye. */
  const nflSchedule = async (season: string) => (await nflGames(season)).games

  /**
   * FantasyCalc dynasty values for one league format, with picks. The market moves daily, so the
   * cache is 12h; on a network failure a stale copy is reused (and flagged) rather than failing.
   */
  async function fantasyCalc(o: { teams: number; qbs: number; ppr: number }) {
    const key = `market_fc_${o.teams}tm_${o.qbs}qb_${o.ppr}ppr.json`
    const cached = await cachedJson<{ asOf: string; rows: FcRow[] }>(key)
    if (cached && Date.now() - Date.parse(cached.asOf) < 12 * 3600 * 1000) return { ...cached, stale: false }
    const url = `https://api.fantasycalc.com/values/current?isDynasty=true&numQbs=${o.qbs}&ppr=${o.ppr}&numTeams=${o.teams}&includePicks=true`
    try {
      const res = await get(url)
      if (!res.ok) throw new Error(`FantasyCalc returned ${res.status}`)
      const fresh = { asOf: new Date().toISOString(), rows: (await res.json()) as FcRow[] }
      await host.cacheWrite(key, JSON.stringify(fresh))
      return { ...fresh, stale: false }
    } catch (e) {
      if (cached) return { ...cached, stale: true }
      throw new Error(`Market values unavailable (${e instanceof Error ? e.message : e}) and no cached copy.`)
    }
  }

  /**
   * KeepTradeCut dynasty values. KTC has no API: its rankings page embeds every value as JSON in a
   * <script id="ktc-players">, which is parsed here and slimmed to the trade-derived ("vft")
   * values per format, so one cached copy serves every league. 12h cache; a stale copy is reused
   * (and flagged) on a failure. Returns null when there is neither, and the caller falls back.
   */
  async function keepTradeCut(): Promise<{ asOf: string; rows: KtcRow[]; stale: boolean } | null> {
    const key = 'market_ktc_v2.json' // v2: trend is rank places, not a share of value
    const cached = await cachedJson<{ asOf: string; rows: KtcRow[] }>(key)
    if (cached && Date.now() - Date.parse(cached.asOf) < 12 * 3600 * 1000) return { ...cached, stale: false }
    try {
      const res = await get('https://keeptradecut.com/dynasty-rankings', { headers: { 'User-Agent': 'Mozilla/5.0 (Monte)' } })
      if (!res.ok) throw new Error(`KeepTradeCut returned ${res.status}`)
      const fresh = { asOf: new Date().toISOString(), rows: parseKtc(await res.text()) }
      await host.cacheWrite(key, JSON.stringify(fresh))
      void archiveMarket(fresh.asOf, fresh.rows)
      return { ...fresh, stale: false }
    } catch {
      return cached ? { ...cached, stale: true } : null
    }
  }

  /**
   * One slim copy of the market a day, by month. Neither market site publishes past values, so
   * this is the only way Monte can ever price a trade as of the day it was made (scouting's
   * price-based reads). The top of the board only: [name, pos, 1QB by TE tier…, Superflex by TE tier…].
   */
  async function archiveMarket(asOf: string, rows: KtcRow[]) {
    try {
      const day = asOf.slice(0, 10)
      const key = `market_archive_${day.slice(0, 7)}.json`
      const month = (await cachedJson<Record<string, unknown[]>>(key)) ?? {}
      if (month[day]) return
      month[day] = [...rows].sort((a, b) => b.sf[0] - a.sf[0]).slice(0, 450).map(r => [r.name, r.pos, ...r.one, ...r.sf])
      await host.cacheWrite(key, JSON.stringify(month))
    } catch {
      /* a missed day only thins the archive */
    }
  }

  // ---- scouting ----
  const scoutHost: ScoutHost = { get: path => sleeper(path), read: cachedJson, write: (key, value) => host.cacheWrite(key, JSON.stringify(value)), now: () => Date.now() }
  const scoutLimit = createLimiter()
  // The league data behind a dossier is cached on disk (scout/crawl.ts); the dossier itself is
  // rebuilt from it, so a change to the reads shows at once. Kept in memory for a few minutes.
  const SCOUT_FRESH_MS = 10 * 60 * 1000
  const SCOUT_SEASONS_BACK = 2
  const scoutMem = new Map<string, Dossier>()
  const scoutFlight = new Map<string, Promise<Dossier>>()
  const scoutFresh = (d: Dossier | null | undefined): d is Dossier => !!d && Date.now() - Date.parse(d.asOf) < SCOUT_FRESH_MS
  // FantasyCalc's value for one asset on every day of this year. A past day never changes, so a
  // copy is good until a trade newer than it needs pricing (or for a day, whichever is sooner).
  const fcLimit = createLimiter(4, 3)
  async function fcHistory(fcId: number, qbs: number, needDay: string): Promise<ValuePoint[]> {
    const key = `fc_hist_${qbs}_${fcId}.json`
    const cached = await cachedJson<{ at: string; points: ValuePoint[] }>(key)
    const last = cached?.points[cached.points.length - 1]?.date ?? ''
    if (cached && (last >= needDay || Date.now() - Date.parse(cached.at) < 24 * 3600 * 1000)) return cached.points
    try {
      const points = await fcLimit(async () => {
        const res = await get(`https://api.fantasycalc.com/trades/implied/${fcId}?isDynasty=true&numQbs=${qbs}`)
        if (!res.ok) throw new Error(`FantasyCalc returned ${res.status}`)
        return valueHistory(await res.json())
      })
      await host.cacheWrite(key, JSON.stringify({ at: new Date().toISOString(), points })).catch(() => undefined)
      return points
    } catch (e) {
      if (cached) return cached.points
      throw e
    }
  }

  /**
   * What each asset in these trades was worth on a given day, 1QB or superflex. A player FantasyCalc
   * doesn't list is worth nothing; a pick it doesn't list, or a history that failed, is unknown.
   */
  async function priceLookup(trades: ScoutTrade[]): Promise<(key: string, day: string, superflex: boolean) => number | null> {
    const need = new Map<string, { qbs: number; key: string; pick: boolean; day: string }>()
    for (const t of trades) {
      const qbs = t.league.superflex ? 2 : 1
      for (const a of [...t.got, ...t.gave]) {
        const key = priceKey(a)
        const k = `${qbs}|${key}`
        const day = dayOf(t.at)
        const had = need.get(k)
        if (!had || had.day < day) need.set(k, { qbs, key, pick: a.kind === 'pick', day })
      }
    }
    const ids = new Map<number, Map<string, number>>()
    for (const qbs of new Set([...need.values()].map(n => n.qbs))) {
      const fc = await fantasyCalc({ teams: 12, qbs, ppr: 1 })
      ids.set(qbs, new Map(fc.rows.flatMap(r => (r.player?.sleeperId != null && r.player.id != null ? [[String(r.player.sleeperId), r.player.id] as const] : []))))
    }
    const book = new Map<string, ((day: string) => number | null) | 'none' | 'unknown'>()
    await Promise.all(
      [...need].map(async ([k, n]) => {
        const fcId = ids.get(n.qbs)?.get(n.key)
        if (fcId == null) return void book.set(k, n.pick ? 'unknown' : 'none')
        book.set(k, await fcHistory(fcId, n.qbs, n.day).then(historyLookup, () => 'unknown' as const))
      }),
    )
    return (key, day, superflex) => {
      const h = book.get(`${superflex ? 2 : 1}|${key}`)
      return h == null || h === 'unknown' ? null : h === 'none' ? 0 : h(day)
    }
  }

  async function readDossier(userId: string, force: boolean): Promise<Dossier> {
    const [state, meta, fc] = await Promise.all([
      sleeper<any>('/state/nfl'),
      playersMeta(),
      // Today's values weigh today's rosters; without them every player counts the same.
      fantasyCalc({ teams: 12, qbs: 2, ppr: 1 }).catch(() => null),
    ])
    const season = String(state.league_season || state.season)
    const week = Math.max(1, Math.min(18, Number(state.display_week || state.week) || 1))
    const crawl = await crawlManager(scoutHost, userId, { season, week, seasonsBack: SCOUT_SEASONS_BACK, force, limit: scoutLimit })
    const events = buildEvents(userId, crawl.blobs, meta, season)
    // Prices for this year's trades as of the day each was made; without them the price reads are left out.
    const toPrice = tradesToPrice(events.trades, new Date().toISOString().slice(0, 4))
    const valueAt = toPrice.length >= 4 ? await priceLookup(toPrice).catch(() => null) : null
    const values = fc ? new Map(fc.rows.flatMap(r => (r.player?.sleeperId && r.value ? [[String(r.player.sleeperId), Number(r.value)] as const] : []))) : null
    const d = buildDossier({
      userId,
      events,
      meta,
      valueAt: valueAt ?? undefined,
      seasons: crawl.seasons,
      failed: crawl.failed,
      asOf: new Date().toISOString(),
      weigh: values ? id => values.get(id) ?? 0 : undefined,
    })
    scoutMem.set(userId, d)
    return d
  }

  async function scoutManager(userId: string, refresh = false): Promise<Dossier> {
    if (!userId) throw new Error('This team has no manager to scout.')
    const held = scoutMem.get(userId)
    if (!refresh && scoutFresh(held)) return held
    const flying = scoutFlight.get(userId)
    if (flying) return flying
    const run = readDossier(userId, refresh).finally(() => scoutFlight.delete(userId))
    scoutFlight.set(userId, run)
    return run
  }
  const marketTradeMem = new Map<string, { at: number; trades: MarketTrade[] }>()
  const newsMem = new Map<string, { at: number; items: NewsItem[] }>()

  // One season of a league's transactions and drafts, for a player's history. A finished season
  // never changes, so it is read once; the live one is good for two minutes.
  type SeasonRead = { log: SeasonLog; previous: string | null; settled: boolean }
  const SEASON_LOG_MS = 2 * 60 * 1000
  /** How far back a player's history goes: each season is some twenty requests the first time. */
  const HISTORY_SEASONS = 6
  const seasonLogs = new Map<string, { at: number; settled: boolean; value: Promise<SeasonRead> }>()
  function seasonLog(leagueId: string): Promise<SeasonRead> {
    const hit = seasonLogs.get(leagueId)
    if (hit && (hit.settled || Date.now() - hit.at < SEASON_LOG_MS)) return hit.value
    const entry = { at: Date.now(), settled: false, value: null as unknown as Promise<SeasonRead> }
    entry.value = (async (): Promise<SeasonRead> => {
      const [league, rosters, users, drafts, byLeg] = await Promise.all([
        sleeper<any>(`/league/${leagueId}`),
        sleeper<any[]>(`/league/${leagueId}/rosters`),
        sleeper<any[]>(`/league/${leagueId}/users`),
        sleeper<any[]>(`/league/${leagueId}/drafts`).catch(() => [] as any[]),
        Promise.all(Array.from({ length: 18 }, (_, i) => sleeper<any[]>(`/league/${leagueId}/transactions/${i + 1}`).catch(() => [] as any[]))),
      ])
      const picks = await Promise.all((drafts ?? []).map(d => sleeper<any[]>(`/draft/${d.draft_id}/picks`).then(ps => ({ startedAt: Number(d.start_time ?? d.last_picked ?? 0), picks: ps ?? [] }), () => ({ startedAt: 0, picks: [] as any[] }))))
      const userOf = new Map((users ?? []).map(u => [u.user_id, u]))
      const teamNames: Record<number, string> = {}
      for (const r of rosters ?? []) {
        const u = userOf.get(r.owner_id)
        teamNames[r.roster_id] = u?.metadata?.team_name || u?.display_name || `Roster ${r.roster_id}`
      }
      const previous = league?.previous_league_id && String(league.previous_league_id) !== '0' ? String(league.previous_league_id) : null
      const settled = league?.status === 'complete'
      entry.settled = settled
      return { log: { season: String(league?.season ?? ''), transactions: byLeg.flat(), drafts: picks, teamNames, faab: Number(league?.settings?.waiver_type) === 2 }, previous, settled }
    })()
    entry.value.catch(() => seasonLogs.delete(leagueId))
    seasonLogs.set(leagueId, entry)
    return entry.value
  }

  /** Completed trades with what each traded pick became (leagueWeek's withPickOutcomes). Best effort: a failed read leaves them as they are. */
  async function pickOutcomes(leagueId: string, trades: TradeTx[], rosters: any[]): Promise<TradeTx[]> {
    if (!trades.some(t => t.sides.some(s => s.picks.length))) return trades
    try {
      const list = (await sleeper<any[]>(`/league/${leagueId}/drafts`)) ?? []
      const drafts = await Promise.all(
        list
          .filter(d => d.status !== 'pre_draft')
          .map(async d => {
            // The league's list can leave the slot order out; the draft's own record has it.
            const [draft, picks] = await Promise.all([d.slot_to_roster_id || d.draft_order ? d : sleeper<any>(`/draft/${d.draft_id}`), sleeper<any[]>(`/draft/${d.draft_id}/picks`)])
            return { draft: { ...d, ...draft }, picks: picks ?? [] }
          }),
      )
      return withPickOutcomes(trades, drafts, rosters)
    } catch {
      return trades
    }
  }

  /** Sleeper's public GraphQL (scores, plays, news): no session, so nothing here can write. */
  async function sleeperPublic(body: unknown, what: string): Promise<any> {
    const res = await get(SLEEPER_GRAPHQL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!res.ok) throw new Error(`Sleeper's ${what} returned ${res.status}`)
    const json = (await res.json()) as any
    if (!json?.data && json?.errors?.length) throw new Error(`Sleeper's ${what}: ${json.errors[0]?.message ?? 'unknown error'}`)
    return json?.data ?? {}
  }
  // A week's stat lines for every player, for a game's fantasy scores. They move with every play,
  // so they're only kept long enough for two screens asking at once to share a read.
  const weekStatsMem = new Map<string, { at: number; rows: Promise<any[]> }>()
  function weekStats(season: string, week: number): Promise<any[]> {
    const key = `${season}|${week}`
    const hit = weekStatsMem.get(key)
    if (hit && Date.now() - hit.at < 10 * 1000) return hit.rows
    const pos = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'].map(p => `position%5B%5D=${p}`).join('&')
    const rows = get(`https://api.sleeper.com/stats/nfl/${season}/${week}?season_type=regular&${pos}`).then(async res => {
      if (!res.ok) throw new Error(`Sleeper's stats returned ${res.status}`)
      return (await res.json()) as any[]
    })
    weekStatsMem.set(key, { at: Date.now(), rows })
    rows.catch(() => weekStatsMem.delete(key))
    return rows
  }
  // A league's scoring doesn't change mid-game: kept ten minutes so a live game's polling doesn't re-read it.
  const scoringMem = new Map<string, { at: number; scoring: Record<string, number> }>()
  async function leagueScoring(leagueId: string): Promise<Record<string, number>> {
    const hit = scoringMem.get(leagueId)
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.scoring
    const scoring = (await sleeper<any>(`/league/${leagueId}`)).scoring_settings ?? {}
    scoringMem.set(leagueId, { at: Date.now(), scoring })
    return scoring
  }

  /** The league's market: KeepTradeCut in this format, else FantasyCalc (the phone's web build,
   *  which KTC's missing CORS header blocks, or a first run with KTC down). */
  async function market(league: any, teams: number): Promise<Market> {
    const positions: string[] = league.roster_positions ?? []
    const superflex = positions.includes('SUPER_FLEX') || positions.filter(p => p === 'QB').length > 1
    const ktc = await keepTradeCut()
    if (ktc) {
      const tier = ktcTier(Number(league.scoring_settings?.bonus_rec_te ?? 0), positions.filter(p => p === 'TE').length)
      return {
        source: 'KeepTradeCut',
        rows: ktc.rows.map(r => ({ name: r.name, pos: r.pos, value: (superflex ? r.sf : r.one)[tier.i], trend: r.trend[superflex ? 1 : 0] })),
        asOf: ktc.asOf,
        stale: ktc.stale,
        scoring: { te: tier.te, passTd: 4 },
      }
    }
    const rec = Number(league.scoring_settings?.rec ?? 1)
    const fc = await fantasyCalc({ teams, qbs: superflex ? 2 : 1, ppr: rec >= 0.75 ? 1 : rec >= 0.25 ? 0.5 : 0 })
    return { source: 'FantasyCalc', rows: fromFantasyCalc(fc.rows), asOf: fc.asOf, stale: fc.stale, scoring: FC_SCORING }
  }

  // Sleeper's weekly projections, as stat lines by player, plus who each player is: the rows carry
  // fresh injury tags without the whole player table. They shift through the week (injury news), so 30 minutes.
  const projMem = new Map<string, { at: number; lines: Record<string, Record<string, number>>; players: Record<string, WeekPlayer> }>()
  async function projectionsFor(season: string, week: number) {
    const key = `${season}|${week}`
    const hit = projMem.get(key)
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit
    const pos = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'].map(p => `position%5B%5D=${p}`).join('&')
    const res = await get(`https://api.sleeper.com/projections/nfl/${season}/${week}?season_type=regular&${pos}`)
    if (!res.ok) throw new Error(`Sleeper's projections returned ${res.status}`)
    const lines: Record<string, Record<string, number>> = {}
    const players: Record<string, WeekPlayer> = {}
    for (const r of (await res.json()) as any[]) {
      if (!r?.player_id) continue
      const id = String(r.player_id)
      if (r.stats) lines[id] = r.stats
      const p = r.player ?? {}
      players[id] = { name: `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || id, team: p.team ?? r.team ?? null, injury: p.injury_status ?? null, pos: p.position ?? null }
    }
    const entry = { at: Date.now(), lines, players }
    projMem.set(key, entry)
    return entry
  }
  const weekProjections = async (season: string, week: number) => (await projectionsFor(season, week)).lines

  /** The user's injury overrides that apply to the current NFL season. */
  async function currentOverrides(settings: Settings) {
    const state = await sleeper<any>('/state/nfl')
    return overridesFor(settings.injuries, String(state.league_season || state.season))
  }

  /** The weeks a pending claim can sit in: this one, and last if waivers haven't run since. */
  async function claimLegs() {
    const state = await sleeper<any>('/state/nfl')
    const week = Math.max(1, Math.min(18, Number(state.display_week || state.week) || 1))
    return week > 1 ? [week - 1, week] : [week]
  }

  /** Your leagues this season, less any hidden in Settings: those send no alerts and stay out of the track record. */
  // A league's open offers (yours, by session) and completed trades, by transaction id, for the
  // offer cards in a DM. An open chat asks every few seconds, so one read serves two minutes.
  const OFFERS_MS = 2 * 60 * 1000
  const offersCache = new Map<string, { at: number; value: Promise<LeagueOffers | null> }>()
  function leagueOffers(leagueId: string, token: string): Promise<LeagueOffers | null> {
    const hit = offersCache.get(leagueId)
    if (hit && Date.now() - hit.at < OFFERS_MS) return hit.value
    const at = Date.now()
    const value = (async (): Promise<LeagueOffers | null> => {
      try {
        const state = await sleeper<any>('/state/nfl')
        const week = Math.max(1, Math.min(18, Number(state.display_week || state.week) || 1))
        // Completed trades from every week (a card can be from an earlier season's league, long finished); open ones only where they can be.
        const [byLeg, pending] = await Promise.all([
          Promise.all(Array.from({ length: 18 }, (_, i) => sleeper<any[]>(`/league/${leagueId}/transactions/${i + 1}`).catch(() => [] as any[]))),
          fetchPending(leagueId, Array.from({ length: week }, (_, i) => i + 1), token),
        ])
        const done = byLeg.flat().filter(t => t?.type === 'trade' && t.status === 'complete').map(t => String(t.transaction_id))
        const info = Object.fromEntries(pending.map(t => [String(t.transaction_id), { leg: Number(t.leg ?? 0), consenters: (t.consenter_ids ?? []).map(Number), expiresAt: offerExpiry(t) }]))
        return { open: pending.map(t => String(t.transaction_id)), done, at, info }
      } catch (e) {
        offersCache.delete(leagueId)
        if (e instanceof SleeperAuthError) throw e
        return null
      }
    })()
    offersCache.set(leagueId, { at, value })
    return value
  }

  async function shownLeagues(userId: string, season: string | number): Promise<any[]> {
    const [leagues, settings] = await Promise.all([sleeper<any[]>(`/user/${userId}/leagues/nfl/${season}`), host.settings()])
    const hidden = new Set(settings.hiddenLeagues ?? [])
    return (leagues ?? []).filter(l => !hidden.has(String(l.league_id)))
  }

  // The big-play watch polls every half minute through a slate, so what moves slowly is kept: the
  // NFL week for ten minutes, and each league's lineup for five (a starter locks at his kickoff).
  let watchState: { at: number; season: string; week: number } | null = null
  let watchLeagues: { at: number; key: string; leagues: WatchedLeague[] } | null = null
  /** games that were live at the last look: read once more after the whistle, for a last-play score */
  let watchLive = new Set<string>()
  async function watchedLeagues(userId: string, season: string, week: number, whole: boolean): Promise<WatchedLeague[]> {
    const key = `${userId}|${season}|${week}|${whole}|${((await host.settings()).hiddenLeagues ?? []).join(',')}`
    if (watchLeagues && watchLeagues.key === key && Date.now() - watchLeagues.at < 5 * 60 * 1000) return watchLeagues.leagues
    const leagues = (await shownLeagues(userId, season)).filter(l => l.status === 'in_season' || l.status === 'post_season')
    const out: WatchedLeague[] = []
    let failed = false
    for (const league of leagues) {
      try {
        const [rosters, matchups] = await Promise.all([sleeper<any[]>(`/league/${league.league_id}/rosters`), sleeper<any[]>(`/league/${league.league_id}/matchups/${week}`)])
        const mine = (rosters ?? []).find(r => r.owner_id === userId || (r.co_owners ?? []).includes(userId))
        const side = mine && (matchups ?? []).find(m => m.roster_id === mine.roster_id)
        // No matchup row (a bye week in the playoffs, a league that's finished): nobody is playing for you there.
        if (!side) continue
        const ids = ((whole ? side.players : side.starters) ?? []).map(String).filter((id: string) => id && id !== '0')
        out.push({ leagueId: String(league.league_id), leagueName: String(league.name ?? 'your league'), scoring: league.scoring_settings ?? {}, ids })
      } catch {
        failed = true
      }
    }
    // A league that failed to load is asked again at the next look, not in five minutes.
    if (!failed) watchLeagues = { at: Date.now(), key, leagues: out }
    return out
  }

  // Sleeper's public rosters sit behind a CDN for five minutes (ten while it revalidates), so a
  // move just made in Sleeper, or by Monte, isn't in them yet. Whenever a session reads the rosters
  // live (see liveRosters), that read is kept and laid over the public copy for as long as the
  // public copy could still be older than it.
  const LIVE_ROSTERS_MS = 10 * 60 * 1000
  const liveMem = new Map<string, { at: number; rosters: any[] }>()
  const keepLive = (leagueId: string, rosters: any[]) => {
    if (rosters.length) liveMem.set(leagueId, { at: Date.now(), rosters })
    return rosters
  }
  async function rostersOf(leagueId: string): Promise<any[]> {
    const pub = await sleeper<any[]>(`/league/${leagueId}/rosters`)
    const live = liveMem.get(leagueId)
    return live && Date.now() - live.at < LIVE_ROSTERS_MS ? overlayRosters(pub ?? [], live.rosters) : pub
  }

  async function league4(leagueId: string, traded = true) {
    return Promise.all([
      sleeper<any>(`/league/${leagueId}`),
      rostersOf(leagueId),
      sleeper<any[]>(`/league/${leagueId}/users`),
      traded ? sleeper<any[]>(`/league/${leagueId}/traded_picks`) : Promise.resolve([] as any[]),
    ])
  }

  return {
    playersMeta,

    /**
     * Drop what is only held to save a repeat read (seconds to an hour), so the next read of each is
     * fresh: what a pull to refresh asks for. The big, slow reads stay as they are: the player
     * table, market values, a finished season, and scouting (which has its own Refresh).
     */
    flush(): void {
      for (const m of [logMem, marketTradeMem, newsMem, weekStatsMem, scoringMem, projMem, offersCache]) m.clear()
      for (const [id, s] of seasonLogs) if (!s.settled) seasonLogs.delete(id)
    },

    /**
     * One manager's dossier: what their trades, rosters and moves in every league they play in say
     * about how they trade (scout/dossier.ts). Public data only. League data is kept for a few hours; `refresh`
     * reads this season's again now. The first read of a manager takes a while: it is a few hundred requests.
     */
    scout: scoutManager,

    /**
     * Radar alerts across your dynasty leagues: a league-mate who just traded, in another league,
     * for a player you hold (scout/radar.ts). Reads every league-mate's dossier, so the first check
     * is slow and the rest ride the league cache. A manager who can't be read is left out.
     */
    async radarAlerts(userId: string, hideNames: boolean): Promise<Alert[]> {
      const state = await sleeper<any>('/state/nfl')
      const leagues = (await shownLeagues(userId, state.league_season || state.season)).filter(l => Number(l.settings?.type) === 2)
      const out: Alert[] = []
      for (const league of leagues) {
        try {
          const id = String(league.league_id)
          const [rosters, users] = await Promise.all([sleeper<any[]>(`/league/${id}/rosters`), sleeper<any[]>(`/league/${id}/users`)])
          const mine = rosters.find(r => r.owner_id === userId || (r.co_owners ?? []).includes(userId))
          if (!mine) continue
          const nameOf = new Map(users.map(u => [u.user_id, (String(u.metadata?.team_name ?? '').trim() || u.display_name) as string]))
          const managers: Array<{ rid: number; name: string; dossier: Dossier }> = []
          for (const r of rosters) {
            if (r === mine || !r.owner_id) continue
            const dossier = await scoutManager(r.owner_id).catch(() => null)
            if (dossier) managers.push({ rid: r.roster_id, name: hideNames ? `Team #${r.roster_id}` : nameOf.get(r.owner_id) ?? `Team #${r.roster_id}`, dossier })
          }
          const holder = new Map<string, number>(rosters.flatMap(r => (r.players ?? []).map((p: string) => [p, r.roster_id] as [string, number])))
          out.push(...radarAlerts(buildRadar({ leagueId: id, managers, myPlayers: new Set<string>(mine.players ?? []), holder }), id))
        } catch {
          /* one league failing leaves the others */
        }
      }
      return out
    },

    /**
     * A player's latest real trades from FantasyCalc's per-player feed, 1QB or superflex: a check on the
     * market's number. Empty when FantasyCalc doesn't know him. Kept for an hour.
     */
    async marketTrades(playerId: string, superflex: boolean): Promise<MarketTrade[]> {
      const key = `${playerId}|${superflex}`
      const hit = marketTradeMem.get(key)
      if (hit && Date.now() - hit.at < 3600 * 1000) return hit.trades
      const qbs = superflex ? 2 : 1
      const fc = await fantasyCalc({ teams: 12, qbs, ppr: 1 })
      const fcId = fc.rows.find(r => String(r.player?.sleeperId ?? '') === playerId)?.player?.id
      if (fcId == null) return []
      const res = await get(`https://api.fantasycalc.com/trades/implied/${fcId}?isDynasty=true&numQbs=${qbs}`)
      if (!res.ok) throw new Error(`FantasyCalc returned ${res.status}`)
      const trades = slimMarketTrades(await res.json())
      marketTradeMem.set(key, { at: Date.now(), trades })
      return trades
    },

    /** A player's recent news from Sleeper's feed (see playerNews.ts), newest first. Kept for five
     *  minutes; `refresh` reads again now. */
    async playerNews(playerId: string, refresh = false): Promise<NewsItem[]> {
      const hit = newsMem.get(playerId)
      if (!refresh && hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.items
      const items = slimNews((await sleeperPublic(playerNewsQuery(playerId), 'news feed')).get_player_news)
      newsMem.set(playerId, { at: Date.now(), items })
      return items
    },

    /** The league's playoff bracket and consolation bracket (see playoffs.ts), with each round's
     *  scores so far. Before the playoffs start it is the bracket as the standings are now. */
    async leaguePlayoffs(leagueId: string): Promise<Playoffs> {
      const [league, rosters, winners, losers, state] = await Promise.all([
        sleeper<any>(`/league/${leagueId}`),
        sleeper<any[]>(`/league/${leagueId}/rosters`),
        sleeper<any[]>(`/league/${leagueId}/winners_bracket`).catch(() => [] as any[]),
        sleeper<any[]>(`/league/${leagueId}/losers_bracket`).catch(() => [] as any[]),
        sleeper<any>('/state/nfl'),
      ])
      // A finished league has played every week; a live one is at the week Sleeper is showing.
      const week = league?.status === 'complete' ? 18 : Number(state?.display_week || state?.week) || 0
      const start = Number(league?.settings?.playoff_week_start) || 0
      const rounds = Math.max(0, ...(winners ?? []).map(g => Number(g?.r) || 0), ...(losers ?? []).map(g => Number(g?.r) || 0))
      const weeks = start && rounds ? [...new Set(Array.from({ length: rounds }, (_, i) => roundWeeks(start, Number(league?.settings?.playoff_round_type) || 0, i + 1, rounds)).flat())].filter(w => w <= week && w <= 18) : []
      const points: Record<number, Record<number, number>> = {}
      await Promise.all(
        weeks.map(async w => {
          const ms = (await sleeper<any[]>(`/league/${leagueId}/matchups/${w}`).catch(() => [] as any[])) ?? []
          points[w] = Object.fromEntries(ms.map(m => [m.roster_id, Number(m.points ?? 0)]))
        }),
      )
      return buildPlayoffs({ league, rosters: rosters ?? [], winners: winners ?? [], losers: losers ?? [], points, week })
    },

    /** Everything that moved a player in this league (see playerHistory.ts), newest first, back
     *  through its earlier seasons. An earlier season that can't be read ends the history there. */
    async playerHistory(leagueId: string, playerId: string): Promise<PlayerEvent[]> {
      const meta = await playersMeta()
      const logs: SeasonLog[] = []
      let id: string | null = leagueId
      for (let i = 0; id && i < HISTORY_SEASONS; i++) {
        const read: SeasonRead | null = await seasonLog(id).catch(e => {
          if (i === 0) throw e
          return null
        })
        if (!read) break
        logs.push(read.log)
        id = read.previous
      }
      return playerHistory(playerId, logs, meta)
    },

    /** A week of NFL games with their scores as they stand (see nflLive.ts); no `week` = the one
     *  Sleeper is showing. Read fresh every time: the caller polls while a game is live. */
    async nflWeek(week?: number): Promise<NflWeekView> {
      const state = await sleeper<any>('/state/nfl')
      const season = String(state.league_season || state.season)
      const currentWeek = Math.max(1, Math.min(18, Number(state.display_week || state.week) || 1))
      const wk = Math.max(1, Math.min(18, Math.floor(week ?? currentWeek)))
      const data = await sleeperPublic(scoresQuery(season, wk), 'scores')
      return { season, week: wk, currentWeek, games: slimScores(data.scores) }
    },

    /** One game: its score, its latest plays (Sleeper serves the last 20) and every player's points in
     *  this league's scoring. Read fresh every time. */
    async nflGame(leagueId: string, gameId: string): Promise<NflGameView> {
      const state = await sleeper<any>('/state/nfl')
      const season = String(state.league_season || state.season)
      const [data, scoring, meta] = await Promise.all([sleeperPublic(gameQuery(season, gameId), 'play-by-play'), leagueScoring(leagueId), playersMeta()])
      const game = slimScore(data.scores?.[0])
      if (!game) throw new Error(`Sleeper has no game ${gameId} this season.`)
      // A game that hasn't kicked off has no stat lines; one that has may lose them to a hiccup without losing the plays.
      const rows = game.state === 'pre' ? [] : await weekStats(season, game.week).catch(() => [])
      return {
        game,
        plays: slimPlays(data.plays, { home: game.home, away: game.away, scoring, meta }),
        players: gamePlayers(rows, gameId, scoring, meta),
        asOf: new Date().toISOString(),
      }
    },

    /**
     * Big plays in the games on now by players you start (or roster), for notifications, with
     * whether a game of theirs is live (`watching`: look again in half a minute) and when the next
     * one kicks off. All public reads: the week's scores, then one plays read per live game of yours.
     */
    async bigPlays(userId: string, mode: BigPlayMode, hideNames: boolean): Promise<{ plays: BigPlay[]; watching: boolean; nextKickoff: number | null }> {
      if (mode === 'off') return { plays: [], watching: false, nextKickoff: null }
      if (!watchState || Date.now() - watchState.at > 10 * 60 * 1000) {
        const state = await sleeper<any>('/state/nfl')
        watchState = { at: Date.now(), season: String(state.league_season || state.season), week: Math.max(1, Math.min(18, Number(state.display_week || state.week) || 1)) }
      }
      const { season, week } = watchState
      const games = slimScores((await sleeperPublic(scoresQuery(season, week), 'scores')).scores)
      const upcoming = games.filter(g => g.state !== 'done')
      if (!upcoming.length && !watchLive.size) return { plays: [], watching: false, nextKickoff: null }
      const [leagues, { players }] = await Promise.all([watchedLeagues(userId, season, week, mode === 'roster'), projectionsFor(season, week)])
      const teams = new Set<string>()
      // A team defense's id is its team.
      for (const l of leagues) for (const id of l.ids) teams.add(players[id]?.team ?? (/^[A-Z]{2,3}$/.test(id) ? id : ''))
      const mine = games.filter(g => teams.has(g.home) || teams.has(g.away))
      const live = mine.filter(g => g.state === 'live')
      const read = mine.filter(g => g.state === 'live' || watchLive.has(g.id))
      watchLive = new Set(live.map(g => g.id))
      const now = Date.now()
      const found = await Promise.all(
        read.map(g =>
          sleeperPublic(playsQuery(season, g.id), 'play-by-play').then(
            d => bigPlaysIn(d.plays, { leagues, players, mode, now, hideNames }),
            () => [] as BigPlay[],
          ),
        ),
      )
      const next = mine.filter(g => g.state === 'pre' && g.kickoff > 0).map(g => g.kickoff)
      return { plays: found.flat(), watching: live.length > 0, nextKickoff: next.length ? Math.min(...next) : null }
    },

    async findUser(username: string) {
      const u = await sleeper<any>(`/user/${encodeURIComponent(username.trim())}`)
      if (!u?.user_id) throw new Error(`No Sleeper user named "${username}"`)
      return { user_id: u.user_id as string, display_name: (u.display_name ?? username) as string }
    },

    async listLeagues(userId: string): Promise<LeagueSummary[]> {
      const state = await sleeper<any>('/state/nfl')
      const season = state.league_season || state.season
      const leagues = await sleeper<any[]>(`/user/${userId}/leagues/nfl/${season}`)
      return (leagues ?? []).map(summarise)
    },

    /** `token`: with a Sleeper session the rosters are read live first, so a move made a moment ago shows. */
    async leagueContext(leagueId: string, userId: string, token?: string | null): Promise<LeagueContext> {
      // Best effort: without it the league still opens, on the public rosters.
      if (token) await liveRosters(leagueId, token).then(rs => keepLive(leagueId, rs), () => undefined)
      const [[league, rosters, users, traded], state] = await Promise.all([league4(leagueId), sleeper<any>('/state/nfl')])
      // The trade block is a nicety: a league still opens when it can't be read.
      const block = await readTradeBlock(leagueId, rosters).catch(() => undefined)
      const nameOfUser = new Map(users.map(u => [u.user_id, u.display_name as string]))
      const userOf = new Map(users.map(u => [u.user_id, u]))
      const infos: RosterInfo[] = rosters.map(r => ({
        roster_id: r.roster_id,
        owner_id: r.owner_id ?? null,
        display_name: nameOfUser.get(r.owner_id) ?? `Roster ${r.roster_id}`,
        team_name: String(userOf.get(r.owner_id)?.metadata?.team_name ?? '').trim() || nameOfUser.get(r.owner_id) || `Roster ${r.roster_id}`,
        avatar: userAvatar(userOf.get(r.owner_id)),
        players: r.players ?? [],
        wins: Number(r.settings?.wins ?? 0),
        losses: Number(r.settings?.losses ?? 0),
        pf: Number(r.settings?.fpts ?? 0) + Number(r.settings?.fpts_decimal ?? 0) / 100,
        pa: Number(r.settings?.fpts_against ?? 0) + Number(r.settings?.fpts_against_decimal ?? 0) / 100,
        faab: faabLeft(league, r),
        waiverPosition: r.settings?.waiver_position != null ? Number(r.settings.waiver_position) : null,
      }))
      const mine = rosters.find(r => r.owner_id === userId || (r.co_owners ?? []).includes(userId))
      // Before the rookie draft the next draft is this season's; after it, next season's.
      const draftSeason = league.status === 'pre_draft' ? String(league.season) : String(Number(league.season) + 1)
      const draftRounds = Number(league.settings?.draft_rounds) || 3
      const owners = pickOwners(infos, traded, draftSeason, draftRounds)
      const firstOwner: Record<number, number> = {}
      for (const r of infos) firstOwner[r.roster_id] = owners.get(`${r.roster_id}:1`) ?? r.roster_id
      return {
        league: summarise(league),
        rosters: infos,
        myRosterId: mine?.roster_id ?? null,
        draftSeason,
        draftRounds,
        myPicks: ownedPicks(infos, owners, draftSeason, mine?.roster_id ?? null),
        firstOwner,
        pickOwner: Object.fromEntries(owners),
        week: Number(state?.display_week ?? state?.week ?? 0),
        ...(block ? { block } : {}),
        ...(mine ? { spots: { taxi: mine.taxi ?? [], ir: mine.reserve ?? [], starters: (mine.starters ?? []).filter((s: string) => s && s !== '0'), taxiSlots: taxiSlots(league) } } : {}),
        fetchedAt: new Date().toISOString(),
      }
    },

    async runPickOdds(leagueId: string, opts: PickOddsOpts): Promise<BBResult> {
      // The rosters key the saved result: one from before a trade or waiver claim must not be served after it.
      const [meta, settings, rosters] = await Promise.all([playersMeta(), host.settings(), rostersOf(leagueId).catch(() => null)])
      const overrides = await currentOverrides(settings)
      const seed = opts.seed ?? settings.seed
      const model = opts.model ?? settings.model ?? 'B'
      const forced = opts.forced ?? {}
      const draftOrder = opts.draftOrder ?? draftOrderFor(settings, leagueId)
      // Screens start this sim on their own, and on a phone it holds the UI thread. A recent result
      // for the same inputs serves them; only a run asked for by hand or a what-if always simulates.
      const baseline = !Object.values(forced).some(w => w.length)
      const key = simCacheKey({ leagueId, sims: opts.sims, strengthCV: opts.strengthCV, seed, model, overrides, rosters: rosters ? rosterSig(rosters) : 'unknown', draftOrder })
      if (opts.cached && baseline) {
        const saved = await cachedJson<BBResult & { ranAt?: string }>(key)
        // weekWinPct: a run saved before the schedule's per-game odds existed is re-run once.
        if (saved && simResultFresh(saved.ranAt) && saved.weekWinPct) return saved
      }
      const result = (await host.runEngine({ kind: 'bb', leagueId, sims: opts.sims, strengthCV: opts.strengthCV, forced, seed, model, draftOrder, playersMeta: meta, overrides })) as BBResult
      if (baseline) await host.cacheWrite(key, JSON.stringify(result)).catch(() => undefined)
      return result
    },

    async runPwopr(leagueId: string): Promise<PWOPRResult> {
      return (await host.runEngine({ kind: 'pwopr', leagueId, overrides: await currentOverrides(await host.settings()) })) as PWOPRResult
    },

    async leagueOverview(leagueId: string): Promise<OverviewData> {
      const l4 = league4(leagueId)
      const [[league, rosters, users, traded], meta, book, byes, stats, form] = await Promise.all([
        l4,
        playersMeta(),
        host.loadBook(),
        // Byes only mean something mid-season; a schedule failure just leaves them unflagged.
        sleeper<any>('/state/nfl')
          .then(async state => {
            if (state.season_type !== 'regular') return null
            const week = Number(state.display_week || state.week) || 0
            return week ? { week, games: await nflSchedule(String(state.league_season || state.season)) } : null
          })
          .catch(() => null),
        // Season-to-date stats for production share; in season only, and a miss just hides it.
        l4.then(([l]) => (l.status === 'in_season' ? liveStats(Number(l.season)) : undefined)).catch(() => undefined),
        // For starter quality: the season being played (playoffs and a finished season included), and the one
        // before it. A league that hasn't kicked off leans on the latest season with games in it.
        l4.then(async ([l]) => {
          const season = Number(l.season)
          const played = l.status === 'in_season' || l.status === 'post_season' || l.status === 'complete'
          if (played) return { now: await liveStats(season), last: await seasonStats(season - 1).catch(() => undefined) }
          const latest = await liveStats(season)
          const hasGames = !!latest && Object.values(latest).some(s => (s?.gp ?? 0) > 0)
          return { now: undefined, last: hasGames ? latest : await seasonStats(season - 1).catch(() => undefined) }
        }).catch(() => ({ now: undefined, last: undefined })),
      ])
      return buildOverview({ book, league, rosters, users, traded, meta, byes, stats, formStats: form.now, lastStats: form.last })
    },

    async ranks(leagueId: string, userId: string): Promise<RanksData> {
      const [[league, rosters, users], meta, book] = await Promise.all([league4(leagueId, false), playersMeta(), host.loadBook()])
      return buildRanks({ book, league, rosters, users, meta, userId })
    },

    async startSit(leagueId: string, userId: string): Promise<StartSitData> {
      const [[league, rosters, users], state, meta, settings] = await Promise.all([
        league4(leagueId, false),
        sleeper<any>('/state/nfl'),
        playersMeta(),
        host.settings(),
      ])
      const season = String(state.league_season || state.season)
      const week = Number(state.display_week || state.week) || 1
      const [book, matchups, schedule, stats] = await Promise.all([
        host.loadBook(),
        sleeper<any[]>(`/league/${leagueId}/matchups/${week}`),
        nflSchedule(season),
        seasonStats(Number(season) - 1).catch(() => ({}) as SeasonStats),
      ])
      return buildStartSit({
        wb: book.wb,
        sheetPath: book.path,
        modifiedAt: book.modifiedAt,
        league,
        rosters,
        users,
        matchups,
        schedule,
        stats,
        meta,
        userId,
        week,
        overrides: overridesFor(settings.injuries, season),
      })
    },

    async trades(leagueId: string, userId: string): Promise<TradeData> {
      const [[league, rosters, users, traded], meta, settings, state] = await Promise.all([
        league4(leagueId),
        playersMeta(),
        host.settings(),
        sleeper<any>('/state/nfl').catch(() => null),
      ])
      const [book, mk, stats] = await Promise.all([
        host.loadBook(),
        market(league, rosters.length),
        league.status === 'in_season' ? liveStats(Number(league.season)) : Promise.resolve(undefined),
      ])
      return buildTrades({
        wb: book.wb,
        sheetPath: book.path,
        modifiedAt: book.modifiedAt,
        league,
        rosters,
        users,
        traded,
        meta,
        market: mk,
        stats,
        beta: settings.marketBeta?.[leagueId] ?? 1,
        userId,
        nflWeek: state?.season_type === 'regular' || state?.season_type === 'post' ? Number(state.week) || null : null,
      })
    },

    async draft(leagueId: string, userId: string, draftId?: string): Promise<DraftData> {
      const [drafts, state, meta] = await Promise.all([sleeper<any[]>(`/league/${leagueId}/drafts`), sleeper<any>('/state/nfl'), playersMeta()])
      const id = draftId?.trim() || defaultDraft((drafts ?? []).map(summariseDraft))?.draft_id
      if (!id) throw new Error('This league has no Sleeper draft yet. Sleeper creates next season’s after the league renews.')
      const [draft, picks, traded] = await Promise.all([
        sleeper<any>(`/draft/${id}`),
        sleeper<any[]>(`/draft/${id}/picks`),
        sleeper<any[]>(`/draft/${id}/traded_picks`),
      ])
      if (!draft?.draft_id) throw new Error(`No Sleeper draft with id ${id}`)
      // A mock (or another league's draft) brings its own league, or none at all.
      const draftLeague = draft.league_id ? String(draft.league_id) : null
      // A mock has no league: name its seats from the users in its draft order (bots have none).
      const [league, rosters, users] = draftLeague
        ? await league4(draftLeague, false)
        : [null, [], await Promise.all(Object.keys(draft.draft_order ?? {}).map(u => sleeper<any>(`/user/${u}`).catch(() => null))).then(us => us.filter(Boolean))]
      const book = await host.loadBook()
      return buildDraft({
        wb: book.wb,
        sheetPath: book.path,
        modifiedAt: book.modifiedAt,
        draft,
        drafts: draftLeague === leagueId ? drafts : [...drafts, draft],
        league,
        rosters,
        users,
        traded,
        picks,
        meta,
        userId,
        nflSeason: String(state.league_season || state.season),
      })
    },

    async draftPicks(draftId: string): Promise<DraftPoll> {
      const [draft, picks] = await Promise.all([sleeper<any>(`/draft/${draftId}`), sleeper<any[]>(`/draft/${draftId}/picks`)])
      return buildPoll(draft, picks)
    },

    async searchPlayers(query: string): Promise<PlayerHit[]> {
      const q = normName(query)
      if (q.length < 2) return []
      const meta = await playersMeta()
      const hits: Array<PlayerHit & { score: number }> = []
      for (const [id, p] of Object.entries(meta)) {
        if (!SKILL.has(p.position)) continue
        const n = normName(nameOf(p))
        const at = n.indexOf(q)
        if (at < 0) continue
        // Prefer name starts and players on a team, then anyone with a search rank.
        const score = (at === 0 || n[at - 1] === ' ' ? 0 : 1000) + (p.team ? 0 : 500) + Math.min(999, Number(p.search_rank) || 999)
        hits.push({ id, name: nameOf(p), pos: p.position, team: p.team ?? 'FA', injury: p.injury_status ?? '', score })
      }
      return hits
        .sort((a, b) => a.score - b.score)
        .slice(0, 12)
        .map(({ score: _s, ...h }) => h)
    },

    /** Bio from the cached player table, and this season's games from Sleeper's per-player weekly
     *  stats (an undocumented endpoint Sleeper's own player pages use). Before this season's first
     *  game, his last season's instead. `seasons` lists the rest for playerGames. */
    async playerInfo(id: string): Promise<PlayerInfo> {
      const [meta, state, board] = await Promise.all([playersMeta(), sleeper<any>('/state/nfl'), boardRanks()])
      const p = meta[id]
      if (!p) throw new Error(`Sleeper has no player ${id}.`)
      const season = String(state.league_season || state.season)
      const num = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
      // Back to his rookie year: Sleeper's rookie_year when it has one, else years of experience.
      const first = num(p.metadata?.rookie_year) ?? Number(season) - (num(p.years_exp) ?? 0)
      const seasons = Array.from({ length: Math.min(20, Math.max(1, Number(season) - first + 1)) }, (_, i) => String(Number(season) - i))
      const team = p.team ?? ''
      const schedule = team ? await nflGames(season).then(s => teamWeeks(s.list, team), () => null) : null
      let shown = season
      let games = await gameLogs(id, season, season)
      if (!games.length && seasons[1]) {
        const last = await gameLogs(id, seasons[1], season).catch(() => [])
        if (last.length) [shown, games] = [seasons[1], last]
      }
      return {
        id,
        name: nameOf(p),
        pos: p.position ?? '',
        team: p.team ?? 'FA',
        age: num(p.age),
        height: num(p.height),
        weight: num(p.weight),
        college: p.college || null,
        yearsExp: num(p.years_exp),
        injury: p.injury_status ?? '',
        season: shown,
        games,
        seasons,
        schedule: schedule?.length ? { season, weeks: schedule } : null,
        board: board ? board.get(id) ?? { plain: null, tep: null } : null,
      }
    },

    async playerGames(id: string, season: string): Promise<GameLog[]> {
      const state = await sleeper<any>('/state/nfl')
      return gameLogs(id, season, String(state.league_season || state.season))
    },

    /** The regular season week by week. A finished week's scores are kept for the session; this
     *  week's and later ones are re-read, since scores (and stat corrections) still move. */
    async leagueSchedule(leagueId: string): Promise<LeagueSchedule> {
      const state = await sleeper<any>('/state/nfl')
      const season = String(state.league_season || state.season)
      const currentWeek = Number(state.display_week || state.week) || 0
      const [[league, rosters, users], nfl] = await Promise.all([league4(leagueId, false), nflSchedule(season).catch(() => null)])
      const live = league.status === 'in_season' || league.status === 'post_season'
      // This week's NFL games, when all of them are over: the week is played even though Sleeper still shows it.
      const statuses = Object.values(nfl ?? {}).map(byWeek => byWeek[currentWeek]).filter(s => s != null)
      const currentDone = statuses.length > 0 && statuses.every(s => s === 'complete')
      const matchups: Record<number, any[]> = {}
      await Promise.all(
        regularWeeks(league).map(async w => {
          const key = `${leagueId}|${league.season}|${w}`
          const hit = schedMem.get(key)
          if (hit) return void (matchups[w] = hit)
          const ms = (await sleeper<any[]>(`/league/${leagueId}/matchups/${w}`)) ?? []
          matchups[w] = ms
          // Settled: two weeks back (past Tuesday's stat corrections), or a finished season.
          if (league.status === 'complete' || (live && w < currentWeek - 1)) schedMem.set(key, ms)
        }),
      )
      return buildSchedule({ league, rosters, users, season: String(league.season ?? season), currentWeek, matchups, currentDone })
    },

    /** A week's head-to-head pairs (this week unless `pick` says another): scores so far, starters and
     *  benches, and Monte's win chance. A week already played reads back as it finished; one to come
     *  shows the lineups as they are set now, on Sleeper's projections. */
    async leagueWeek(leagueId: string, pick?: number): Promise<LeagueWeek> {
      const state = await sleeper<any>('/state/nfl')
      const season = String(state.league_season || state.season)
      const currentWeek = Number(state.display_week || state.week) || 1
      const week = pick != null && Number.isFinite(pick) ? Math.max(1, Math.min(18, Math.floor(pick))) : currentWeek
      const [[league, rosters, users], matchups, projections, schedule, meta] = await Promise.all([
        league4(leagueId, false),
        sleeper<any[]>(`/league/${leagueId}/matchups/${week}`),
        weekProjections(season, week),
        nflSchedule(season),
        playersMeta(),
      ])
      return buildLeagueWeek({ league, rosters, users, matchups: matchups ?? [], projections, schedule, meta, season, week, currentWeek })
    },

    /**
     * The league's completed trades this season (public), and with a session token your open
     * offers. A refused token or a GraphQL failure only empties `pending`, with a note.
     */
    /** An offer in this league was just answered or withdrawn: chat cards must read where it stands again. */
    offersChanged(leagueId: string): void {
      offersCache.delete(leagueId)
    },

    async leagueTrades(leagueId: string, token: string | null): Promise<LeagueTrades> {
      const state = await sleeper<any>('/state/nfl')
      const week = Math.max(1, Math.min(18, Number(state.display_week || state.week) || 1))
      const legs = Array.from({ length: week }, (_, i) => i + 1)
      const [[, rosters], meta, byLeg] = await Promise.all([
        league4(leagueId, false),
        playersMeta(),
        Promise.all(legs.map(l => sleeper<any[]>(`/league/${leagueId}/transactions/${l}`).catch(() => [] as any[]))),
      ])
      const rosterOf = new Map<string, number>()
      for (const r of rosters) for (const u of [r.owner_id, ...(r.co_owners ?? [])]) if (u) rosterOf.set(String(u), r.roster_id)
      const norm = (t: any) => normaliseTrade(t, meta, u => rosterOf.get(u) ?? null)
      const done = byLeg
        .flat()
        .filter(t => t?.type === 'trade' && t.status === 'complete')
        .map(norm)
        .sort((a, b) => b.created - a.created)
      const recent = await pickOutcomes(leagueId, done, rosters)
      if (!token) return { pending: null, pendingNote: 'Connect Sleeper in Settings to see your open offers.', recent }
      try {
        const pending = (await fetchPending(leagueId, legs, token)).map(norm).sort((a, b) => b.created - a.created)
        // Seen: on offers you sent, has each partner read your DM with them since? Best effort.
        const me = readToken(token)?.userId ?? null
        const mine = me ? rosterOf.get(me) ?? null : null
        const sent = pending.filter(t => mine != null && t.creator === mine)
        if (me && sent.length) {
          const ownerOf = new Map<number, string>(rosters.filter((r: any) => r.owner_id).map((r: any) => [r.roster_id, String(r.owner_id)]))
          const partners = (t: TradeTx) => t.sides.map(x => x.rosterId).filter(r => r !== mine).map(r => ownerOf.get(r)).filter((u): u is string => !!u)
          try {
            const ids = [...new Set(sent.flatMap(partners))]
            const dms = await findDms(me, ids, token)
            const reads = await readMarkers(Object.values(dms).map(id => ({ type: 'dm' as const, id, label: '', leagueId: null })), new Set(ids), token)
            const lastRead = new Map(reads.map(r => [r.userId, r.lastRead]))
            // A transaction's id and a message's are both Sleeper snowflakes, so they order in time.
            for (const t of sent) t.seen = partners(t).length > 0 && partners(t).every(u => !!lastRead.get(u) && snowflakeAfter(lastRead.get(u)!, t.id))
          } catch (e) {
            if (e instanceof SleeperAuthError) throw e
            for (const t of sent) t.seen = null
          }
        }
        return { pending, pendingNote: null, recent }
      } catch (e) {
        const note = e instanceof SleeperAuthError ? 'Sleeper refused the saved token, so open offers are hidden. Connect Sleeper again in Settings.' : `Couldn’t read open offers: ${e instanceof Error ? e.message : String(e)}`
        return { pending: null, pendingNote: note, recent }
      }
    },

    /**
     * The league's waivers, all read-only. The public API covers everything but your own open claims;
     * those need the session token, and failing to read them only leaves them out, with a note.
     */
    async waiverDesk(leagueId: string, userId: string, token: string | null): Promise<WaiverDesk> {
      const state = await sleeper<any>('/state/nfl')
      const week = Math.max(1, Math.min(18, Number(state.display_week || state.week) || 1))
      const [[league, rosters], meta, byLeg] = await Promise.all([
        league4(leagueId, false),
        playersMeta(),
        Promise.all(Array.from({ length: week }, (_, i) => sleeper<any[]>(`/league/${leagueId}/transactions/${i + 1}`).catch(() => [] as any[]))),
      ])
      const mineIn = (rs: any[]) => rs.find(r => r.owner_id === userId || (r.co_owners ?? []).includes(userId)) ?? null
      let roster = mineIn(rosters)
      // The public rosters can be 5 minutes old, which shows a move Monte just made as not done yet.
      if (token && roster) roster = mineIn(await liveRosters(leagueId, token).then(rs => keepLive(leagueId, rs), () => [])) ?? roster
      let pending: any[] | null = null
      let pendingNote: string | null = null
      if (!token) pendingNote = 'Connect Sleeper in Settings to see your pending claims.'
      else if (!roster) pending = []
      else {
        try {
          pending = await fetchPendingClaims(leagueId, week > 1 ? [week - 1, week] : [week], roster.roster_id, token)
        } catch (e) {
          pendingNote = e instanceof SleeperAuthError ? 'Sleeper refused the saved session, so pending claims are hidden. Connect Sleeper again in Settings.' : `Couldn’t read pending claims: ${e instanceof Error ? e.message : String(e)}`
        }
      }
      return buildWaiverDesk({ league, roster, transactions: byLeg.flat(), pending, pendingNote, meta })
    },

    /**
     * Place a waiver claim, after checking it against the league as it stands right now: what's on
     * screen can be hours old. Any problem throws, and nothing is sent.
     */
    async sendWaiverClaim(c: WaiverClaim, token: string): Promise<AddResult> {
      const legs = await claimLegs()
      const [league, rosters, open, meta] = await Promise.all([sleeper<any>(`/league/${c.leagueId}`), liveRosters(c.leagueId, token), fetchPendingClaims(c.leagueId, legs, c.rosterId, token), playersMeta()])
      const problem = claimProblem(c, league, rosters, open, meta)
      if (problem) throw new Error(problem)
      // A free agent is added at once. Sleeper refuses that for a player still on waivers, changing
      // nothing, and only then does it become a claim: the same choice Sleeper's own Add button makes.
      try {
        return { kind: 'added', ...(await addFreeAgent(c, token)) }
      } catch (e) {
        if (!isOnWaivers(e)) throw e
      }
      return { kind: 'claimed', ...(await submitClaim(c, legs, token)) }
    },

    /** Cancel one of your pending claims, read fresh so a claim that already ran isn't touched. */
    async cancelWaiverClaim(ref: ClaimRef, token: string) {
      const legs = await claimLegs()
      return cancelClaim(ref, await fetchPendingClaims(ref.leagueId, legs, ref.rosterId, token), legs, token)
    },

    /** Change the bid on one of your pending claims, checked against your budget as it is now. */
    async updateWaiverBid(ref: ClaimRef, bid: number, token: string) {
      const legs = await claimLegs()
      const [league, rosters, open] = await Promise.all([sleeper<any>(`/league/${ref.leagueId}`), liveRosters(ref.leagueId, token), fetchPendingClaims(ref.leagueId, legs, ref.rosterId, token)])
      const s = league.settings ?? {}
      const used = Number(rosters.find(r => r.roster_id === ref.rosterId)?.settings?.waiver_budget_used ?? 0)
      const bad = bidProblem(bid, Number(s.waiver_type) === 2 ? { left: Math.max(0, Number(s.waiver_budget ?? 0) - used), minBid: Number(s.waiver_bid_min ?? 0) } : null)
      if (bad) throw new Error(bad)
      return updateClaimBid(ref, bid, open, legs, token)
    },

    /** The league's settings in words: format, roster, scoring, waivers, trades, playoffs. */
    async leagueRules(leagueId: string): Promise<LeagueRules> {
      return buildLeagueRules(await sleeper<any>(`/league/${leagueId}`))
    },

    /** Move a player on or off IR, after checking the league's rules against the roster as it is now. */
    async moveIr(m: IrMove, token: string) {
      const [league, rosters, meta] = await Promise.all([sleeper<any>(`/league/${m.leagueId}`), liveRosters(m.leagueId, token), playersMeta()])
      const mine = rosters.find(r => r.roster_id === m.rosterId)
      const problem = irProblem(m, league, mine, meta)
      if (problem) throw new Error(problem)
      return moveIr(m, mine.reserve ?? [], token)
    },

    /** Move a player on or off the taxi squad, checked against the roster as it is now. */
    async moveTaxi(m: TaxiMove, token: string) {
      const [league, rosters, pub, meta] = await Promise.all([sleeper<any>(`/league/${m.leagueId}`), liveRosters(m.leagueId, token), sleeper<any[]>(`/league/${m.leagueId}/rosters`).catch(() => [] as any[]), playersMeta()])
      const mine = rosters.find(r => r.roster_id === m.rosterId)
      // The live read doesn't carry the lineup; the public one does, a few minutes old at worst.
      const starters = (pub ?? []).find(r => r.roster_id === m.rosterId)?.starters ?? []
      const problem = taxiProblem(m, league, mine && { ...mine, starters }, meta)
      if (problem) throw new Error(problem)
      const done = await moveTaxi(m, mine.taxi ?? [], token)
      // So the next read of this league shows the move, not the public copy from before it.
      await liveRosters(m.leagueId, token).then(rs => keepLive(m.leagueId, rs), () => undefined)
      return done
    },

    /**
     * Monte's matchup win chances against how this season's finished games came out, across your
     * leagues. A finished week can't change, so each league's weeks are scored once and kept. Playoff
     * weeks are left out: only bracket games pair up, and consolation games blur the picture.
     */
    async trackRecord(userId: string): Promise<TrackRecord> {
      const state = await sleeper<any>('/state/nfl')
      const season = String(state.league_season || state.season)
      const throughWeek = state.season_type === 'regular' || state.season_type === 'post' ? Math.max(0, Math.min(18, Number(state.week) - 1)) : 0
      const leagues = await shownLeagues(userId, season)
      const meta = await playersMeta()
      const games: ScoredGame[] = []
      let scored = 0
      for (const { league_id: id } of leagues) {
        try {
          const [league, rosters, users] = await league4(id, false)
          const end = Number(league.settings?.playoff_week_start) || 19
          const before = games.length
          for (let week = 1; week <= throughWeek && week < end; week++) {
            const key = `record_${id}_${season}_${week}.json`
            let found = await cachedJson<ScoredGame[]>(key)
            if (!found) {
              const [matchups, projections] = await Promise.all([sleeper<any[]>(`/league/${id}/matchups/${week}`), weekProjections(season, week)])
              found = forecastGames(buildLeagueWeek({ league, rosters, users, matchups: matchups ?? [], projections, schedule: {}, meta, season, week, pregame: true }))
              if (found.length) await host.cacheWrite(key, JSON.stringify(found))
            }
            games.push(...found)
          }
          if (games.length > before) scored++
        } catch (e) {
          console.warn(`track record skipped league ${id}:`, e instanceof Error ? e.message : e)
        }
      }
      return { season, throughWeek, leagues: scored, ...scoreForecasts(games) }
    },

    /**
     * Every player this user holds across their leagues this season (hidden ones left out), with
     * where he sits on each roster, his place on your sheet and the market's value. One league
     * failing leaves the others, and is counted.
     */
    async portfolio(userId: string): Promise<Portfolio> {
      const state = await sleeper<any>('/state/nfl')
      const [leagues, meta, board, fc] = await Promise.all([
        shownLeagues(userId, state.league_season || state.season),
        playersMeta(),
        boardRanks(),
        fantasyCalc({ teams: 12, qbs: 2, ppr: 1 }).catch(() => null),
      ])
      const market = new Map((fc?.rows ?? []).flatMap(r => (r.player?.sleeperId != null && r.value ? [[String(r.player.sleeperId), Number(r.value)] as const] : [])))
      const out: Portfolio = { leagues: [], players: {}, failed: 0, asOf: new Date().toISOString() }
      await Promise.all(
        leagues.map(async league => {
          try {
            const id = String(league.league_id)
            const mine = (await rostersOf(id)).find(r => r.owner_id === userId || (r.co_owners ?? []).includes(userId))
            if (!mine) return
            const s = summarise(league)
            out.leagues.push({ leagueId: id, name: s.name, dynasty: Number(league.settings?.type) === 2, superflex: s.superflex, teams: s.total_rosters, players: rosterSpots(mine) })
          } catch {
            out.failed++
          }
        }),
      )
      // Sleeper's own order, whatever order the reads came back in.
      const order = new Map(leagues.map((l, i) => [String(l.league_id), i]))
      out.leagues.sort((a, b) => order.get(a.leagueId)! - order.get(b.leagueId)!)
      for (const l of out.leagues)
        for (const { id } of l.players) {
          if (out.players[id]) continue
          const p = meta[id]
          const b = board?.get(id)
          out.players[id] = { id, name: p ? nameOf(p) : id, pos: p?.position ?? '', team: p?.team ?? 'FA', age: typeof p?.age === 'number' ? p.age : null, rank: (b?.plain ?? b?.tep)?.rank ?? null, market: market.get(id) ?? null }
        }
      return out
    },

    /**
     * Offers waiting on your answer in every league, for notifications. A new offer lands in the
     * current week's leg, so two legs are enough and this stays light. One league failing doesn't
     * cost the others; a refused token stops the check, and it's for the caller to decide what to do.
     */
    async receivedOffers(userId: string, token: string): Promise<FoundOffer[]> {
      const state = await sleeper<any>('/state/nfl')
      const season = state.league_season || state.season
      const week = Math.max(1, Math.min(18, Number(state.display_week || state.week) || 1))
      const legs = week > 1 ? [week - 1, week] : [week]
      const leagues = await shownLeagues(userId, season)
      const out: FoundOffer[] = []
      for (const league of leagues) {
        try {
          const pending = await fetchPending(league.league_id, legs, token)
          if (!pending.length) continue
          const [rosters, users] = await Promise.all([sleeper<any[]>(`/league/${league.league_id}/rosters`), sleeper<any[]>(`/league/${league.league_id}/users`)])
          out.push(...offersInLeague({ league, rosters, users, pending, userId }))
        } catch (e) {
          if (e instanceof SleeperAuthError) throw e
        }
      }
      return out
    },

    /**
     * Post the DM Sleeper's own app sends with an offer (see sleeperTradeDm.ts). The offer already
     * stands; this only tells the partner. Throws if the DM didn't go out.
     */
    async announceTrade(p: TradeProposal, transactionId: string, token: string): Promise<void> {
      const [[league, rosters, users], players] = await Promise.all([league4(p.leagueId, false), playersMeta()])
      const dm = buildTradeDm({ proposal: p, transactionId, leagueName: String(league?.name ?? ''), rosters, users, players })
      await postTradeDm(dm, token)
    },

    /**
     * Every DM and every shown league's chat, newest activity first (see chat.ts). The DMs are the
     * part that must work; league chats that can't be read are left out, with a note.
     */
    async chatInbox(userId: string, token: string): Promise<ChatInbox> {
      const state = await sleeper<any>('/state/nfl')
      const leagues = await shownLeagues(userId, state.league_season || state.season).catch(() => [] as any[])
      let note: string | null = null
      const [dms, chats] = await Promise.all([
        fetchDms(userId, token),
        fetchLeagueThreads(userId, leagues, token).catch(e => {
          if (e instanceof SleeperAuthError) throw e
          note = `Couldn’t read the league chats: ${e instanceof Error ? e.message : String(e)}`
          return [] as ChatThread[]
        }),
      ])
      return { threads: sortThreads([...dms, ...chats]), note }
    },

    /**
     * One page of a chat, oldest first; `before` asks for the page older than that message. Sends no
     * read receipt. A DM's offer cards are marked with where each offer stands now, league by league;
     * a league whose trades can't be read just leaves its cards unmarked.
     */
    async chatThread(userId: string, token: string, ref: ChatRef, before?: string): Promise<ChatPage> {
      const page = await fetchThread(ref, userId, token, before)
      if (ref.type !== 'dm') return page
      const leagueIds = [...new Set(page.messages.map(m => (m.attachment?.kind === 'trade' ? m.attachment.leagueId : '')).filter(Boolean))]
      if (!leagueIds.length) return page
      const found = await Promise.all(leagueIds.map(id => leagueOffers(id, token)))
      return { ...page, messages: withOfferStates(page.messages, Object.fromEntries(leagueIds.map((id, i) => [id, found[i]]))) }
    },

    /**
     * Post a message in a chat as the user. Writing in a chat shows you're there, so the chat is
     * then marked read in Sleeper up to that message; that part failing is not worth an error.
     */
    async chatSend(userId: string, token: string, ref: ChatRef, text: string): Promise<ChatMessage> {
      const sent = await sendMessage(ref, text, userId, token)
      await markRead(ref, sent.id, token).catch(e => {
        if (e instanceof SleeperAuthError) throw e
      })
      return sent
    },

    /** Post a picture in a chat as the user (see sendPicture), then mark the chat read like any message sent. */
    async chatSendPicture(userId: string, token: string, ref: ChatRef, form: FormData, info: ChatFileInfo, text: string): Promise<ChatMessage> {
      const sent = await sendPicture(ref, form, info, text, userId, token)
      await markRead(ref, sent.id, token).catch(e => {
        if (e instanceof SleeperAuthError) throw e
      })
      return sent
    },

    /** Give a message a reaction, or take yours back. */
    chatReact(token: string, ref: ChatRef, messageId: string, reaction: string, on: boolean): Promise<void> {
      return setReaction(ref, messageId, reaction, on, token)
    },

    /** Mark a chat read in Sleeper up to this message: the one thing here others can see without you writing. */
    chatMarkRead(token: string, ref: ChatRef, messageId: string): Promise<void> {
      return markRead(ref, messageId, token)
    },

    /**
     * The last-read markers of `watched` league-mates in every shown league chat they share with you,
     * and in your DM with each. Sleeper's read receipts are the only sign it gives of someone being on.
     */
    async presenceReads(userId: string, token: string, watched: WatchedUser[]): Promise<Read[]> {
      if (!watched.length) return []
      const ids = new Set(watched.map(w => w.userId))
      const state = await sleeper<any>('/state/nfl')
      const leagues = await shownLeagues(userId, state.league_season || state.season)
      const chats: Chat[] = []
      for (const league of leagues) {
        const users = await sleeper<any[]>(`/league/${league.league_id}/users`).catch(() => [])
        if ((users ?? []).some(u => ids.has(String(u.user_id))))
          chats.push({ type: 'league', id: String(league.league_id), label: `the ${league.name ?? 'league'} chat`, leagueId: String(league.league_id) })
      }
      const dms = await findDms(userId, [...ids], token).catch(e => {
        if (e instanceof SleeperAuthError) throw e
        return {} as Record<string, string>
      })
      for (const [, dm] of Object.entries(dms)) chats.push({ type: 'dm', id: dm, label: 'your DMs', leagueId: null })
      return readMarkers(chats, ids, token)
    },

    /**
     * Lineup trouble, waiver results, failing claims and trade deadlines in every league that's in
     * season, plus a Sleeper session about to end. Light enough for a background check: no player
     * table, one projections read, and per league its live rosters, this week's matchups and two
     * weeks of transactions. One league failing doesn't cost the others; a refused token throws.
     */
    async alerts(userId: string, token: string, expiresAt: number | null): Promise<Alert[]> {
      const out = tokenAlerts(expiresAt)
      const state = await sleeper<any>('/state/nfl')
      const season = String(state.league_season || state.season)
      const week = Math.max(1, Math.min(18, Number(state.display_week || state.week) || 1))
      const nflWeek = state.season_type === 'regular' || state.season_type === 'post' ? Number(state.week) || null : null
      const legs = week > 1 ? [week - 1, week] : [week]
      const leagues = (await shownLeagues(userId, season)).filter(l => l.status === 'in_season' || l.status === 'post_season')
      if (!leagues.length) return out
      const [{ players }, games] = await Promise.all([projectionsFor(season, week), nflSchedule(season).catch(() => null)])
      for (const league of leagues) {
        try {
          const [rosters, matchups, txs] = await Promise.all([
            liveRosters(league.league_id, token),
            sleeper<any[]>(`/league/${league.league_id}/matchups/${week}`),
            fetchLegTransactions(league.league_id, legs, token),
          ])
          const mine = rosters.find(r => r.owner_id === userId || (r.co_owners ?? []).includes(userId))
          if (!mine) continue
          const left = faabLeft(league, mine)
          if (games) out.push(...lineupAlerts({ league, rosterId: mine.roster_id, matchups: matchups ?? [], week, players, games }))
          out.push(
            ...waiverResultAlerts({ league, rosterId: mine.roster_id, transactions: txs, players, faabLeft: left }),
            ...claimAlerts({ league, rosterId: mine.roster_id, rosters, pending: pendingClaimsIn(txs, mine.roster_id), players, faabLeft: left }),
            ...deadlineAlerts(league, nflWeek),
          )
        } catch (e) {
          if (e instanceof SleeperAuthError) throw e
        }
      }
      return out
    },

    /** The bundled config list, resolved to Sleeper ids so it can be imported as editable entries. */
    async bundledInjuries(): Promise<ManualInjury[]> {
      const [meta, state] = await Promise.all([playersMeta(), sleeper<any>('/state/nfl')])
      const season = String(state.league_season || state.season)
      const byName = new Map<string, string>()
      for (const [id, p] of Object.entries(meta))
        if (SKILL.has(p.position) && (p.team || !byName.has(normName(nameOf(p))))) byName.set(normName(nameOf(p)), id)
      const now = new Date().toISOString()
      const entry = (name: string, returnWeek: number | null): ManualInjury | null => {
        const id = byName.get(normName(name))
        const p = id ? meta[id] : null
        return id && p ? { id, name: nameOf(p), pos: p.position, team: p.team ?? 'FA', returnWeek, season, note: 'imported from the bundled list', addedAt: now } : null
      }
      return [
        ...Object.entries(BUNDLED_INJURIES.returnWeek).map(([n, w]) => entry(n, w)),
        ...BUNDLED_INJURIES.seasonEnders.map(n => entry(n, null)),
      ].filter((x): x is ManualInjury => !!x)
    },
  }
}

export type MonteService = ReturnType<typeof createMonteService>
