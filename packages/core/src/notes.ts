// Your own notes, seen by nobody else: one on a player in a league ("1 TEP, stash") and one on the
// league itself ("look to trade for a TE"). They live in settings, on this device only: nothing is
// sent to Sleeper and nothing syncs between the desktop and the phone.
import type { Settings } from './types'

export type Note = { text: string; at: number }
/** A player's note keeps who he was when it was written, so the list of every note needs no lookup. */
export type PlayerNote = Note & { name: string; pos?: string; team?: string }

export const NOTE_MAX = 500

type S = Pick<Settings, 'playerNotes' | 'leagueNotes'>
const clean = (text: string) => text.trim().slice(0, NOTE_MAX)

export const playerNote = (s: S | null | undefined, leagueId: string | null | undefined, playerId: string): PlayerNote | null =>
  (leagueId && s?.playerNotes?.[leagueId]?.[playerId]) || null

export const leagueNote = (s: S | null | undefined, leagueId: string | null | undefined): Note | null => (leagueId && s?.leagueNotes?.[leagueId]) || null

/** The players with a note in this league, for a marker on their rows. */
export const notedPlayers = (s: S | null | undefined, leagueId: string | null | undefined): Set<string> =>
  new Set(Object.keys((leagueId && s?.playerNotes?.[leagueId]) || {}))

/** The whole `playerNotes` value with this note set; empty text takes the note away. */
export function setPlayerNote(s: S, leagueId: string, player: { id: string; name: string; pos?: string; team?: string }, text: string, now = Date.now()): NonNullable<Settings['playerNotes']> {
  const all = { ...(s.playerNotes ?? {}) }
  const { [player.id]: _, ...rest } = all[leagueId] ?? {}
  const body = clean(text)
  const next = body ? { ...rest, [player.id]: { text: body, at: now, name: player.name, ...(player.pos ? { pos: player.pos } : {}), ...(player.team ? { team: player.team } : {}) } } : rest
  if (Object.keys(next).length) all[leagueId] = next
  else delete all[leagueId]
  return all
}

/** The whole `leagueNotes` value with this league's note set; empty text takes it away. */
export function setLeagueNote(s: S, leagueId: string, text: string, now = Date.now()): NonNullable<Settings['leagueNotes']> {
  const { [leagueId]: _, ...rest } = s.leagueNotes ?? {}
  const body = clean(text)
  return body ? { ...rest, [leagueId]: { text: body, at: now } } : rest
}

export type LeagueNotes = { leagueId: string; league: Note | null; players: Array<PlayerNote & { id: string }>; /** its newest note */ at: number }

/** Every note, a league at a time: the league with the newest note first, and its players newest first. */
export function allNotes(s: S | null | undefined): LeagueNotes[] {
  const ids = new Set([...Object.keys(s?.playerNotes ?? {}), ...Object.keys(s?.leagueNotes ?? {})])
  return [...ids]
    .map(leagueId => {
      const league = s?.leagueNotes?.[leagueId] ?? null
      const players = Object.entries(s?.playerNotes?.[leagueId] ?? {})
        .map(([id, n]) => ({ id, ...n }))
        .sort((a, b) => b.at - a.at)
      return { leagueId, league, players, at: Math.max(league?.at ?? 0, ...players.map(p => p.at)) }
    })
    .filter(l => l.league || l.players.length)
    .sort((a, b) => b.at - a.at)
}

export const noteCount = (s: S | null | undefined): number => allNotes(s).reduce((n, l) => n + l.players.length + (l.league ? 1 : 0), 0)
