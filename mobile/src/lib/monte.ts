// The phone's host for @monte/core: the same service the desktop app runs in its main process,
// here in-process. `monte` mirrors the desktop's window.monte (same names, same Result shapes) so
// screens port across without a second data layer.
import { ENGINE_DEADLINE_MS, ENGINE_TIMEOUT_MESSAGE, withDeadline } from '@monte/core/deadline'
import { runEngineJob, type EngineJob } from '@monte/core/engine'
import { alertMessages, diffAlerts, offerExpiryAlerts, type Message } from '@monte/core/alerts'
import { diffBigPlays } from '@monte/core/bigPlays'
import { diffOffers, type FoundOffer } from '@monte/core/offerWatch'
import { diffPresence, presenceMessage } from '@monte/core/presence'
import { createMonteService, DEFAULT_SETTINGS, toResult } from '@monte/core/service'
import { fetchSheet, sameWorkbook, SHEET_CHECK_MS } from '@monte/core/sheetLink'
import { unzipSync } from 'fflate'
import type { PickOddsOpts, Result, Settings } from '@monte/core/types'
import { readWorkbook, type Book } from '@monte/core/xlsx'
import { fileName } from '@monte/core/paths'
import { checkToken, proposeTrade, readToken, SleeperAuthError, type TradeProposal } from '@monte/core/sleeperTrade'
import { setStarters, type LineupWrite } from '@monte/core/sleeperLineup'
import { setTradeBlock, type BlockWrite } from '@monte/core/sleeperBlock'
import { answerOffer, type OfferAnswer } from '@monte/core/sleeperOffers'
import type { ClaimRef, IrMove, TaxiMove, WaiverClaim } from '@monte/core/sleeperWaivers'
import { GUEST_BLOCKED, GUEST_NOTES, guestNote } from '@monte/core/guest'
import { chatNewsMessage, diffChat, imageProblem, type ChatRef } from '@monte/core/chat'
import { Image, Platform } from 'react-native'
import * as storage from './storage'

/** A picture picked for a chat, with its shape when the phone could read it. */
export type ChatImage = storage.PickedImage & { width: number | null; height: number | null }

/** A phone runs the sim on the UI's JS thread, so it defaults to fewer sims than desktop. */
const PHONE_DEFAULTS: Settings = { ...DEFAULT_SETTINGS, sims: 1000 }

let settings: Settings | null = null
async function loadSettings(): Promise<Settings> {
  if (!settings) {
    let saved: Partial<Settings> = {}
    try {
      saved = JSON.parse((await storage.readSettings()) ?? '{}')
    } catch {
      /* unreadable: start fresh */
    }
    settings = { ...PHONE_DEFAULTS, ...saved }
  }
  return settings
}

// Saves reach the disk one at a time and in order, so an older save can't land over a newer one.
let settingsWrites: Promise<unknown> = Promise.resolve()
async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings()), ...patch }
  settings = next
  const write = settingsWrites.then(() => storage.writeSettings(JSON.stringify(next)))
  settingsWrites = write.catch(() => undefined)
  await write
  return next
}

// One parsed workbook, re-read only when a new one is picked. Several tabs ask at once on
// launch, so they share one read.
let book: { key: string; book: Promise<Book> } | null = null
async function loadBook(): Promise<Book> {
  const s = await loadSettings()
  if (!s.ranksFile) throw new Error('Pick your rankings workbook in Settings first.')
  const key = `${s.ranksFile}|${s.ranksPickedAt ?? ''}`
  if (book?.key !== key) {
    const file = s.ranksFile
    const read = (async () => ({
      wb: readWorkbook(await storage.readSheet(file)),
      // `path` is only shown (as the sheet's name), so it carries the user's file name.
      path: s.ranksName ?? file,
      modifiedAt: s.ranksPickedAt ?? new Date().toISOString(),
    }))()
    book = { key, book: read }
    // A failed read isn't cached: the next ask tries again.
    read.catch(() => {
      if (book?.book === read) book = null
    })
  }
  return book.book
}

// sleeperStandings keeps one mutable Config per JS context: jobs run strictly one at a time.
let queue: Promise<unknown> = Promise.resolve()
function runEngine(job: EngineJob): Promise<unknown> {
  // Let the UI paint its "running" state before the sim takes the JS thread.
  const next = queue.then(() => new Promise(r => setTimeout(r, 60))).then(() => withDeadline(runEngineJob(job), ENGINE_DEADLINE_MS, ENGINE_TIMEOUT_MESSAGE))
  queue = next.catch(() => undefined)
  return next
}

const service = createMonteService({
  settings: loadSettings,
  cacheRead: storage.cacheRead,
  cacheWrite: storage.cacheWrite,
  loadBook,
  runEngine,
})

export type SheetInfo = { name: string; pickedAt: string | null }
const sheetInfo = (s: Settings): SheetInfo | null =>
  s.ranksFile ? { name: s.ranksName ?? fileName(s.ranksFile), pickedAt: s.ranksPickedAt ?? null } : null

/** A friend's team is open (guest mode): the saved session is the user's, not theirs, so Sleeper
 *  writes are refused and reads that would use the session go without it. Never saved. */
let guestOpen = false
/** The saved Sleeper session, unless a guest is open. */
const readerToken = async () => (guestOpen ? null : storage.readToken())

/** Run a Sleeper write with the stored token; a refused token disconnects, and `needsConnect` says so. */
async function withSleeper<T>(run: (token: string) => Promise<T>): Promise<Result<T> & { needsConnect?: boolean }> {
  if (guestOpen) return { ok: false, error: GUEST_BLOCKED }
  const token = await storage.readToken()
  if (!token) return { ok: false, error: 'Connect Sleeper first.', needsConnect: true }
  try {
    return { ok: true, value: await run(token) }
  } catch (e) {
    const auth = e instanceof SleeperAuthError
    if (auth) {
      await storage.clearToken()
      await saveSettings({ sleeperLink: undefined })
    }
    return { ok: false, error: e instanceof Error ? e.message : String(e), needsConnect: auth }
  }
}

/** Chats are the user's own: none for a guest, and they need the session (see core chat.ts). */
async function withChat<T>(run: (userId: string, token: string) => Promise<T>): Promise<Result<T> & { needsConnect?: boolean }> {
  if (guestOpen) return { ok: false, error: "Messages are your own, so they're not shown while you're looking at a friend's team." }
  const [token, s] = await Promise.all([storage.readToken(), loadSettings()])
  if (!token || !s.userId) return { ok: false, error: 'Connect Sleeper in Settings to use Messages.', needsConnect: true }
  try {
    return { ok: true, value: await run(s.userId, token) }
  } catch (e) {
    const auth = e instanceof SleeperAuthError
    if (auth) {
      await storage.clearToken()
      await saveSettings({ sleeperLink: undefined })
    }
    return { ok: false, error: e instanceof Error ? e.message : String(e), needsConnect: auth }
  }
}

const LINKED_NAME = 'Your linked Google Sheet'

/** Download the linked sheet and swap it in if its data changed. The new sheet, or null if nothing changed. */
async function pullLinkedSheet(link: string): Promise<SheetInfo | null> {
  const bytes = await fetchSheet(link)
  try {
    readWorkbook(bytes)
  } catch {
    throw new Error("Google sent something that isn't a workbook Monte can read.")
  }
  const s = await loadSettings()
  const checkedAt = new Date().toISOString()
  const held = s.ranksFile && s.ranksName === LINKED_NAME ? await storage.readSheet(s.ranksFile).catch(() => null) : null
  if (held && sameWorkbook(held, bytes, unzipSync)) {
    await saveSettings({ sheetCheckedAt: checkedAt })
    return null
  }
  const uri = await storage.storeSheet(bytes)
  book = null
  return sheetInfo(await saveSettings({ ranksFile: uri, ranksName: LINKED_NAME, ranksPickedAt: checkedAt, sheetCheckedAt: checkedAt }))
}

export const monte = {
  getSettings: loadSettings,
  setSettings: saveSettings,
  async setGuest(on: boolean) {
    guestOpen = on
  },
  /** forget the short-lived caches, so what is read next is fresh (pull to refresh) */
  flush: () => service.flush(),
  findUser: (username: string) => toResult(() => service.findUser(username)),
  listLeagues: (userId: string) => toResult(() => service.listLeagues(userId)),
  leagueContext: (leagueId: string, userId: string) => toResult(async () => service.leagueContext(leagueId, userId, await readerToken())),
  runPickOdds: (leagueId: string, opts: PickOddsOpts) => toResult(() => service.runPickOdds(leagueId, opts)),
  runPwopr: (leagueId: string) => toResult(() => service.runPwopr(leagueId)),
  leagueOverview: (leagueId: string) => toResult(() => service.leagueOverview(leagueId)),
  ranks: (leagueId: string, userId: string) => toResult(() => service.ranks(leagueId, userId)),
  startSit: (leagueId: string, userId: string) => toResult(() => service.startSit(leagueId, userId)),
  trades: (leagueId: string, userId: string) => toResult(() => service.trades(leagueId, userId)),
  draft: (leagueId: string, userId: string, draftId?: string) => toResult(() => service.draft(leagueId, userId, draftId)),
  leagueWeek: (leagueId: string, week?: number) => toResult(() => service.leagueWeek(leagueId, week)),
  leagueSchedule: (leagueId: string) => toResult(() => service.leagueSchedule(leagueId)),
  /** the playoff bracket and the consolation bracket, with each round's scores so far */
  leaguePlayoffs: (leagueId: string) => toResult(() => service.leaguePlayoffs(leagueId)),
  leagueTrades: (leagueId: string) => toResult(async () => guestNote(await service.leagueTrades(leagueId, await readerToken()), guestOpen, GUEST_NOTES.offers)),
  leagueRules: (leagueId: string) => toResult(() => service.leagueRules(leagueId)),
  draftPicks: (draftId: string) => toResult(() => service.draftPicks(draftId)),
  searchPlayers: (query: string) => toResult(() => service.searchPlayers(query)),
  playerInfo: (id: string) => toResult(() => service.playerInfo(id)),
  playerGames: (id: string, season: string) => toResult(() => service.playerGames(id, season)),
  bundledInjuries: () => toResult(() => service.bundledInjuries()),
  trackRecord: (userId: string) => toResult(() => service.trackRecord(userId)),
  portfolio: (userId: string) => toResult(() => service.portfolio(userId)),
  scout: (userId: string, refresh?: boolean) => toResult(() => service.scout(userId, refresh)),
  marketTrades: (playerId: string, superflex: boolean) => toResult(() => service.marketTrades(playerId, superflex)),
  playerNews: (playerId: string, refresh?: boolean) => toResult(() => service.playerNews(playerId, refresh)),
  /** everything that moved a player in this league, newest first, back through its earlier seasons */
  playerHistory: (leagueId: string, playerId: string) => toResult(() => service.playerHistory(leagueId, playerId)),
  nflWeek: (week?: number) => toResult(() => service.nflWeek(week)),
  nflGame: (leagueId: string, gameId: string) => toResult(() => service.nflGame(leagueId, gameId)),
  waiverDesk: (leagueId: string, userId: string) => toResult(async () => guestNote(await service.waiverDesk(leagueId, userId, await readerToken()), guestOpen, GUEST_NOTES.claims)),

  /** Keep the sheet current from a Google Sheets link; null stops. A link that fails changes nothing. */
  async setSheetLink(link: string | null): Promise<Result<SheetInfo | null>> {
    return toResult(async () => {
      if (!link) return sheetInfo(await saveSettings({ sheetLink: undefined, sheetCheckedAt: undefined }))
      await pullLinkedSheet(link)
      return sheetInfo(await saveSettings({ sheetLink: link }))
    })
  },

  /** On launch or returning to the app, at most every few hours. Failing quietly keeps the sheet it has. */
  async checkLinkedSheet(): Promise<SheetInfo | null> {
    const s = await loadSettings()
    if (!s.sheetLink || (s.sheetCheckedAt && Date.now() - Date.parse(s.sheetCheckedAt) < SHEET_CHECK_MS)) return null
    return pullLinkedSheet(s.sheetLink).catch(() => null)
  },

  /** Connect Sleeper for trade offers: the token must work and be this user's. */
  async connectSleeper(token: string): Promise<Result<Settings>> {
    return toResult(async () => {
      const s = await loadSettings()
      if (!s.userId) throw new Error('Sign in with your Sleeper username first.')
      const t = token.trim().replace(/^"|"$/g, '')
      if (!t) throw new Error('Paste the token first.')
      const name = await checkToken(t, s.userId)
      await storage.writeToken(t)
      const info = readToken(t)
      return saveSettings({ sleeperLink: { name: name || s.displayName || '', expiresAt: info?.expiresAt ?? null, connectedAt: new Date().toISOString() } })
    })
  },

  async disconnectSleeper(): Promise<Settings> {
    await storage.clearToken()
    return saveSettings({ sleeperLink: undefined })
  },

  /** every DM and league chat, newest first. Needs the Sleeper session. */
  chatInbox: () => withChat((userId, token) => service.chatInbox(userId, token)),
  /** one page of a chat, oldest first; `before` = the oldest message on screen. Sends no read receipt. */
  chatThread: (ref: ChatRef, before?: string) => withChat((userId, token) => service.chatThread(userId, token, ref, before)),
  /** post a message as you; the chat is then marked read in Sleeper up to it */
  chatSend: (ref: ChatRef, text: string) => withChat((userId, token) => service.chatSend(userId, token, ref, text)),
  /** pick a picture for a chat: null if the picker was closed */
  pickChatImage: async (): Promise<Result<ChatImage | null>> =>
    toResult(async () => {
      const p = await storage.pickImageFile()
      if (!p) return null
      // The shape for the preview and for Sleeper; a picture whose size can't be read still sends.
      const dims = await new Promise<{ width: number; height: number } | null>(done => Image.getSize(p.uri, (width, height) => done({ width, height }), () => done(null)))
      const image: ChatImage = { ...p, width: dims?.width ?? null, height: dims?.height ?? null }
      const bad = imageProblem({ filename: image.name, filesize: image.size, mimetype: image.type })
      if (bad) throw new Error(bad)
      return image
    }),
  /** post a picture as you, with or without words; the chat is then marked read in Sleeper up to it */
  chatSendPicture: (ref: ChatRef, image: ChatImage, text: string) =>
    withChat(async (userId, token) => {
      const form = new FormData()
      // In a browser the part is the file's bytes; on a phone React Native streams it from its uri.
      if (Platform.OS === 'web') form.append('file', await (await fetch(image.uri)).blob(), image.name)
      else form.append('file', { uri: image.uri, name: image.name, type: image.type } as unknown as Blob)
      return service.chatSendPicture(userId, token, ref, form, { filename: image.name, filesize: image.size, mimetype: image.type, width: image.width, height: image.height }, text)
    }),
  /** give a message a reaction (`on`), or take yours back */
  chatReact: (ref: ChatRef, messageId: string, reaction: string, on: boolean) => withChat((_u, token) => service.chatReact(token, ref, messageId, reaction, on).then(() => null)),
  /** mark a chat read in Sleeper up to this message */
  chatMarkRead: (ref: ChatRef, messageId: string) => withChat((_u, token) => service.chatMarkRead(token, ref, messageId).then(() => null)),

  /** Send a trade offer in Sleeper. `needsConnect` means connect (again) and retry. */
  proposeTrade: (p: TradeProposal) =>
    withSleeper(async token => {
      const r = await proposeTrade(p, token)
      // The offer stands either way; a DM that didn't go out is only worth a line under it.
      const dm = await service.announceTrade(p, r.transactionId, token).then(
        () => null,
        e => `The offer went through, but Monte couldn't post it in your DM with them (${e instanceof Error ? e.message : String(e)}), so they'll only see Sleeper's notification.`,
      )
      return { transactionId: r.transactionId, mismatch: [r.mismatch, dm].filter(Boolean).join(' ') || null }
    }),

  /**
   * New DMs and league chat messages not yet announced, as notifications (`chatKey` = the chat to
   * open). Off until turned on in Settings, and only with alerts on: Sleeper's own app already
   * notifies on a phone. Like the other checks, a refused token just throws.
   */
  async newMessages(): Promise<Array<Message & { chatKey: string }>> {
    const s = await loadSettings()
    const token = s.notifyOffers && s.notifyMessages && s.userId && s.sleeperLink && !guestOpen ? await storage.readToken() : null
    if (!token) return []
    const inbox = await service.chatInbox(s.userId!, token)
    const now = await loadSettings()
    const { fresh, notified } = diffChat(inbox.threads, now.chatNotified, now.chatSeen)
    await saveSettings({ chatNotified: notified })
    return fresh.map(n => chatNewsMessage(n, !!s.hideNames))
  },

  /**
   * Offers Monte hasn't alerted about yet, across every league, marked as seen. Nothing when alerts
   * are off or Sleeper isn't connected. A refused token throws, and is left for the next real write
   * to deal with: a background check must not disconnect anyone.
   */
  async newOffers(): Promise<{ fresh: FoundOffer[]; all: FoundOffer[]; hideNames: boolean }> {
    const s = await loadSettings()
    const token = s.notifyOffers && s.userId && s.sleeperLink ? await storage.readToken() : null
    if (!token) return { fresh: [], all: [], hideNames: !!s.hideNames }
    const all = await service.receivedOffers(s.userId!, token)
    const { fresh, seen } = diffOffers(all, s.seenOffers ?? [])
    if (fresh.length) await saveSettings({ seenOffers: seen })
    return { fresh, all, hideNames: !!s.hideNames }
  },

  /**
   * Other alerts not yet sent (lineup trouble, waiver results, failing claims, trade deadlines), as
   * messages, marked as sent, plus offers about to lapse among `offers` (from `newOffers`). Same
   * conditions and same handling of a refused token as `newOffers`.
   */
  async newAlerts(offers: FoundOffer[] = []): Promise<Message[]> {
    const s = await loadSettings()
    const token = s.notifyOffers && s.userId && s.sleeperLink ? await storage.readToken() : null
    if (!token) return []
    const all = [...offerExpiryAlerts(offers, !!s.hideNames), ...(await service.alerts(s.userId!, token, s.sleeperLink!.expiresAt))]
    const { fresh, seen } = diffAlerts(all, s.seenAlerts ?? [])
    if (fresh.length) await saveSettings({ seenAlerts: seen })
    return alertMessages(fresh)
  },

  /**
   * Big plays by your starters not yet announced, as messages, with whether a game of theirs is on
   * (`watching`) and when the next kicks off. Rides the alerts switch, but needs no Sleeper session:
   * the play feed is public. Throws when Sleeper can't be reached.
   */
  async newBigPlays(): Promise<{ messages: Message[]; watching: boolean; nextKickoff: number | null }> {
    const s = await loadSettings()
    const mode = s.bigPlays ?? 'starters'
    if (!s.notifyOffers || !s.userId || mode === 'off') return { messages: [], watching: false, nextKickoff: null }
    const found = await service.bigPlays(s.userId, mode, !!s.hideNames)
    const { fresh, seen } = diffBigPlays(found.plays, (await loadSettings()).seenBigPlays ?? [])
    if (fresh.length) await saveSettings({ seenBigPlays: seen })
    return { messages: fresh.map(b => ({ title: b.title, body: b.body, leagueId: b.leagueId })), watching: found.watching, nextKickoff: found.nextKickoff }
  },

  /**
   * Watched league-mates who just read a chat, as messages (see core presence.ts). Runs with the
   * other background alerts; nothing without a watch list or a Sleeper session.
   */
  async newPresence(): Promise<Message[]> {
    const s = await loadSettings()
    const watched = s.watchOnline ?? []
    const token = watched.length && s.userId && s.sleeperLink ? await storage.readToken() : null
    if (!token) return []
    const reads = await service.presenceReads(s.userId!, token, watched)
    const { online, state } = diffPresence(watched, reads, (await loadSettings()).presence ?? {})
    await saveSettings({ presence: state })
    return online.map(o => presenceMessage(o, !!s.hideNames))
  },

  /** Accept or reject an offer made to you. `needsConnect` means connect (again) and retry. */
  answerOffer: async (a: OfferAnswer) => {
    const r = await withSleeper(async token => answerOffer({ ...a, myUserId: (await loadSettings()).userId ?? undefined }, token))
    service.offersChanged(a.leagueId)
    return r
  },

  /** Add a player: at once if he's a free agent, else as a waiver claim. `needsConnect` means connect (again) and retry. */
  sendWaiverClaim: (c: WaiverClaim) => withSleeper(token => service.sendWaiverClaim(c, token)),
  cancelWaiverClaim: (r: ClaimRef) => withSleeper(token => service.cancelWaiverClaim(r, token)),
  updateWaiverBid: (r: ClaimRef, bid: number) => withSleeper(token => service.updateWaiverBid(r, bid, token)),
  moveIr: (m: IrMove) => withSleeper(token => service.moveIr(m, token)),
  moveTaxi: (m: TaxiMove) => withSleeper(token => service.moveTaxi(m, token)),
  /** List one of your players on Sleeper's trade block, or take him off. */
  setTradeBlock: (w: BlockWrite) => withSleeper(token => setTradeBlock(w, token)),

  /** Set this week's starters in Sleeper. `needsConnect` means connect (again) and retry. */
  setLineup: (w: LineupWrite) => withSleeper(token => setStarters(w, token)),

  async sheetInfo(): Promise<SheetInfo | null> {
    return sheetInfo(await loadSettings())
  },

  /** Pick the rankings .xlsx (Files, Drive, Downloads…), check it parses, keep a copy. */
  async pickSheet(): Promise<Result<SheetInfo | null>> {
    return toResult(async () => {
      const picked = await storage.pickSheetFile()
      if (!picked) return null
      // Validate before storing, so a wrong file never replaces a good one.
      try {
        readWorkbook(picked.bytes)
      } catch {
        throw new Error(`${picked.name} isn't an Excel workbook Monte can read. Download the sheet as .xlsx and pick that.`)
      }
      const uri = await storage.storeSheet(picked.bytes)
      book = null
      return sheetInfo(await saveSettings({ ranksFile: uri, ranksName: picked.name, ranksPickedAt: new Date().toISOString(), sheetLink: undefined, sheetCheckedAt: undefined }))
    })
  },
}

export type Monte = typeof monte
