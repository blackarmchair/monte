// Guest mode: look at a friend's leagues as if Monte were theirs, without making them yours. The
// guest stands in for `userId` everywhere Monte reads, but nothing is sent to Sleeper (the saved
// session is yours, not theirs), nothing they look at is saved as your own, and the background
// alerts keep watching your account. Only the short list of recent guests is kept.
import type { Settings } from './types'

export type Guest = {
  userId: string
  name: string
  /** the league they were picked from, opened first */
  leagueId?: string
}

/** What a friend's name box holds: a Sleeper league (its id, or a link to it) or a username. */
export type GuestInput = { kind: 'league'; id: string } | { kind: 'user'; name: string }

export function parseGuestInput(raw: string): GuestInput | null {
  const s = raw.trim()
  if (!s) return null
  // sleeper.com/leagues/<id>/… or sleeper.app/leagues/<id>
  const link = s.match(/leagues\/(\d{6,})/)
  if (link) return { kind: 'league', id: link[1] }
  // League ids are long numbers; a username can be all digits too, but not this long.
  if (/^\d{15,}$/.test(s)) return { kind: 'league', id: s }
  return { kind: 'user', name: s.replace(/^@/, '') }
}

/** Settings a guest's look changes: kept in memory for the visit, never saved over yours. */
export const GUEST_LOCAL = ['lastLeagueId', 'hiddenLeagues', 'tradeMode', 'dismissedLineup', 'resolvedTrades', 'playerNotes', 'leagueNotes'] as const
type LocalKey = (typeof GUEST_LOCAL)[number]
export type GuestLocal = Partial<Pick<Settings, LocalKey>>

/** Split a settings change made while a guest is open: what stays in memory, and what is yours to save. */
export function splitGuestPatch(patch: Partial<Settings>): { local: GuestLocal; saved: Partial<Settings> } {
  const local: Record<string, unknown> = {}
  const saved: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(patch)) ((GUEST_LOCAL as readonly string[]).includes(k) ? local : saved)[k] = v
  return { local: local as GuestLocal, saved: saved as Partial<Settings> }
}

/** The settings screens see while a guest is open: theirs to read as, nothing of yours to act with. */
export function guestView<S extends Settings | null>(settings: S, guest: Guest | null, local: GuestLocal): S {
  if (!settings || !guest) return settings
  return {
    ...settings,
    hiddenLeagues: undefined,
    tradeMode: undefined,
    dismissedLineup: undefined,
    resolvedTrades: undefined,
    // your notes are about your leagues, and a friend's team is not somewhere to write them
    playerNotes: undefined,
    leagueNotes: undefined,
    lastLeagueId: guest.leagueId,
    ...local,
    userId: guest.userId,
    username: guest.name,
    displayName: guest.name,
  }
}

export const RECENT_GUESTS = 6

/** Recent guests, newest first, one entry per person, the last league they were opened in kept. */
export function rememberGuest(list: Guest[] | undefined, g: Guest): Guest[] {
  return [g, ...(list ?? []).filter(x => x.userId !== g.userId)].slice(0, RECENT_GUESTS)
}

export const GUEST_BLOCKED = "You're looking at a friend's team. Monte doesn't act in Sleeper for them: exit guest mode first."

/** In place of "connect Sleeper" notes, which would be wrong for a guest: these need their own session. */
export const GUEST_NOTES = {
  offers: 'Open offers are private to each manager, so a guest’s don’t show.',
  claims: 'Pending claims are private to each manager, so a guest’s don’t show.',
}
/** A read made without the session, with its note said for a guest when one is open. */
export const guestNote = <T extends { pendingNote: string | null }>(r: T, guest: boolean, note: string): T => (guest ? { ...r, pendingNote: note } : r)
