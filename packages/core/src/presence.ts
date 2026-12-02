// "Tell me when they're on Sleeper". Sleeper exposes no online status, so this watches the next
// best thing: read receipts. Each league chat and DM keeps, per member, the last message they've
// read; when a watched league-mate's marker moves forward, they've just opened Sleeper and read
// something. It can't see someone who opens the app without reading a chat with something unread,
// and a check runs every few minutes (the phone's every 15 at best), so it's a nudge, not a feed.
//
// Source: github.com/Filip-Kin/sleeper-graphql (schema.graphql: read_receipts(parent_type,
// parent_id) -> [ReadReceipt { user_id last_read_id }]; get_dm_by_members(members) -> Dm).
import { gql } from './sleeperLineup'

export type WatchedUser = { userId: string; name: string }

/** A chat to watch: a league's chat or the DM with a watched user. */
export type Chat = { type: 'league' | 'dm'; id: string; label: string; leagueId: string | null }

/** Per watched user: the last-read marker seen in each chat (by chat key), and when we last told you. */
export type PresenceState = Record<string, { reads: Record<string, string>; notifiedAt?: number }>

export type Read = { userId: string; chat: Chat; lastRead: string }

/** Told about the same person at most this often: one visit reads several chats over a few checks. */
export const PRESENCE_COOLDOWN_MS = 2 * 60 * 60 * 1000
/** Chats Sleeper is asked about in one request. */
const BATCH = 20

export const chatKey = (c: Pick<Chat, 'type' | 'id'>) => `${c.type}:${c.id}`

/** Snowflakes are decimal strings that outgrow a double: compare by length, then digits. */
export function snowflakeAfter(a: string, b: string): boolean {
  return a.length !== b.length ? a.length > b.length : a > b
}

/**
 * Who has just read something. The first sighting of a marker only sets a baseline; one that moved
 * forward counts, unless that person was announced within the cooldown. Markers for people no longer
 * watched are dropped.
 */
export function diffPresence(
  watched: WatchedUser[],
  reads: Read[],
  state: PresenceState,
  now = Date.now(),
): { online: Array<{ user: WatchedUser; chats: Chat[] }>; state: PresenceState } {
  const next: PresenceState = {}
  const online: Array<{ user: WatchedUser; chats: Chat[] }> = []
  for (const user of watched) {
    const was = state[user.userId] ?? { reads: {} }
    const reads2 = { ...was.reads }
    const moved: Chat[] = []
    for (const r of reads) {
      if (r.userId !== user.userId || !r.lastRead) continue
      const key = chatKey(r.chat)
      const prev = reads2[key]
      if (prev && snowflakeAfter(r.lastRead, prev)) moved.push(r.chat)
      if (!prev || snowflakeAfter(r.lastRead, prev)) reads2[key] = r.lastRead
    }
    const quiet = was.notifiedAt != null && now - was.notifiedAt < PRESENCE_COOLDOWN_MS
    const tell = moved.length > 0 && !quiet
    next[user.userId] = { reads: reads2, ...(tell ? { notifiedAt: now } : was.notifiedAt != null ? { notifiedAt: was.notifiedAt } : {}) }
    if (tell) online.push({ user, chats: moved })
  }
  return { online, state: next }
}

export function presenceMessage(o: { user: WatchedUser; chats: Chat[] }, hideNames: boolean): { title: string; body: string; leagueId: string } {
  const leagueId = o.chats.find(c => c.leagueId)?.leagueId ?? ''
  if (hideNames) return { title: 'A league-mate is on Sleeper', body: 'Someone you follow just read a chat.', leagueId }
  const where = [...new Set(o.chats.map(c => c.label))]
  const list = where.length > 2 ? `${where.slice(0, 2).join(', ')} and more` : where.join(' and ')
  return { title: `${o.user.name} is on Sleeper`, body: `Just read ${list}. A good moment for an offer or a message.`, leagueId }
}

/** The DM ids you share with each of `userIds` (absent: no DM yet). */
export async function findDms(me: string, userIds: string[], token: string, fetchFn: typeof fetch = fetch): Promise<Record<string, string>> {
  if (!userIds.length) return {}
  const fields = userIds.map((u, i) => `d${i}: get_dm_by_members(members: ["${num(me)}", "${num(u)}"]) { dm_id }`).join('\n')
  const data = await gql<Record<string, { dm_id?: string } | null>>(`query dms {\n${fields}\n}`, {}, token, fetchFn)
  const out: Record<string, string> = {}
  userIds.forEach((u, i) => {
    const id = data[`d${i}`]?.dm_id
    if (id) out[u] = String(id)
  })
  return out
}

/** Everyone's last-read marker in each chat, `only` those users. A chat Sleeper won't answer for is skipped. */
export async function readMarkers(chats: Chat[], only: Set<string>, token: string, fetchFn: typeof fetch = fetch): Promise<Read[]> {
  const out: Read[] = []
  for (let at = 0; at < chats.length; at += BATCH) {
    const part = chats.slice(at, at + BATCH)
    const fields = part.map((c, i) => `r${i}: read_receipts(parent_type: "${c.type}", parent_id: "${num(c.id)}") { user_id last_read_id }`).join('\n')
    const data = await gql<Record<string, Array<{ user_id?: string; last_read_id?: string }> | null>>(`query reads {\n${fields}\n}`, {}, token, fetchFn)
    part.forEach((chat, i) => {
      for (const r of data[`r${i}`] ?? []) {
        const userId = r.user_id == null ? '' : String(r.user_id)
        if (only.has(userId) && r.last_read_id != null) out.push({ userId, chat, lastRead: String(r.last_read_id) })
      }
    })
  }
  return out
}

/** Ids go into the query text, so only digits get through. */
function num(id: string): string {
  if (!/^\d+$/.test(id)) throw new Error(`Not a Sleeper id: ${id}`)
  return id
}
