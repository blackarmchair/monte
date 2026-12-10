// Sleeper's chats, with the user's session: every DM and every league chat in one inbox, a thread's
// messages, and sending a message or a reaction. Reading is quiet: Sleeper only moves your "last
// read" marker when a client sends create_read_receipt, which Monte does only when you send a
// message or ask for it, so reading here shows nobody you've read it. What you've seen in Monte is
// remembered in Monte's own settings instead (Settings.chatSeen).
//
// Verified against a real session (2026-12-03):
//   my_dms(limit) -> Dm { dm_id dm_type ("single" | "group") title last_message_* last_read_id
//     recent_users: [{ user_id display_name avatar }] }, newest first.
//   messages(parent_id, before) -> 50 a page, newest first, for a DM id or a league id alike.
//     `text` is HTML-escaped ("can&#39;t"), with Sleeper's stored markup for mentions and links
//     ("<@name>", "<host.com>"), itself sometimes escaped.
//   attachment types seen: trade_dm (see sleeperTradeDm.ts), photo and gif { url url_original width height }, reply
//     { displayName messageId text }, and from "sys" in a league chat: transactions (a list of
//     { type: waiver | free_agent | trade | commissioner, transaction_id, transactions_by_roster:
//     { <roster>: { adds drops added_picks dropped_picks settings.waiver_bid status user } } },
//     status complete | failed | pending), trade_block_player { owner player roster },
//     league_report, roster_settings_updated, player_nickname_update, matchup_leg_fixed,
//     league_dues_commissioner_update (those four say it all in their text).
//   reactions: { like: 1 }; user_reactions: [{ reactor_id, reaction }]. Names in use: like, happy,
//     heart, fire, sad, eyes, smart, and meme_* stickers.
//   Asking for messages did not move the reader's own read receipt.
// Schema: github.com/Filip-Kin/sleeper-graphql (schema/schema.graphql).
import { snowflakeAfter } from './presence'
import { gql } from './sleeperLineup'
import { SleeperAuthError } from './sleeperTrade'
import type { TradeAssetMove, TradeTx } from './leagueWeek'

export type ChatRef = { type: 'dm' | 'league'; id: string }
export const refKey = (r: ChatRef) => `${r.type}:${r.id}`

export type ChatPerson = { userId: string; name: string; avatar: string | null }

export type ChatThread = ChatRef & {
  key: string
  title: string
  /** a full image URL: the other person's avatar, or the league's */
  avatar: string | null
  /** a DM with more than one other person */
  group: boolean
  /** a DM's other members */
  members: ChatPerson[]
  last: { id: string; text: string; authorId: string; author: string; time: number; mine: boolean } | null
  /** your read marker in Sleeper */
  lastReadId: string | null
  /** ids of messages from other people (never Sleeper's own posts) newer than your Sleeper read marker, newest first; a DM lists at most its last message */
  fresh: string[]
  /** a DM whose last message is yours: has everyone else opened the chat since? null when that isn't known or doesn't apply */
  seen: boolean | null
}

export type ChatInbox = { threads: ChatThread[]; /** why some chats are missing */ note: string | null }

/** Where an offer stands now: still open, gone through, or neither (withdrawn, refused or lapsed). */
export type OfferState = 'open' | 'done' | 'closed'
/** A league's trades as far as offers go: the ids still open (yours) and the ids completed, and when that was read. */
/** `info`: what a DM's card doesn't carry about an open offer: its week, who has agreed, and when it lapses (ms) if it does. */
export type LeagueOffers = { open: string[]; done: string[]; at: number; info?: Record<string, { leg: number; consenters: number[]; expiresAt: number | null }> }

/** A trade as a chat shows it: an offer in a DM, or one the league chat reports pending or done (tx.status). */
export type ChatTrade = {
  kind: 'trade'
  leagueId: string
  tx: TradeTx
  /** roster id -> manager's name, as the card had it */
  names: Record<number, string>
  /** your side of it, when you're in it */
  myRosterId: number | null
  /** a DM's offer card is a record of the offer as sent; this is where the offer stands now, when that could be checked */
  state?: OfferState
}
/** One team's roster move, as the league chat reports it. */
export type ChatMove = {
  kind: 'move'
  id: string
  type: 'waiver' | 'free_agent' | 'commissioner' | 'other'
  rosterId: number
  /** the manager's name */
  team: string
  adds: TradeAssetMove[]
  drops: TradeAssetMove[]
  /** the winning (or losing) waiver bid, in leagues that bid */
  bid: number | null
  /** a waiver claim that didn't go through */
  failed: boolean
}
export type ChatEvent = ChatTrade | ChatMove

export type ChatAttachment =
  | ChatTrade
  | { kind: 'photo'; url: string; width: number | null; height: number | null }
  | { kind: 'reply'; author: string; text: string }
  /** what a league-chat post from Sleeper reports: each trade and each team's move on its own */
  | { kind: 'events'; events: ChatEvent[] }
  /** a player put on the trade block */
  | { kind: 'block'; owner: string; rosterId: number | null; player: TradeAssetMove }
  | { kind: 'other'; label: string }

export type ChatMessage = {
  id: string
  authorId: string
  author: string
  avatar: string | null
  /** Sleeper's own posts: transactions, weekly reports */
  system: boolean
  mine: boolean
  /** ms since epoch */
  time: number
  edited: boolean
  text: string
  reactions: Array<{ name: string; count: number; /** you gave it */ mine: boolean }>
  attachment: ChatAttachment | null
}

export type ChatPage = {
  /** oldest first */
  messages: ChatMessage[]
  /** there may be older messages: ask again with `before` = the first message's id */
  more: boolean
  /** everyone's read marker in this chat, yours included */
  reads: Array<{ userId: string; lastReadId: string }>
}

const PAGE = 50
const avatarUrl = (id: unknown) => (id ? `https://sleepercdn.com/avatars/thumbs/${String(id)}` : null)
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** A message as a person would read it: entities decoded, Sleeper's mention and link brackets gone. */
export function cleanText(raw: unknown): string {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).en ?? Object.values(raw as object)[0] : raw
  return String(src ?? '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m
    })
    .replace(/<@([^<>\s]+)>/g, '@$1')
    .replace(/<((?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+[^<>\s]*)>/g, '$1')
}

const obj = (v: unknown): any => {
  if (typeof v !== 'string') return v ?? null
  try {
    return JSON.parse(v)
  } catch {
    return null
  }
}
const playerName = (p: any) => [p?.first_name, p?.last_name].filter(Boolean).join(' ') || `#${p?.player_id ?? '?'}`
const pickName = (p: any) => `${p?.season ?? ''} round ${p?.round ?? '?'}`.trim()

const asset = (p: any): TradeAssetMove => ({ id: String(p?.player_id ?? ''), name: playerName(p), pos: String(p?.position ?? ''), team: String(p?.team ?? '') })
const assets = (ps: any): TradeAssetMove[] => (Array.isArray(ps) ? ps : []).map(asset).filter(p => p.id)

/**
 * A trade's card as the trade Monte's screens already draw: a DM's trade_dm card, or one entry of a
 * league chat's transactions post (there with `complete` or pending sides, and nobody as its author).
 * Null when the card can't be read.
 */
export function tradeFromCard(data: any, authorId: string, time: number, me = ''): ChatTrade | null {
  const by = obj(data?.transactions_by_roster)
  if (!by || typeof by !== 'object' || !data?.league_id) return null
  const names: Record<number, string> = {}
  let creator: number | null = null
  let myRosterId: number | null = null
  const sides: TradeTx['sides'] = []
  const statuses: string[] = []
  for (const [rid, s] of Object.entries(by as Record<string, any>)) {
    const rosterId = Number(rid)
    if (!Number.isFinite(rosterId)) continue
    if (s?.user?.display_name) names[rosterId] = String(s.user.display_name)
    if (s?.user?.user_id != null && String(s.user.user_id) === authorId) creator = rosterId
    if (me && s?.user?.user_id != null && String(s.user.user_id) === me) myRosterId = rosterId
    statuses.push(String(s?.status ?? ''))
    sides.push({
      rosterId,
      players: assets(s?.adds),
      picks: (s?.added_picks ?? []).map((p: any) => ({ season: String(p?.season ?? ''), round: Number(p?.round), orig: Number(p?.roster_id) })),
    })
  }
  if (!sides.length) return null
  const done = statuses.length > 0 && statuses.every(s => s === 'complete')
  return {
    kind: 'trade',
    leagueId: String(data.league_id),
    names,
    myRosterId,
    tx: { id: String(data.transaction_id ?? ''), status: done ? 'complete' : 'proposed', created: time, week: 0, creator, consenters: [], sides },
  }
}

const MOVE_TYPES = new Set(['waiver', 'free_agent', 'commissioner'])

/** A league chat's transactions post, as its separate events: each trade, and each team's adds and drops. */
export function eventsFrom(data: any, leagueId: string, time: number, me = ''): ChatEvent[] {
  const out: ChatEvent[] = []
  for (const t of Array.isArray(data) ? data : []) {
    const by = obj(t?.transactions_by_roster)
    if (!by || typeof by !== 'object') continue
    if (t?.type === 'trade') {
      const trade = tradeFromCard({ ...t, league_id: leagueId }, '', time, me)
      if (trade) out.push(trade)
      continue
    }
    for (const [rid, s] of Object.entries(by as Record<string, any>)) {
      const adds = assets(s?.adds)
      const drops = assets(s?.drops)
      if (!adds.length && !drops.length) continue
      const bid = Number(s?.settings?.waiver_bid)
      out.push({
        kind: 'move',
        id: `${t?.transaction_id ?? ''}:${rid}`,
        type: MOVE_TYPES.has(t?.type) ? t.type : 'other',
        rosterId: Number(rid),
        team: String(s?.user?.display_name ?? ''),
        adds,
        drops,
        bid: t?.type === 'waiver' && Number.isFinite(bid) && bid > 0 ? bid : null,
        failed: s?.status === 'failed',
      })
    }
  }
  return out
}

/** What a move's card is headed: "Waiver claim · $20", "Claim failed", "Free agent", "Dropped". */
export function moveLabel(m: ChatMove): string {
  if (m.type === 'waiver') return `${m.failed ? 'Claim failed' : 'Waiver claim'}${m.bid != null ? ` · $${m.bid}` : ''}`
  if (m.type === 'commissioner') return 'Commissioner move'
  return m.adds.length ? 'Free agent' : 'Dropped'
}

function attachmentOf(a: any, authorId: string, time: number, me: string, parentId: string): ChatAttachment | null {
  if (!a || typeof a !== 'object') return null
  const type = String(a.type ?? '')
  const d = a.data
  if (type === 'trade_dm') return tradeFromCard(d, authorId, time, me) ?? { kind: 'other', label: 'Trade offer' }
  if (type === 'reply') return { kind: 'reply', author: String(d?.displayName ?? ''), text: cleanText(d?.text) }
  if (type === 'transactions') {
    const events = eventsFrom(d, parentId, time, me)
    return events.length ? { kind: 'events', events } : null
  }
  if (type === 'trade_block_player' && d?.player?.player_id != null)
    return { kind: 'block', owner: String(d.owner?.display_name ?? ''), rosterId: Number.isFinite(Number(d.roster?.roster_id)) ? Number(d.roster.roster_id) : null, player: asset(d.player) }
  const url = typeof d?.url === 'string' && /^https:\/\//.test(d.url) ? d.url : null
  // A picture sent as a file (the web client's way, and Monte's) says what it is in `mimetype`.
  if (url && (type === 'photo' || type === 'gif' || type === 'image' || /^image\//i.test(String(d?.mimetype ?? '')) || /\.(jpe?g|png|gif|webp)(\?|$)/i.test(url))) {
    // `url` is a preview: fine for a photo, but a GIF's is only a few dozen pixels wide (it showed as
    // a blur), so a GIF, or any picture that small, is shown from `url_original`. `width` and `height`
    // describe the preview, so they give the shape, not the size.
    const original = typeof d?.url_original === 'string' && /^https:\/\//.test(d.url_original) ? d.url_original : null
    const small = (Number(d.width) || 0) > 0 && Number(d.width) < 200
    return { kind: 'photo', url: original && (type === 'gif' || small) ? original : url, width: Number(d.width) || null, height: Number(d.height) || null }
  }
  if (type === 'league_report') return { kind: 'other', label: 'Weekly report' }
  return { kind: 'other', label: type ? type.replace(/_/g, ' ') : 'Attachment' }
}

export function parseMessage(m: any, me: string): ChatMessage {
  const authorId = String(m?.author_id ?? '')
  const time = Number(m?.created) || 0
  const mineOf = new Set<string>((Array.isArray(m?.user_reactions) ? m.user_reactions : []).filter((r: any) => String(r?.reactor_id) === me).map((r: any) => String(r?.reaction)))
  return {
    id: String(m?.message_id ?? ''),
    authorId,
    author: String(m?.author_display_name ?? ''),
    avatar: avatarUrl(m?.author_avatar),
    system: !!m?.author_is_bot,
    mine: authorId === me,
    time,
    edited: !!m?.edited,
    text: cleanText(m?.text),
    reactions: Object.entries((m?.reactions ?? {}) as Record<string, unknown>)
      .map(([name, n]) => ({ name, count: Number(n) || 0, mine: mineOf.has(name) }))
      .filter(r => r.count > 0),
    attachment: attachmentOf(m?.attachment, authorId, time, me, String(m?.parent_id ?? '')),
  }
}

/** What an inbox row says for a message with no words of its own. */
const attachmentWord = (a: any): string => {
  const t = String(a?.type ?? '')
  return t === 'trade_dm' ? 'Trade offer' : t === 'photo' || t === 'gif' || /^image\//i.test(String(a?.data?.mimetype ?? '')) ? 'Photo' : t ? 'Attachment' : ''
}

export function parseDm(d: any, me: string): ChatThread | null {
  const id = d?.dm_id == null ? '' : String(d.dm_id)
  if (!id || d.deleted_at) return null
  const lastId = d.last_message_id == null ? null : String(d.last_message_id)
  // Hidden until something new arrives, as in Sleeper.
  if (d.hidden_at && !(lastId && snowflakeAfter(lastId, String(d.hidden_at)))) return null
  const members: ChatPerson[] = (Array.isArray(d.recent_users) ? d.recent_users : [])
    .filter((u: any) => u?.user_id != null && String(u.user_id) !== me)
    .map((u: any) => ({ userId: String(u.user_id), name: String(u.display_name ?? ''), avatar: avatarUrl(u.avatar) }))
  const authorId = String(d.last_author_id ?? '')
  const lastReadId = d.last_read_id == null ? null : String(d.last_read_id)
  const last = lastId
    ? {
        id: lastId,
        // A trade card's own words only say that there is one.
        text: (d.last_message_attachment?.type === 'trade_dm' ? '' : cleanText(d.last_message_text)) || attachmentWord(d.last_message_attachment),
        authorId,
        author: String(d.last_author_display_name ?? ''),
        time: Number(d.last_message_time) || 0,
        mine: authorId === me,
      }
    : null
  const ref: ChatRef = { type: 'dm', id }
  return {
    ...ref,
    key: refKey(ref),
    title: String(d.title ?? '') || members.map(m => m.name).join(', ') || 'Direct message',
    avatar: d.dm_type === 'group' ? null : members[0]?.avatar ?? null,
    group: d.dm_type === 'group' || members.length > 1,
    members,
    last,
    lastReadId,
    fresh: last && !last.mine && !d.last_author_is_bot && (!lastReadId || snowflakeAfter(last.id, lastReadId)) ? [last.id] : [],
    seen: null,
  }
}

export function leagueThread(league: { league_id: string; name?: string; avatar?: string | null }, messages: any[], receipts: any[], me: string): ChatThread {
  const ref: ChatRef = { type: 'league', id: String(league.league_id) }
  const mine = (receipts ?? []).find(r => String(r?.user_id) === me)
  const lastReadId = mine?.last_read_id == null ? null : String(mine.last_read_id)
  const ms = (messages ?? []).filter(m => m?.message_id != null)
  const top = ms[0]
  return {
    ...ref,
    key: refKey(ref),
    title: String(league.name ?? 'League chat'),
    avatar: avatarUrl(league.avatar),
    group: true,
    members: [],
    last: top
      ? {
          id: String(top.message_id),
          text: cleanText(top.text),
          authorId: String(top.author_id ?? ''),
          author: top.author_is_bot ? '' : String(top.author_display_name ?? ''),
          time: Number(top.created) || 0,
          mine: String(top.author_id ?? '') === me,
        }
      : null,
    lastReadId,
    fresh: ms
      .filter(m => !m.author_is_bot && String(m.author_id ?? '') !== me && (!lastReadId || snowflakeAfter(String(m.message_id), lastReadId)))
      .map(m => String(m.message_id)),
    seen: null,
  }
}

/**
 * How many messages in a thread are new to you: newer than Sleeper's read marker and than the last
 * one you saw in Monte. A league chat counts what it can see (its latest page).
 */
export function unreadCount(t: ChatThread, seen: Record<string, string> | undefined): number {
  const at = seen?.[t.key]
  return at ? t.fresh.filter(id => snowflakeAfter(id, at)).length : t.fresh.length
}

/** A chat with something to announce: its newest message from someone else, and how many are new to you. */
export type ChatNews = { thread: ChatThread; count: number }

/**
 * Which chats to notify about. A chat is announced when its newest message from someone else is new
 * to you (past Sleeper's read marker and what you've seen in Monte) and newer than the last one
 * announced for it. The first check ever (`notified` undefined) only notes where every chat stands,
 * so turning this on doesn't announce a backlog. Chats no longer in the inbox are forgotten.
 */
export function diffChat(threads: ChatThread[], notified: Record<string, string> | undefined, seen: Record<string, string> | undefined): { fresh: ChatNews[]; notified: Record<string, string> } {
  const next: Record<string, string> = {}
  const fresh: ChatNews[] = []
  for (const t of threads) {
    const newest = t.fresh[0]
    const was = notified?.[t.key]
    const count = unreadCount(t, seen)
    const tell = !!notified && !!newest && count > 0 && (!was || snowflakeAfter(newest, was))
    if (tell) fresh.push({ thread: t, count })
    const mark = newest && (!was || snowflakeAfter(newest, was)) ? newest : was
    if (mark) next[t.key] = mark
  }
  return { fresh, notified: next }
}

/** The notification for a chat's news; `chatKey` is the chat it opens. */
export function chatNewsMessage(n: ChatNews, hideNames: boolean): { title: string; body: string; leagueId: string; chatKey: string } {
  const t = n.thread
  const base = { leagueId: t.type === 'league' ? t.id : '', chatKey: t.key }
  if (hideNames) return { ...base, title: t.type === 'league' ? 'New in a league chat' : 'New message', body: 'Open Monte to read it.' }
  // The inbox row's last message is only quoted when it is the news (not a system post after it).
  const quote = t.last && t.last.id === t.fresh[0] ? t.last.text : ''
  const many = n.count > 1 ? `${n.count} new messages` : 'New message'
  if (t.type === 'league' || t.group) {
    const body = quote ? `${t.last!.author ? `${t.last!.author}: ` : ''}${quote}` : many
    return { ...base, title: n.count > 1 && quote ? `${t.title} · ${n.count} new` : t.title, body }
  }
  return { ...base, title: n.count > 1 && quote ? `${t.title} · ${n.count} new` : t.title, body: quote || many }
}

/** Newest activity first; chats with nothing in them last. */
export const sortThreads = (ts: ChatThread[]) => [...ts].sort((a, b) => (b.last?.time ?? 0) - (a.last?.time ?? 0))

/** Ids go into the query text, so only digits get through. */
function num(id: string): string {
  if (!/^\d+$/.test(id)) throw new Error(`Not a Sleeper id: ${id}`)
  return id
}

const DMS = `query dms { my_dms(limit: 60) { dm_id dm_type title hidden_at deleted_at last_author_id last_author_display_name last_author_is_bot last_message_id last_message_text last_message_attachment last_message_time last_read_id recent_users } }`

/**
 * Your DMs. Two things my_dms doesn't say are asked for in one more request, and not knowing either
 * is not an error:
 *  - whether the "last message" still exists. Sleeper keeps naming it after it's deleted (it removes
 *    a trade's card when the offer is withdrawn), so a row would describe a message that isn't in
 *    the chat. Those rows are redone from the chat itself: its newest message that is still there.
 *  - where your message is the last one, the others' read markers: has it been seen.
 */
export async function fetchDms(me: string, token: string, fetchFn: typeof fetch = fetch): Promise<ChatThread[]> {
  const data = await gql<{ my_dms: any[] | null }>(DMS, {}, token, fetchFn)
  const threads = (data.my_dms ?? []).map(d => parseDm(d, me)).filter((t): t is ChatThread => !!t)
  const withLast = threads.filter(t => t.last)
  if (!withLast.length) return threads
  const quiet = (e: unknown) => {
    if (e instanceof SleeperAuthError) throw e
    return null
  }
  const reads = (t: ChatThread, i: number) => `r${i}: read_receipts(parent_type: "dm", parent_id: "${num(t.id)}") { user_id last_read_id }`
  const fields = withLast.map((t, i) => {
    const exists = `e${i}: message(message_id: "${num(t.last!.id)}", parent_id: "${num(t.id)}") { message_id }`
    return t.last!.mine ? `${exists}\n${reads(t, i)}` : exists
  })
  const more = await gql<Record<string, any>>(`query dmState {\n${fields.join('\n')}\n}`, {}, token, fetchFn).catch(quiet)
  if (!more) return threads
  // null: asked for and not there. (Left out of the reply altogether: not known, so nothing changes.)
  const gone = withLast.filter((_, i) => more[`e${i}`] === null)
  withLast.forEach((t, i) => {
    if (more[`e${i}`] !== null && t.last!.mine && more[`r${i}`]) t.seen = seenBy(t.last!.id, readsOf(more[`r${i}`]), me)
  })
  if (!gone.length) return threads
  const chats = gone.map((t, i) => `m${i}: messages(parent_id: "${num(t.id)}") { message_id author_id author_display_name author_is_bot created text attachment }\n${reads(t, i)}`)
  const live = await gql<Record<string, any>>(`query dmLive {\n${chats.join('\n')}\n}`, {}, token, fetchFn).catch(quiet)
  gone.forEach((t, i) => {
    const top = (live?.[`m${i}`] ?? []).find((m: any) => m?.message_id != null)
    t.fresh = []
    t.seen = null
    if (!live) {
      // what's left of the chat couldn't be read: at least don't present the deleted message as there
      t.last = { ...t.last!, text: `${t.last!.text} (removed)`.trim() }
      return
    }
    if (!top) {
      t.last = null
      return
    }
    const id = String(top.message_id)
    const authorId = String(top.author_id ?? '')
    const mine = authorId === me
    t.last = {
      id,
      text: (top.attachment?.type === 'trade_dm' ? '' : cleanText(top.text)) || attachmentWord(top.attachment),
      authorId,
      author: String(top.author_display_name ?? ''),
      time: Number(top.created) || 0,
      mine,
    }
    if (!mine && !top.author_is_bot && (!t.lastReadId || snowflakeAfter(id, t.lastReadId))) t.fresh = [id]
    if (mine && live[`r${i}`]) t.seen = seenBy(id, readsOf(live[`r${i}`]), me)
  })
  return threads
}

const readsOf = (rs: any[] | null | undefined): ChatPage['reads'] =>
  (rs ?? []).filter(r => r?.user_id != null && r.last_read_id != null).map(r => ({ userId: String(r.user_id), lastReadId: String(r.last_read_id) }))

/**
 * Has everyone else in the chat read up to this message? A marker moves when they open the chat in
 * Sleeper, not when they look at an offer on its trade screen. Someone who has never opened the chat
 * has no marker at all: with only your own to go by, that's a no. With none at all (the markers
 * haven't been read yet), it isn't known: null.
 */
export function seenBy(messageId: string, reads: ChatPage['reads'], me: string): boolean | null {
  const others = reads.filter(r => r.userId !== me)
  if (!others.length) return reads.length ? false : null
  return others.every(r => !snowflakeAfter(messageId, r.lastReadId))
}

/** Each league's chat as an inbox row: its latest page (without attachments, which run large) and your read marker. */
export async function fetchLeagueThreads(
  me: string,
  leagues: Array<{ league_id: string; name?: string; avatar?: string | null }>,
  token: string,
  fetchFn: typeof fetch = fetch,
): Promise<ChatThread[]> {
  if (!leagues.length) return []
  const fields = leagues
    .map((l, i) => {
      const id = num(String(l.league_id))
      return `m${i}: messages(parent_id: "${id}") { message_id author_id author_display_name author_is_bot created text }\nr${i}: read_receipts(parent_type: "league", parent_id: "${id}") { user_id last_read_id }`
    })
    .join('\n')
  const data = await gql<Record<string, any[] | null>>(`query leagueChats {\n${fields}\n}`, {}, token, fetchFn)
  return leagues.map((l, i) => leagueThread(l, data[`m${i}`] ?? [], data[`r${i}`] ?? [], me))
}

const MESSAGE = 'message_id parent_id author_id author_display_name author_avatar author_is_bot created edited reactions user_reactions text attachment'

/** One page of a chat, and everyone's read markers. */
export async function fetchThread(ref: ChatRef, me: string, token: string, before?: string, fetchFn: typeof fetch = fetch): Promise<ChatPage> {
  const id = num(ref.id)
  const type = ref.type === 'league' ? 'league' : 'dm'
  const query = `query thread($p: Snowflake!, $b: Snowflake) {
  messages(parent_id: $p, before: $b) { ${MESSAGE} }
  read_receipts(parent_type: "${type}", parent_id: $p) { user_id last_read_id }
}`
  const data = await gql<{ messages: any[] | null; read_receipts: any[] | null }>(query, { p: id, b: before ? num(before) : null }, token, fetchFn)
  const raw = (data.messages ?? []).filter(m => m?.message_id != null)
  return {
    messages: raw.map(m => parseMessage(m, me)).reverse(),
    more: raw.length >= PAGE,
    reads: readsOf(data.read_receipts),
  }
}

/** Add a newer or older page to what's on screen: no repeats, oldest first. */
export function mergeMessages(have: ChatMessage[], page: ChatMessage[]): ChatMessage[] {
  const by = new Map(have.map(m => [m.id, m]))
  for (const m of page) by.set(m.id, m)
  return [...by.values()].sort((a, b) => (a.id === b.id ? 0 : snowflakeAfter(a.id, b.id) ? 1 : -1))
}

/**
 * The chat's latest page over what's on screen. Anything on screen from the span that page covers
 * and missing from it has been deleted since, so it goes.
 */
export function mergeLatest(have: ChatMessage[], page: ChatMessage[]): ChatMessage[] {
  if (!page.length) return have
  const ids = new Set(page.map(m => m.id))
  const oldest = page[0].id
  return mergeMessages(have.filter(m => ids.has(m.id) || snowflakeAfter(oldest, m.id)), page)
}

/**
 * The newest of your messages that every other reader's marker has reached ("Seen"), or null. In a
 * league chat that would take the whole league, so it's only asked of DMs.
 */
export function seenUpTo(messages: ChatMessage[], reads: ChatPage['reads'], me: string): string | null {
  const others = reads.filter(r => r.userId !== me)
  if (!others.length) return null
  const floor = others.map(r => r.lastReadId).reduce((a, b) => (snowflakeAfter(a, b) ? b : a))
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.mine && !snowflakeAfter(m.id, floor)) return m.id
  }
  return null
}

/**
 * Mark each DM offer card with where its offer stands, from its league's trades. A card posted after
 * those were read is left alone: its offer wouldn't be in them yet, and would read as closed.
 */
export function withOfferStates(messages: ChatMessage[], byLeague: Record<string, LeagueOffers | null | undefined>): ChatMessage[] {
  return messages.map(m => {
    const a = m.attachment
    if (a?.kind !== 'trade' || !a.tx.id) return m
    const league = byLeague[a.leagueId]
    if (!league || m.time >= league.at) return m
    const state: OfferState = league.open.includes(a.tx.id) ? 'open' : league.done.includes(a.tx.id) ? 'done' : 'closed'
    const info = state === 'open' ? league.info?.[a.tx.id] : undefined
    return { ...m, attachment: { ...a, state, ...(info ? { tx: { ...a.tx, week: info.leg, consenters: info.consenters, ...(info.expiresAt != null ? { expiresAt: info.expiresAt } : {}) } } : {}) } }
  })
}

/** The words for an offer's state on its card. */
export const offerStateLabel = (s: OfferState) => (s === 'open' ? 'Open' : s === 'done' ? 'Completed' : 'No longer open')

/**
 * Whether to say one of your DM messages has been seen, and which way. Every trade offer of yours
 * says, since that's the question with an offer; so does your newest message; and the newest one
 * that has been seen says so. Null: say nothing (not yours, or nobody else's marker to go by).
 */
export function seenState(m: ChatMessage, messages: ChatMessage[], reads: ChatPage['reads'], me: string): 'seen' | 'unseen' | null {
  if (!m.mine) return null
  const seen = seenBy(m.id, reads, me)
  if (seen == null) return null
  const newestMine = [...messages].reverse().find(x => x.mine)?.id
  if (m.attachment?.kind === 'trade' || m.id === newestMine) return seen ? 'seen' : 'unseen'
  return m.id === seenUpTo(messages, reads, me) ? 'seen' : null
}

const REACTIONS: Record<string, string> = { like: '👍', heart: '❤️', happy: '😄', fire: '🔥', sad: '😢', eyes: '👀', smart: '🧠' }
/** The reactions Monte offers, by Sleeper's names. */
export const REACTION_CHOICES = ['like', 'heart', 'happy', 'fire', 'sad', 'eyes'] as const
/** A reaction's emoji; Sleeper's own name for the ones Monte doesn't know (its meme stickers). */
export const reactionLabel = (name: string) => REACTIONS[name] ?? (/^[\w-]+$/.test(name) ? `:${name.replace(/^meme_/, '')}:` : name)

/** A reaction given or taken back, as the thread should show it before Sleeper confirms. */
export function withReaction(m: ChatMessage, name: string, on: boolean): ChatMessage {
  const have = m.reactions.find(r => r.name === name)
  if (!!have?.mine === on) return m
  const rest = m.reactions.filter(r => r.name !== name)
  const count = (have?.count ?? 0) + (on ? 1 : -1)
  return { ...m, reactions: count > 0 ? [...rest, { name, count, mine: on }] : rest }
}

const parentType = (ref: ChatRef) => (ref.type === 'league' ? 'league' : 'dm')

const SEND = `mutation send($type: String!, $p: Snowflake!, $text: String, $client_id: String) {
  create_message(parent_type: $type, parent_id: $p, text: $text, client_id: $client_id) { ${MESSAGE} }
}`

/** Post a message as the user. The text goes as typed: Sleeper does its own escaping and finds mentions and links itself. */
export async function sendMessage(ref: ChatRef, text: string, me: string, token: string, fetchFn: typeof fetch = fetch): Promise<ChatMessage> {
  const body = text.trim()
  if (!body) throw new Error('Write a message first.')
  const data = await gql<{ create_message: any }>(
    SEND,
    { type: parentType(ref), p: num(ref.id), text: body, client_id: `monte-${Date.now()}` },
    token,
    fetchFn,
    "Sleeper didn't answer in time. Your message may still have gone out, so check the chat before sending it again.",
  )
  if (!data.create_message?.message_id) throw new Error("Sleeper took the message but didn't confirm it. Check the chat before sending it again.")
  return parseMessage(data.create_message, me)
}

// ---- pictures -------------------------------------------------------------------------------
// A picture goes out the way Sleeper's own web client sends one (read from its bundle, 2026-12-10):
//   1. POST the file as multipart field "file" to /upload on the same host as /graphql, with the
//      session token. The answer describes the stored file: { url, filename, filesize, width,
//      height, mimetype, url_original }.
//   2. create_file registers that upload against the chat and returns a file_id.
//   3. create_message with attachment_type "file" and attachment_id = the file_id posts it.
// A file that was uploaded but never posted is not shown anywhere, so a failure part-way leaves
// nothing in the chat.

export const SLEEPER_UPLOAD = 'https://sleeper.com/upload'
/** Long enough for a phone photo on a slow connection. */
const UPLOAD_MS = 90_000
/** Sleeper's chats take pictures; anything else isn't offered. */
export const CHAT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
/** Past this a photo is more likely to time out than to arrive. */
export const CHAT_IMAGE_MAX_BYTES = 15 * 1024 * 1024

/** What the app knows about the picture before Sleeper answers: used where the upload's answer leaves a field out. */
export type ChatFileInfo = { filename: string; filesize: number; mimetype: string; width?: number | null; height?: number | null }
type StoredFile = ChatFileInfo & { url: string; urlOriginal: string | null }

/** A picture on its way across the desktop app's bridge: its details and its bytes. */
export type ChatPicture = ChatFileInfo & { bytes: Uint8Array }

/** Why this file can't be sent as a picture, or null. */
export function imageProblem(f: ChatFileInfo): string | null {
  if (!CHAT_IMAGE_TYPES.includes(f.mimetype.toLowerCase())) return 'Sleeper’s chat takes JPEG, PNG, GIF and WebP pictures.'
  if (f.filesize > CHAT_IMAGE_MAX_BYTES) return `That picture is ${(f.filesize / 1024 / 1024).toFixed(0)} MB. Pick one under ${CHAT_IMAGE_MAX_BYTES / 1024 / 1024} MB.`
  return null
}

const httpsUrl = (v: unknown) => (typeof v === 'string' && /^https:\/\//.test(v) ? v : null)
const whole = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null)

/** Step 1: store the file with Sleeper. `form` carries it as the field "file" (each platform builds its own). */
export async function uploadChatFile(form: FormData, info: ChatFileInfo, token: string, fetchFn: typeof fetch = fetch): Promise<StoredFile> {
  let res: Response
  try {
    // No content-type here: fetch writes the multipart boundary itself.
    res = await fetchFn(SLEEPER_UPLOAD, { method: 'POST', headers: { authorization: token.trim(), accept: '*/*', 'user-agent': 'Monte (dynasty desk)' }, body: form, signal: AbortSignal.timeout(UPLOAD_MS) })
  } catch (e) {
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new Error('The picture took too long to upload, so nothing was sent. Try again on a better connection.')
    throw e
  }
  if (res.status === 401 || res.status === 403) throw new SleeperAuthError('Sleeper refused the session token. Connect Sleeper again.')
  const text = await res.text()
  if (res.status === 413) throw new Error('Sleeper says that picture is too large. Nothing was sent.')
  if (!res.ok) throw new Error(`Sleeper wouldn’t take the picture (HTTP ${res.status}). Nothing was sent.`)
  let body: any
  try {
    body = JSON.parse(text)
  } catch {
    throw new Error('Sleeper answered the upload with something unexpected. Nothing was sent.')
  }
  // The file's details, at the top of the answer or under `data`.
  const d = body && typeof body === 'object' && !httpsUrl(body.url) && body.data && typeof body.data === 'object' ? body.data : body
  const url = httpsUrl(d?.url)
  if (!url) throw new Error('Sleeper took the picture but gave no address for it. Nothing was sent.')
  return {
    url,
    urlOriginal: httpsUrl(d.url_original) ?? httpsUrl(d.urlOriginal),
    filename: typeof d.filename === 'string' && d.filename ? d.filename : info.filename,
    filesize: whole(d.filesize) ?? info.filesize,
    mimetype: typeof d.mimetype === 'string' && d.mimetype ? d.mimetype : info.mimetype,
    width: whole(d.width) ?? whole(info.width),
    height: whole(d.height) ?? whole(info.height),
  }
}

const CREATE_FILE = `mutation file($url: String!, $p: Snowflake!, $type: String!, $filename: String!, $filesize: Int!, $width: Int, $height: Int, $mimetype: String, $url_original: String) {
  create_file(url: $url, parent_id: $p, parent_type: $type, filename: $filename, filesize: $filesize, width: $width, height: $height, mimetype: $mimetype, url_original: $url_original) { file_id }
}`
const SEND_FILE = `mutation sendFile($type: String!, $p: Snowflake!, $text: String, $client_id: String, $file: Snowflake!) {
  create_message(parent_type: $type, parent_id: $p, text: $text, client_id: $client_id, attachment_type: "file", attachment_id: $file) { ${MESSAGE} }
}`

/** Post a picture as the user, with or without words beside it. */
export async function sendPicture(ref: ChatRef, form: FormData, info: ChatFileInfo, text: string, me: string, token: string, fetchFn: typeof fetch = fetch): Promise<ChatMessage> {
  const bad = imageProblem(info)
  if (bad) throw new Error(bad)
  const file = await uploadChatFile(form, info, token, fetchFn)
  const made = await gql<{ create_file: { file_id?: string | number } | null }>(
    CREATE_FILE,
    { url: file.url, p: num(ref.id), type: parentType(ref), filename: file.filename, filesize: file.filesize, width: file.width ?? null, height: file.height ?? null, mimetype: file.mimetype, url_original: file.urlOriginal },
    token,
    fetchFn,
    "Sleeper didn't answer in time, so the picture wasn't posted.",
  )
  const fileId = made.create_file?.file_id
  if (fileId == null) throw new Error("Sleeper stored the picture but wouldn't attach it to this chat. Nothing was posted.")
  const data = await gql<{ create_message: any }>(
    SEND_FILE,
    { type: parentType(ref), p: num(ref.id), text: text.trim(), client_id: `monte-${Date.now()}`, file: String(fileId) },
    token,
    fetchFn,
    "Sleeper didn't answer in time. Your picture may still have gone out, so check the chat before sending it again.",
  )
  if (!data.create_message?.message_id) throw new Error("Sleeper took the picture but didn't confirm the message. Check the chat before sending it again.")
  return parseMessage(data.create_message, me)
}

const REACT = `mutation react($m: Snowflake!, $p: Snowflake!, $r: String!) { create_reaction(message_id: $m, parent_id: $p, reaction: $r) { reaction } }`
const UNREACT = `mutation unreact($m: Snowflake!, $p: Snowflake!, $r: String!) { delete_reaction(message_id: $m, parent_id: $p, reaction: $r) { reaction } }`

/** Give a message a reaction, or take yours back. */
export async function setReaction(ref: ChatRef, messageId: string, reaction: string, on: boolean, token: string, fetchFn: typeof fetch = fetch): Promise<void> {
  if (!/^[\w-]+$/.test(reaction)) throw new Error(`Not a Sleeper reaction: ${reaction}`)
  await gql<Record<string, unknown>>(on ? REACT : UNREACT, { m: num(messageId), p: num(ref.id), r: reaction }, token, fetchFn, "Sleeper didn't answer in time, so the reaction may not have landed.")
}

// A query in Sleeper's schema, though it writes: it moves your read marker, which others can see.
const MARK_READ = `query read($type: String!, $p: Snowflake!, $m: Snowflake) { create_read_receipt(parent_type: $type, parent_id: $p, message_id: $m) }`

/** Mark a chat read in Sleeper, up to this message. */
export async function markRead(ref: ChatRef, messageId: string, token: string, fetchFn: typeof fetch = fetch): Promise<void> {
  await gql<Record<string, unknown>>(MARK_READ, { type: parentType(ref), p: num(ref.id), m: num(messageId) }, token, fetchFn, "Sleeper didn't answer in time, so the chat may not be marked read.")
}

/** Is there something in this chat Sleeper doesn't have you down as having read: the newest message isn't yours and is past your marker. */
export function unreadInSleeper(messages: ChatMessage[], reads: ChatPage['reads'], me: string): boolean {
  const last = messages[messages.length - 1]
  if (!last || last.mine) return false
  const mine = reads.find(r => r.userId === me)?.lastReadId
  return !mine || snowflakeAfter(last.id, mine)
}

/** "3:42 PM" today, "Tue" this week, "Nov 4" before that. */
export function chatTime(ms: number, now = Date.now()): string {
  if (!ms) return ''
  const d = new Date(ms)
  const n = new Date(now)
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (now - ms < 6 * 86400000) return d.toLocaleDateString([], { weekday: 'short' })
  return d.toLocaleDateString([], d.getFullYear() === n.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}

/**
 * What a message says in words, beside its attachment. A trade card's text only announces the card.
 * One of Sleeper's own posts is said by its cards; its text is kept as a heading when it sums up
 * several ("4 new waiver claims have been processed."), and when there's no card to say it.
 */
export function messageWords(m: ChatMessage): string {
  const a = m.attachment
  if (a?.kind === 'trade') return /has proposed a trade/i.test(m.text) ? '' : m.text
  if (!m.system) return m.text
  if (a?.kind === 'events') return a.events.length > 1 ? m.text : ''
  if (a?.kind === 'block') return ''
  return m.text || (a?.kind === 'other' ? a.label : '')
}

/** The day heading over a run of messages. */
export function chatDay(ms: number, now = Date.now()): string {
  const d = new Date(ms)
  const n = new Date(now)
  if (d.toDateString() === n.toDateString()) return 'Today'
  if (new Date(now - 86400000).toDateString() === d.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], d.getFullYear() === n.getFullYear() ? { weekday: 'long', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}
