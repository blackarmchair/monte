// Big plays by players you start, for notifications as they happen: touchdowns, long gains, long
// field goals and turnovers, read off Sleeper's play feed (see nflLive.ts; public, no session).
// The hosts decide when to look and how to show it; this decides what counts and what to say.
import type { WeekPlayer } from './alerts'
import { leagueScore } from './leagueWeek'

type Stats = Record<string, number>

/** Whose plays to announce: your starters (default), everyone you roster, starters' touchdowns only, or none. */
export type BigPlayMode = 'starters' | 'roster' | 'tds' | 'off'

/** One league's players worth watching, with what the league pays for a stat. */
export type WatchedLeague = { leagueId: string; leagueName: string; scoring: Stats; ids: string[] }

export type BigPlay = {
  /** play and player: a play by two of yours (a pass and its catch) is two alerts */
  key: string
  /** the league a tap should open: the first where he counts */
  leagueId: string
  title: string
  body: string
}

/** A run, a catch or a return this long is worth a word. */
export const LONG_GAIN = 20
/** A completion has to go further for its passer: a 20-yard pass is a few times a game. */
export const LONG_PASS = 40
export const LONG_FIELD_GOAL = 50
/** Older plays aren't news, which also keeps a watch that starts mid-game from replaying the last drive. */
export const FRESH_MS = 10 * 60 * 1000
/** How many announced plays to remember: a game serves its last 20, a slate has a dozen games. */
const SEEN_LIMIT = 400

const v = (st: Stats, k: string) => (typeof st[k] === 'number' ? st[k] : 0)
const yards = (n: number) => `${Math.round(n)}-yard`

/** What a stat line amounts to, biggest first; null when it's nothing to write home about. */
function headline(st: Stats, tdsOnly: boolean): { kind: 'td' | 'gain' | 'turnover'; text: string } | null {
  // pass_td, rec_td, rush_td, def_td, kr_td…; not the distance buckets (rec_td_40p).
  if (Object.keys(st).some(k => /(^|_)td$/.test(k) && st[k] > 0)) {
    const how = v(st, 'pass_td') ? `${yards(v(st, 'pass_yd'))} touchdown pass` : v(st, 'rec_td') ? `${yards(v(st, 'rec_yd'))} touchdown catch` : v(st, 'rush_td') ? `${yards(v(st, 'rush_yd'))} touchdown run` : 'Touchdown'
    return { kind: 'td', text: how }
  }
  if (tdsOnly) return null
  if (v(st, 'pass_int')) return { kind: 'turnover', text: 'Interception thrown' }
  if (v(st, 'fum_lost')) return { kind: 'turnover', text: 'Fumble lost' }
  if (v(st, 'rec_yd') >= LONG_GAIN) return { kind: 'gain', text: `${yards(v(st, 'rec_yd'))} catch` }
  if (v(st, 'rush_yd') >= LONG_GAIN) return { kind: 'gain', text: `${yards(v(st, 'rush_yd'))} run` }
  if (v(st, 'pass_yd') >= LONG_PASS) return { kind: 'gain', text: `${yards(v(st, 'pass_yd'))} pass` }
  if (v(st, 'kr_yd') >= LONG_GAIN || v(st, 'pr_yd') >= LONG_GAIN) return { kind: 'gain', text: `${yards(Math.max(v(st, 'kr_yd'), v(st, 'pr_yd')))} return` }
  if (v(st, 'fgm') && v(st, 'fgm_yds') >= LONG_FIELD_GOAL) return { kind: 'gain', text: `${yards(v(st, 'fgm_yds'))} field goal` }
  return null
}

/** A play's stat line in a league's scoring; a tight end's catch gets the TE bonus the feed leaves off (see nflLive.ts). */
function points(st: Stats, pos: string | null | undefined, scoring: Stats): number {
  const bonus = pos === 'TE' && st.bonus_rec_te == null ? v(st, 'rec') * (scoring.bonus_rec_te ?? 0) : 0
  return Math.round((leagueScore(st, scoring) + bonus) * 10) / 10
}

const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`

/**
 * The big plays among one game's raw `plays` rows by anyone in `leagues`, newest last. With
 * `hideNames` the league isn't named (the player is: he's the news).
 */
export function bigPlaysIn(
  rawPlays: unknown,
  o: { leagues: WatchedLeague[]; players: Record<string, (WeekPlayer & { pos?: string | null }) | undefined>; mode: BigPlayMode; now: number; hideNames?: boolean },
): BigPlay[] {
  if (o.mode === 'off') return []
  const out: Array<BigPlay & { seq: number }> = []
  for (const p of Array.isArray(rawPlays) ? rawPlays : []) {
    const m = p?.metadata
    if (!p?.play_id || !m) continue
    const at = Date.parse(String(m.play_time ?? ''))
    // No time on the row: it can't be shown to be fresh, and a stale touchdown is worse than a missed one.
    if (!Number.isFinite(at) || o.now - at > FRESH_MS) continue
    for (const ps of Array.isArray(p.play_stats) ? p.play_stats : []) {
      const id = String(ps?.player_id ?? '')
      const st: Stats = ps?.stats ?? {}
      const mine = o.leagues.filter(l => l.ids.includes(id))
      if (!id || !mine.length) continue
      const h = headline(st, o.mode === 'tds')
      if (!h) continue
      const who = o.players[id]
      const name = who?.name && who.name !== id ? who.name : /^[A-Z]{2,3}$/.test(id) ? `${id} defense` : 'Your player'
      const pts = mine.map(l => ({ l, n: points(st, who?.pos, l.scoring) }))
      const same = pts.every(x => x.n === pts[0].n)
      const worth = o.hideNames || same ? `${signed(pts[0].n)} pts${!o.hideNames && pts.length === 1 ? ` in ${pts[0].l.leagueName}` : ''}` : pts.map(x => `${signed(x.n)} in ${x.l.leagueName}`).join(' · ')
      const clock = m.quarter_name != null && m.time_remaining_minutes != null ? `Q${m.quarter_name} ${m.time_remaining_minutes}:${String(m.time_remaining_seconds ?? 0).padStart(2, '0')}` : ''
      const call = String(m.fantasy_description || m.description || '').trim()
      out.push({
        key: `${p.play_id}:${id}`,
        leagueId: mine[0].leagueId,
        title: `${name}: ${h.text}`,
        body: [call, [worth, clock].filter(Boolean).join(' · ')].filter(Boolean).join('\n'),
        seq: Number(p.sequence ?? m.sequence) || at,
      })
    }
  }
  return out.sort((a, b) => a.seq - b.seq).map(({ seq: _seq, ...b }) => b)
}

/** Which plays are new, and the list to remember next time. */
export function diffBigPlays(found: BigPlay[], seen: string[]): { fresh: BigPlay[]; seen: string[] } {
  const known = new Set(seen)
  const fresh = found.filter(b => !known.has(b.key) && (known.add(b.key), true))
  return { fresh, seen: fresh.length ? [...seen, ...fresh.map(b => b.key)].slice(-SEEN_LIMIT) : seen }
}
