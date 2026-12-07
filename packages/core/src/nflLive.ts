// The NFL week and one game as it's played, from the feeds behind Sleeper's own Scores tab: the
// week's games (score, quarter, clock, who has the ball), a game's latest plays (Sleeper serves the
// last 20, each with where it started and ended and the stat line it gave every player), and what
// each player in the game has scored in this league's scoring. Both queries are public (no session).
// Source: github.com/Filip-Kin/sleeper-graphql (schema.graphql: scores, plays).
import { leagueScore } from './leagueWeek'

type Stats = Record<string, number>

export type NflScore = {
  id: string
  week: number
  state: 'pre' | 'live' | 'done'
  /** epoch ms */
  kickoff: number
  home: string
  away: string
  homeScore: number
  awayScore: number
  /** "9-3" */
  homeRecord: string
  awayRecord: string
  /** "Q2", "Half", "OT", "Final"; '' before kickoff */
  period: string
  /** "4:12"; '' when the clock isn't running a quarter */
  clock: string
  /** team with the ball; '' between drives and outside a live game */
  possession: string
  /** "3rd & 4 at KC 32", as far as the feed says; '' otherwise */
  situation: string
  redZone: boolean
  /** TV channel */
  channel: string
  /** "KC -1.5"; '' with no line */
  line: string
  /** points by quarter, overtime last when there was one */
  quarters: { home: number[]; away: number[] }
  /** timeouts left this half, 0 to 3; null outside a live game or when the feed doesn't say */
  timeouts: { home: number; away: number } | null
  /** "Gillette Stadium, Foxborough"; '' when the feed has none */
  venue: string
  /** "Light rain, 41°" for a game not yet played outdoors; '' otherwise */
  weather: string
}

export type PlayPlayer = { id: string; name: string; points: number }

export type NflPlay = {
  id: string
  seq: number
  /** "Q4", "OT" */
  period: string
  clock: string
  /** team with the ball; '' for a timeout, a quarter's end and the like */
  team: string
  /** Sleeper's play type: rush, pass_complete, field_goal, … ; '' when the row isn't a play */
  type: string
  /** the full call */
  text: string
  /** "Patrick Mahomes 7 Yd pass complete to Rashee Rice"; '' when Sleeper wrote none */
  short: string
  scoring: boolean
  down: number | null
  distance: number | null
  /** where the ball was snapped and where it ended up, in yards from the away team's goal line
   *  (0 to 100, the away team attacking towards 100); null when the row has no spot */
  from: number | null
  to: number | null
  gained: number | null
  /** how far a pass travelled past the line of scrimmage before it was caught or fell (negative
   *  behind it); null when it wasn't a pass or the feed doesn't say */
  air: number | null
  /** who ended up with the ball: the receiver, the runner, the returner, the kicker; else the passer */
  actor: { id: string; name: string } | null
  /** who threw it, when someone else is the actor */
  passer: { id: string; name: string } | null
  /** the score after the play; null when the row doesn't carry it */
  homeScore: number | null
  awayScore: number | null
  /** who scored fantasy points on it in this league, most first */
  players: PlayPlayer[]
}

export type GamePlayer = {
  id: string
  name: string
  pos: string
  team: string
  /** in this league's scoring */
  points: number
  /** "7/8 rec, 138 yd, 1 TD" */
  line: string
}

export type NflWeekView = { season: string; week: number; currentWeek: number; games: NflScore[] }
export type NflGameView = { game: NflScore; plays: NflPlay[]; players: GamePlayer[]; asOf: string }

type Meta = Record<string, { first_name?: string; last_name?: string; full_name?: string; position?: string; team?: string | null } | undefined>

const SCORE_FIELDS = 'game_id week status start_time metadata'
const q = (s: string) => JSON.stringify(s)
export const scoresQuery = (season: string, week: number) => ({
  operationName: 'scores',
  variables: {},
  query: `query scores { scores(sport: "nfl", season_type: "regular", season: ${q(season)}, week: ${Math.floor(week)}) { ${SCORE_FIELDS} } }`,
})
export const gameQuery = (season: string, gameId: string) => ({
  operationName: 'game',
  variables: {},
  query: `query game { scores(sport: "nfl", season_type: "regular", season: ${q(season)}, game_id: ${q(gameId)}) { ${SCORE_FIELDS} } plays(sport: "nfl", season_type: "regular", season: ${q(season)}, game_id: ${q(gameId)}) { play_id sequence metadata play_stats { player_id stats } } }`,
})

const n = (v: unknown): number | null => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
const s = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v))
const period = (v: unknown) => {
  const x = s(v)
  return /^\d$/.test(x) ? `Q${x}` : /^f/i.test(x) ? 'Final' : x
}
const clockOf = (min: unknown, sec: unknown) => (n(min) == null || n(sec) == null ? '' : `${n(min)}:${String(n(sec)).padStart(2, '0')}`)
/** "9-3-0" reads "9-3"; a tie stays. */
const record = (v: unknown) => s(v).replace(/-0$/, '')

/** One row of `scores`; null for a cancelled game or a row without teams. */
export function slimScore(raw: any): NflScore | null {
  const m = raw?.metadata ?? {}
  const home = s(m.home_team)
  const away = s(m.away_team)
  if (!raw?.game_id || !home || !away || m.canceled) return null
  const state = raw.status === 'complete' || m.is_over ? 'done' : raw.status === 'in_game' || m.is_in_progress ? 'live' : 'pre'
  const quarters = (side: 'home' | 'away') => {
    const out: number[] = []
    for (let i = 1; i <= 4; i++) if (m[`has${i}${['st', 'nd', 'rd', 'th'][i - 1]}_quarter_started`] || state === 'done') out.push(n(m[`${side}_score_quarter${i}`]) ?? 0)
    if (m.is_overtime) out.push(n(m[`${side}_score_overtime`]) ?? 0)
    return out
  }
  const spread = m.spread && typeof m.spread === 'object' ? m.spread : null
  const fav = spread ? [home, away].find(t => (n(spread[t]) ?? 0) < 0) : undefined
  const live = state === 'live'
  const used = (v: unknown) => (n(v) == null ? null : Math.max(0, Math.min(3, 3 - n(v)!)))
  const stadium = m.stadium_details && typeof m.stadium_details === 'object' ? m.stadium_details : null
  const temp = n(m.forecast_temp_high)
  const clock = s(m.time_remaining).replace(/^0(\d:)/, '$1')
  return {
    id: String(raw.game_id),
    week: n(raw.week) ?? n(m.week) ?? 0,
    state,
    kickoff: n(raw.start_time) ?? (Date.parse(s(m.date_time)) || 0),
    home,
    away,
    homeScore: n(m.home_score) ?? 0,
    awayScore: n(m.away_score) ?? 0,
    homeRecord: record(m.home_record),
    awayRecord: record(m.away_record),
    period: state === 'pre' ? '' : state === 'done' ? (m.is_overtime ? 'Final/OT' : 'Final') : period(m.quarter),
    clock: live && /^\d/.test(s(m.quarter)) ? clock : '',
    possession: live ? s(m.possession) : '',
    situation: live ? [s(m.down_and_distance), s(m.yard_line)].filter(Boolean).join(' at ') : '',
    redZone: live && !!m.red_zone && m.red_zone !== 'false',
    channel: s(m.channel),
    line: fav ? `${fav} ${spread[fav]}` : '',
    quarters: { home: quarters('home'), away: quarters('away') },
    timeouts: live && used(m.home_used_timeouts) != null && used(m.away_used_timeouts) != null ? { home: used(m.home_used_timeouts)!, away: used(m.away_used_timeouts)! } : null,
    venue: stadium ? [s(stadium.name), s(stadium.city)].filter(Boolean).join(', ') : '',
    weather: state === 'pre' && stadium && s(stadium.type) !== 'dome' ? [s(m.forecast_description), temp != null ? `${Math.round(temp)}°` : ''].filter(Boolean).join(', ') : '',
  }
}

/** The week's games in kickoff order (live ones keep their slot: the list shouldn't jump about). */
export const slimScores = (raw: unknown): NflScore[] =>
  (Array.isArray(raw) ? raw : [])
    .map(slimScore)
    .filter((g): g is NflScore => !!g)
    .sort((a, b) => a.kickoff - b.kickoff || a.id.localeCompare(b.id))

/** Yards from the away team's goal line: "KC 20" is 20 when KC is away, 80 when KC is home. */
export function spot(yardLine: unknown, territory: unknown, home: string, away: string): number | null {
  const y = n(yardLine)
  if (y == null || y < 0 || y > 50) return null
  if (y === 50) return 50
  const t = s(territory)
  return t === away ? y : t === home ? 100 - y : null
}

const nameOf = (id: string, meta: Meta) => {
  const p = meta[id]
  return p ? p.full_name || `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || id : id
}

/** A play's stat line in the league's scoring. Sleeper's weekly lines carry the TE reception bonus as
 *  its own stat; a play's don't, so a tight end's catch gets it here. */
function playPoints(stats: Stats, pos: string | undefined, scoring: Stats): number {
  const base = leagueScore(stats, scoring)
  const bonus = pos === 'TE' && stats.bonus_rec_te == null ? (stats.rec ?? 0) * (scoring.bonus_rec_te ?? 0) : 0
  return Math.round((base + bonus) * 100) / 100
}

/** The feed's plays, newest first, each with its field spots and the fantasy points it was worth. */
export function slimPlays(raw: unknown, o: { home: string; away: string; scoring: Stats; meta: Meta }): NflPlay[] {
  return (Array.isArray(raw) ? raw : [])
    .filter(p => p?.play_id && p.metadata)
    .map((p): NflPlay => {
      const m = p.metadata
      const team = s(m.possession) || s(m.team)
      const lines: Array<{ id: string; stats: Stats }> = (Array.isArray(p.play_stats) ? p.play_stats : []).map((ps: any) => ({ id: String(ps?.player_id ?? ''), stats: ps?.stats ?? {} })).filter((x: { id: string }) => x.id)
      const having = (...keys: string[]) => lines.find(x => keys.some(k => (x.stats[k] ?? 0) !== 0))
      const who = (x: { id: string } | undefined) => (x ? { id: x.id, name: nameOf(x.id, o.meta) } : null)
      const thrower = having('pass_att', 'pass_sack')
      const actor = having('rec') ?? having('rush_att') ?? having('kr', 'pr') ?? having('fga', 'xpa') ?? thrower ?? having('kicks', 'punts')
      const players: PlayPlayer[] = (Array.isArray(p.play_stats) ? p.play_stats : [])
        .map((ps: any) => {
          const id = String(ps?.player_id ?? '')
          return { id, name: nameOf(id, o.meta), points: playPoints(ps?.stats ?? {}, o.meta[id]?.position, o.scoring) }
        })
        .filter((x: PlayPlayer) => x.id && x.points !== 0)
        .sort((a: PlayPlayer, b: PlayPlayer) => b.points - a.points)
      return {
        id: String(p.play_id),
        seq: n(p.sequence) ?? n(m.sequence) ?? 0,
        period: period(m.quarter_name),
        clock: clockOf(m.time_remaining_minutes, m.time_remaining_seconds),
        team,
        type: s(m.play_type),
        text: s(m.description),
        short: s(m.fantasy_description),
        scoring: !!m.is_scoring_play,
        down: n(m.down),
        distance: n(m.distance),
        from: spot(m.yard_line, m.yard_line_territory, o.home, o.away),
        to: spot(m.yard_line_end, m.yard_line_territory_end, o.home, o.away),
        gained: n(m.yards_gained),
        air: thrower ? n(thrower.stats.pass_att_yds) : null,
        actor: who(actor),
        passer: thrower && thrower !== actor ? who(thrower) : null,
        homeScore: n(m.home_points),
        awayScore: n(m.away_points),
        players,
      }
    })
    .sort((a, b) => b.seq - a.seq)
}

/** Just a game's plays, for the big-play watch: it polls, so it asks for nothing else. */
export const playsQuery = (season: string, gameId: string) => ({
  operationName: 'plays',
  variables: {},
  query: `query plays { plays(sport: "nfl", season_type: "regular", season: ${q(season)}, game_id: ${q(gameId)}) { play_id sequence metadata play_stats { player_id stats } } }`,
})

const DOWNS = ['1st', '2nd', '3rd', '4th']
/** "3rd & 4"; '' for a kickoff, a try and anything else without a down. */
export const downText = (p: Pick<NflPlay, 'down' | 'distance'>) => (p.down && DOWNS[p.down - 1] && p.distance != null ? `${DOWNS[p.down - 1]} & ${p.distance}` : '')

/** "KC 32", "50": a spot (yards from the away goal line) as a broadcast would say it. */
export const spotText = (x: number | null, home: string, away: string) => (x == null ? '' : x === 50 ? '50' : x < 50 ? `${away} ${x}` : `${home} ${100 - x}`)

/** What he did, in the few numbers that matter at his position: "22/31, 245 yd, 2 TD, 1 INT · 4 car, 18 yd". */
export function statLine(st: Stats | undefined): string {
  if (!st) return ''
  const v = (k: string) => Math.round(st[k] ?? 0)
  const td = (x: number) => (x ? `${x} TD` : '')
  const parts: string[] = []
  const join = (xs: string[]) => parts.push(xs.filter(Boolean).join(', '))
  if (v('pass_att')) join([`${v('pass_cmp')}/${v('pass_att')}`, `${v('pass_yd')} yd`, td(v('pass_td')), v('pass_int') ? `${v('pass_int')} INT` : ''])
  if (v('rush_att')) join([`${v('rush_att')} car`, `${v('rush_yd')} yd`, td(v('rush_td'))])
  if (v('rec_tgt') || v('rec')) join([`${v('rec')}/${Math.max(v('rec_tgt'), v('rec'))} rec`, `${v('rec_yd')} yd`, td(v('rec_td'))])
  if (v('fga') || v('xpa')) join([v('fga') ? `${v('fgm')}/${v('fga')} FG` : '', v('xpa') ? `${v('xpm')}/${v('xpa')} XP` : ''])
  if (st.pts_allow != null) join([`${v('pts_allow')} allowed`, v('sack') ? `${v('sack')} sack${v('sack') === 1 ? '' : 's'}` : '', v('int') ? `${v('int')} INT` : '', v('fum_rec') ? `${v('fum_rec')} FR` : '', td(v('def_td') + v('def_st_td'))])
  if (v('fum_lost')) parts.push(`${v('fum_lost')} fum lost`)
  return parts.join(' · ')
}

/** Everyone in the game with something to show for it, by league points. `rows` is Sleeper's weekly
 *  stats (every game of the week); `gameId` picks this one's. */
export function gamePlayers(rows: unknown, gameId: string, scoring: Stats, meta: Meta): GamePlayer[] {
  return (Array.isArray(rows) ? rows : [])
    .filter(r => r?.player_id && String(r.game_id ?? '') === gameId && r.stats)
    .map((r): GamePlayer => {
      const id = String(r.player_id)
      const p = meta[id]
      const pos = s(r.player?.position) || s(p?.position)
      const name = pos === 'DEF' ? `${s(r.team) || id} defense` : nameOf(id, meta) !== id ? nameOf(id, meta) : `${s(r.player?.first_name)} ${s(r.player?.last_name)}`.trim() || id
      return { id, name, pos, team: s(r.team) || s(p?.team), points: leagueScore(r.stats, scoring), line: statLine(r.stats) }
    })
    .filter(x => x.line !== '' || x.points !== 0)
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
}

/** "Sun 1:00 PM" in the reader's time zone. */
export function kickoffText(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.toLocaleDateString([], { weekday: 'short' })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}

/** A team's game as one line under a player: while it's on, the score, the clock and the down
 *  ("NE 23, BUF 20 · Q4 1:52 · 1st & 10 at BUF 30"); then how it went for his team and the
 *  score ("W · WAS 27, TEN 20"); before it,
 *  "Sun 1:00 PM · at SEA". '' on a bye or when the game wasn't read. `games` is the week by team;
 *  `game` is what a tap on the line should open. */
export function gameLine(team: string | null | undefined, games: Record<string, NflScore>): { text: string; live: boolean; game: { id: string; title: string } | null } {
  const g = team ? games[team] : undefined
  if (!g || !team) return { text: '', live: false, game: null }
  const game = { id: g.id, title: `${g.away} @ ${g.home}` }
  if (g.state === 'pre') return { text: `${kickoffText(g.kickoff)} · ${g.home === team ? `vs ${g.away}` : `at ${g.home}`}`, live: false, game }
  const score = `${g.away} ${g.awayScore}, ${g.home} ${g.homeScore}`
  if (g.state === 'live') return { text: [score, [g.period, g.clock].filter(Boolean).join(' '), g.situation].filter(Boolean).join(' · '), live: true, game }
  // The letter says it's over: no "Final" beside it.
  return { text: `${wonOrLost(g, team)} · ${score}`, live: false, game }
}

/** How a finished game went for `team`: W, L, or T. */
const wonOrLost = (g: NflScore, team: string) => {
  const [us, them] = g.home === team ? [g.homeScore, g.awayScore] : [g.awayScore, g.homeScore]
  return us > them ? 'W' : us < them ? 'L' : 'T'
}

/** The same in a few characters, for half a matchup row: while it's on his team's score first, then
 *  the clock ("23-20 Q4 1:52"); after it how it went for his team, "W 23-20" (the letter says it's over); else "Sun 1:00 PM", "Bye". */
export function gameShort(team: string, state: 'pre' | 'live' | 'done' | 'bye' | 'empty', games: Record<string, NflScore>): string {
  const g = games[team]
  if (state === 'bye') return 'Bye'
  if (!g) return state === 'live' ? 'Live' : state === 'done' ? 'Final' : ''
  if (g.state === 'pre') return kickoffText(g.kickoff)
  const [us, them] = g.home === team ? [g.homeScore, g.awayScore] : [g.awayScore, g.homeScore]
  // No separator: half a phone row is about thirteen characters wide.
  return g.state === 'live' ? `${us}-${them} ${[g.period, g.clock].filter(Boolean).join(' ')}` : `${wonOrLost(g, team)} ${us}-${them}`
}

/** A week's games by team, home and away alike. */
export function gamesByTeam(games: NflScore[]): Record<string, NflScore> {
  const out: Record<string, NflScore> = {}
  for (const g of games) out[g.home] = out[g.away] = g
  return out
}
