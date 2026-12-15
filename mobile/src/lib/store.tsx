// App-wide state, ported from the desktop App.tsx: settings, leagues, the selected league's
// context, cached engine runs, the trade being built, the filters other tabs can set (Players,
// Picks), Pick odds' what-if results, and the click-throughs between tabs and pages.
import { AppState } from 'react-native'

/** Coming back to the app re-reads the open league when the last read is at least this old. */
const REFRESH_AFTER_MS = 10_000
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { router } from 'expo-router'
import type { BBResult, LeagueContext, LeagueSummary, PickOddsOpts, PWOPRResult, Run, Settings } from '@monte/core/types'
import { anonBB, anonContext, leagueLabel } from '@monte/core/names'
import { rosterSig } from '@monte/core/simCache'
import { unreadCount, type ChatInbox } from '@monte/core/chat'
import { snowflakeAfter } from '@monte/core/presence'
import { guestView, rememberGuest, splitGuestPatch, type Guest, type GuestLocal } from '@monte/core/guest'
import type { Dossier } from '@monte/core/scout/dossier'
import { monte, type SheetInfo } from './monte'

export type TradeState = {
  give: string[]
  get: string[]
  partner: number | null
  /** the offer this would replace, when building a counter */
  counter?: { transactionId: string; leg: number; partner: number }
}
export const EMPTY_TRADE: TradeState = { give: [], get: [], partner: null }
/** Players tab filters, settable from other tabs. */
export type PlayersUi = { mode: 'value' | 'usage'; pos: string; q: string; /** 'fa': free agents only */ who: 'all' | 'fa' }
export const PLAYERS_UI: PlayersUi = { mode: 'value', pos: 'All', q: '', who: 'all' }
/** the tabs of your own team's page */
export type MyTeamTab = 'lineup' | 'matchup' | 'roster' | 'mix' | 'schedule'
/** the tabs of Me: what is yours across every league */
export type MeTab = 'portfolio' | 'notes' | 'scouting'
export type PicksSeg = 'odds' | 'draft'
/** Pick odds what-if: NFL week -> roster ids the user picked to win that week. */
export type Forced = Record<number, number[]>

type Runs<T> = Record<string, Run<T>>

type App = {
  /** your settings, or while a guest is open the guest's view of them (their userId, none of your per-league choices) */
  settings: Settings | null
  setSettings: (patch: Partial<Settings>) => Promise<void>
  /** the leagues shown in Monte (hidden ones left out) */
  leagues: LeagueSummary[]
  /** every league, hidden ones marked, for showing or hiding them */
  allLeagues: Array<LeagueSummary & { hidden: boolean }>
  /** hide a league, or show it again; the last shown league can't be hidden */
  toggleLeagueHidden: (id: string) => void
  leagueError: string | null
  loadLeagues: () => void
  selected: string | null
  selectLeague: (id: string) => void
  /** names already hidden when Hide names is on */
  context: LeagueContext | null
  contextError: string | null
  loadContext: () => void
  /** is this team's manager on the "tell me when they're on Sleeper" list */
  isWatched: (rosterId: number) => boolean
  /** add or remove this team's manager from that list */
  toggleWatch: (rosterId: number) => Promise<void>
  /** re-read the open league's rosters without blanking the screen (pull to refresh, coming back to the app) */
  refreshLeague: () => Promise<void>
  hide: boolean
  /** this league's pick-odds run (what-if included) and its baseline-only view for pricing */
  bb: Run<BBResult>
  bbBase: Run<BBResult>
  runBB: (opts?: PickOddsOpts) => void
  pw: Run<PWOPRResult>
  runPW: () => void
  trade: TradeState
  setTrade: (f: (t: TradeState) => TradeState) => void
  playersUi: PlayersUi
  setPlayersUi: (f: (u: PlayersUi) => PlayersUi) => void
  picksSeg: PicksSeg
  setPicksSeg: (s: PicksSeg) => void
  /** the what-if results Pick odds and its sheet are running with */
  forced: Forced
  setForced: (f: Forced) => void
  sheet: SheetInfo | null
  sheetError: string | null
  /** a picked workbook is being read and checked */
  sheetBusy: boolean
  pickSheet: () => Promise<void>
  /** keep the sheet current from a Google Sheets link; null stops. The error, or null if it worked. */
  setSheetLink: (link: string | null) => Promise<string | null>
  /** changes whenever the workbook, injury overrides or any roster change: screens reload on it */
  dataVersion: string
  /** Your asset goes to Give; anyone else's goes to Get with their team as partner (a different
   *  partner replaces the Get list). Stays on the current tab. */
  addToTrade: (assetId: string, owner: number) => void
  /** Trade tab with this team as partner */
  tradeWith: (owner: number) => void
  openTrade: () => void
  openPicks: (seg: PicksSeg) => void
  /** push the Team page; your own team opens the My team tab on its roster */
  openTeam: (rid: number) => void
  /** the tab My team is showing */
  myTeamTab: MyTeamTab
  setMyTeamTab: (t: MyTeamTab) => void
  /** My team, on this week's lineup */
  openLineup: () => void
  /** Me: your portfolio, notes and own scouting, across every league */
  openMe: (tab?: MeTab) => void
  meTab: MeTab
  setMeTab: (t: MeTab) => void
  /** is this player on his own team's Sleeper trade block */
  onBlock: (playerId: string) => boolean
  /** list one of your players on Sleeper's trade block, or take him off. The error, or null if it worked. */
  setBlock: (playerId: string, on: boolean) => Promise<string | null>
  /** push the Player page (name shows in the header while he loads) */
  openPlayer: (id: string, name: string) => void
  /** Messages: every DM and league chat. `key` goes straight to that chat. */
  openChat: (key?: string) => void
  chat: {
    inbox: ChatInbox | null
    error: string | null
    /** chats with something new to you */
    unread: number
    /** the chat on screen, by key */
    open: string | null
    reload: () => Promise<void>
    /** you've seen this chat up to this message, in Monte only */
    markSeen: (key: string, messageId: string) => void
  }
  switchUser: () => Promise<void>
  /** connect Sleeper for sending trade offers; resolves to an error message, or null */
  connectSleeper: (token: string) => Promise<string | null>
  disconnectSleeper: () => Promise<void>
  /** scouting dossiers read so far this session, by Sleeper user id */
  scouts: Record<string, Dossier>
  /** managers still waiting to be read */
  scoutLeft: number
  /** read this manager's dossier if it isn't here yet; `first` jumps the queue */
  wantScout: (userId: string | null | undefined, first?: boolean) => void
  /** the friend whose leagues are open in guest mode, or null for your own */
  guest: Guest | null
  /** look at a friend's leagues as theirs: reads only, nothing sent to Sleeper or saved as yours */
  openGuest: (g: Guest) => void
  /** back to your own leagues */
  exitGuest: () => void
}

/** how often the inbox is read for the header's unread dot */
const CHAT_IDLE_MS = 3 * 60 * 1000

const Ctx = createContext<App | null>(null)

export function useApp(): App {
  const a = useContext(Ctx)
  if (!a) throw new Error('useApp outside AppProvider')
  return a
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [saved, setSettingsState] = useState<Settings | null>(null)
  const [guest, setGuest] = useState<Guest | null>(null)
  const [guestLocal, setGuestLocal] = useState<GuestLocal>({})
  const settings = useMemo(() => guestView(saved, guest, guestLocal), [saved, guest, guestLocal])
  // The bridge refuses Sleeper writes while a guest is open.
  useEffect(() => void monte.setGuest(!!guest), [guest])
  const guestRef = useRef(guest)
  guestRef.current = guest
  const [leagues, setLeagues] = useState<LeagueSummary[]>([])
  const [leagueError, setLeagueError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [rawContext, setContext] = useState<LeagueContext | null>(null)
  const [contextError, setContextError] = useState<string | null>(null)
  const [bbRuns, setBB] = useState<Runs<BBResult>>({})
  const [pwRuns, setPW] = useState<Runs<PWOPRResult>>({})
  const [trade, setTradeState] = useState<TradeState>(EMPTY_TRADE)
  const [playersUi, setPlayersUiState] = useState<PlayersUi>(PLAYERS_UI)
  const [picksSeg, setPicksSeg] = useState<PicksSeg>('odds')
  const [forced, setForced] = useState<Forced>({})
  const [sheet, setSheet] = useState<SheetInfo | null>(null)
  const [sheetError, setSheetError] = useState<string | null>(null)
  const [sheetBusy, setSheetBusy] = useState(false)
  const [chatInbox, setChatInbox] = useState<ChatInbox | null>(null)
  const [chatError, setChatError] = useState<string | null>(null)
  const [chatOpen, setChatOpen] = useState<string | null>(null)
  const bbSeq = useRef<Record<string, number>>({})
  /** when the open league's rosters were last asked for */
  const lastRead = useRef(0)

  useEffect(() => {
    void monte.getSettings().then(setSettingsState)
    void monte.sheetInfo().then(setSheet)
    const check = () => void monte.checkLinkedSheet().then(info => info && setSheet(info))
    check()
    const sub = AppState.addEventListener('change', s => s === 'active' && check())
    return () => sub.remove()
  }, [])

  // While a guest is open, their per-league choices stay in memory and only the rest is saved.
  const setSettings = useCallback(async (patch: Partial<Settings>) => {
    if (!guestRef.current) return setSettingsState(await monte.setSettings(patch))
    const { local, saved } = splitGuestPatch(patch)
    if (Object.keys(local).length) setGuestLocal(l => ({ ...l, ...local }))
    if (Object.keys(saved).length) setSettingsState(await monte.setSettings(saved))
  }, [])

  const loadLeagues = useCallback(() => {
    if (!settings?.userId) return
    setLeagueError(null)
    void monte.listLeagues(settings.userId).then(r => {
      if (!r.ok) return setLeagueError(r.error)
      setLeagues(r.value)
      const hidden = new Set(settings?.hiddenLeagues ?? [])
      const shown = r.value.filter(l => !hidden.has(l.league_id))
      const keep = shown.find(l => l.league_id === settings?.lastLeagueId)
      // A guest opened from a league link starts there, even one from an earlier season.
      const linked = guestRef.current?.leagueId
      setSelected(s => s ?? (linked && !keep ? linked : (keep ?? shown[0] ?? r.value[0])?.league_id) ?? null)
    })
  }, [settings?.userId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(loadLeagues, [loadLeagues])

  const loadContext = useCallback(() => {
    if (!selected || !settings?.userId) return
    setContext(null)
    setContextError(null)
    setTradeState(EMPTY_TRADE)
    setForced({})
    lastRead.current = Date.now()
    void monte.leagueContext(selected, settings.userId).then(r => (r.ok ? setContext(r.value) : setContextError(r.error)))
  }, [selected, settings?.userId])
  useEffect(() => {
    if (selected) void setSettings({ lastLeagueId: selected })
    loadContext()
  }, [loadContext, selected])

  // Trades and waiver claims land in Sleeper, not here: re-read the rosters quietly whenever the
  // app comes back to the front (at most every ten seconds: an add in Sleeper takes about that), on
  // pull to refresh, and after a move made from Monte. With a session the read is live, not the CDN's. The screens keep
  // what they show until the new rosters arrive, and reload only if someone's roster changed.
  const refreshLeague = useCallback(async () => {
    if (!selected || !settings?.userId) return
    lastRead.current = Date.now()
    const r = await monte.leagueContext(selected, settings.userId)
    if (r.ok) setContext(c => (c && c.league.league_id === r.value.league.league_id ? r.value : c))
  }, [selected, settings?.userId])
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => s === 'active' && Date.now() - lastRead.current > REFRESH_AFTER_MS && void refreshLeague())
    return () => sub.remove()
  }, [refreshLeague])

  const runBBFor = useCallback(async (leagueId: string, opts: PickOddsOpts) => {
    const seq = (bbSeq.current[leagueId] ?? 0) + 1
    bbSeq.current[leagueId] = seq
    setBB(m => ({ ...m, [leagueId]: { ...m[leagueId], busy: true, error: undefined } }))
    const r = await monte.runPickOdds(leagueId, opts)
    if (bbSeq.current[leagueId] !== seq) return
    // A run with no what-if results is the baseline that what-if runs are compared against.
    const baseline = r.ok && !Object.values(opts.forced ?? {}).some(w => w.length)
    setBB(m => ({
      ...m,
      [leagueId]: r.ok ? { result: r.value, base: baseline ? r.value : m[leagueId]?.base } : { ...m[leagueId], busy: false, error: r.error },
    }))
  }, [])

  const runPWFor = useCallback(async (leagueId: string) => {
    setPW(m => ({ ...m, [leagueId]: { ...m[leagueId], busy: true, error: undefined } }))
    const r = await monte.runPwopr(leagueId)
    setPW(m => ({ ...m, [leagueId]: r.ok ? { result: r.value } : { ...m[leagueId], busy: false, error: r.error } }))
  }, [])

  // Scouting: dossiers are read one manager at a time (the service paces the requests), the one
  // asked for `first` ahead of the rest. A failed read can be asked for again.
  const [scouts, setScouts] = useState<Record<string, Dossier>>({})
  const [scoutLeft, setScoutLeft] = useState(0)
  const scoutQ = useRef<string[]>([])
  const scoutAsked = useRef(new Set<string>())
  const scoutBusy = useRef(false)
  const pumpScouts = useCallback(async () => {
    if (scoutBusy.current) return
    scoutBusy.current = true
    while (scoutQ.current.length) {
      const id = scoutQ.current.shift()!
      const r = await monte.scout(id)
      if (r.ok) setScouts(m => ({ ...m, [id]: r.value }))
      else scoutAsked.current.delete(id)
      setScoutLeft(scoutQ.current.length)
    }
    scoutBusy.current = false
  }, [])
  const wantScout = useCallback(
    (userId: string | null | undefined, first = false) => {
      if (!userId) return
      const q = scoutQ.current
      if (scoutAsked.current.has(userId)) {
        if (first && q.includes(userId)) scoutQ.current = [userId, ...q.filter(x => x !== userId)]
        return
      }
      scoutAsked.current.add(userId)
      if (first) q.unshift(userId)
      else q.push(userId)
      setScoutLeft(scoutQ.current.length)
      void pumpScouts()
    },
    [pumpScouts],
  )
  // The whole league in the background, once its rosters are in (see Settings.scoutLeague).
  const scoutLeague = settings?.scoutLeague === true
  const scoutLeagueId = rawContext?.league.league_id
  useEffect(() => {
    if (!scoutLeague || !rawContext) return
    for (const r of rawContext.rosters) if (r.roster_id !== rawContext.myRosterId) wantScout(r.owner_id)
  }, [scoutLeague, scoutLeagueId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Messages: read on start, when the app comes back to the front, and every few minutes for the
  // header's dot. Your own only, so not for a guest, and only with a Sleeper session.
  const connected = !!saved?.sleeperLink && !guest
  const reloadChat = useCallback(async () => {
    const r = await monte.chatInbox()
    if (r.ok) {
      setChatInbox(r.value)
      setChatError(null)
    } else {
      setChatError(r.error)
      if (r.needsConnect) {
        setChatInbox(null)
        setSettingsState(await monte.getSettings())
      }
    }
  }, [])
  useEffect(() => {
    if (!connected) {
      setChatInbox(null)
      setChatError(null)
      return
    }
    void reloadChat()
    const timer = setInterval(() => AppState.currentState === 'active' && void reloadChat(), CHAT_IDLE_MS)
    const sub = AppState.addEventListener('change', s => s === 'active' && void reloadChat())
    return () => {
      clearInterval(timer)
      sub.remove()
    }
  }, [connected, reloadChat])
  const chatSeen = saved?.chatSeen
  const chatUnread = useMemo(() => (chatInbox?.threads ?? []).filter(t => unreadCount(t, chatSeen) > 0).length, [chatInbox, chatSeen])
  const seenRef = useRef(chatSeen)
  seenRef.current = chatSeen
  const markSeen = useCallback((key: string, messageId: string) => {
    const at = seenRef.current?.[key]
    if (at && !snowflakeAfter(messageId, at)) return
    seenRef.current = { ...seenRef.current, [key]: messageId }
    void monte.setSettings({ chatSeen: seenRef.current }).then(setSettingsState)
  }, [])

  const hide = !!settings?.hideNames
  const id = rawContext?.league.league_id ?? null
  const context = useMemo(() => (rawContext && hide ? anonContext(rawContext) : rawContext), [rawContext, hide])
  const hiddenKey = (settings?.hiddenLeagues ?? []).join(',')
  const allLeagues = useMemo(() => {
    const hidden = new Set(hiddenKey ? hiddenKey.split(',') : [])
    // Numbered across every league, so a league keeps its number when another is hidden.
    return (hide ? leagues.map((l, i) => ({ ...l, name: leagueLabel(i), avatar: null })) : leagues).map(l => ({ ...l, hidden: hidden.has(l.league_id) }))
  }, [leagues, hide, hiddenKey])
  const shownLeagues = useMemo(() => allLeagues.filter(l => !l.hidden), [allLeagues])
  // Hiding the open league moves to the first one still shown.
  useEffect(() => {
    if (selected && allLeagues.some(l => l.league_id === selected && l.hidden)) setSelected(shownLeagues[0]?.league_id ?? null)
  }, [allLeagues, shownLeagues, selected])
  const toggleLeagueHidden = (lid: string) => {
    const hidden = settings?.hiddenLeagues ?? []
    if (hidden.includes(lid)) return void setSettings({ hiddenLeagues: hidden.filter(x => x !== lid) })
    if (shownLeagues.length <= 1) return
    void setSettings({ hiddenLeagues: [...hidden, lid] })
  }

  const bb = useMemo<Run<BBResult>>(() => {
    const r = (id && bbRuns[id]) || {}
    return hide ? { ...anonBB(r), base: r.base && anonBB({ result: r.base }).result } : r
  }, [bbRuns, id, hide])
  // Overview and Trades price picks off the real odds, not whatever what-if Pick Odds last ran.
  const bbBase = useMemo(() => (bb.base ? { ...bb, result: bb.base } : bb), [bb])
  const pw = (id && pwRuns[id]) || {}

  const injSig = (settings?.injuries ?? []).map(i => `${i.id}:${i.returnWeek ?? 'S'}`).join(',')
  const rosters = useMemo(() => (rawContext ? rosterSig(rawContext.rosters) : ''), [rawContext])
  const dataVersion = `${sheet?.name ?? ''}|${sheet?.pickedAt ?? ''}|${injSig}|${rosters}|${(rawContext?.spots?.taxi ?? []).join(',')}`

  const myRid = rawContext?.myRosterId ?? null
  const [myTeamTab, setMyTeamTab] = useState<MyTeamTab>('matchup')
  const [meTab, setMeTab] = useState<MeTab>('portfolio')
  const value: App = {
    settings,
    setSettings,
    leagues: shownLeagues,
    allLeagues,
    toggleLeagueHidden,
    leagueError,
    loadLeagues,
    selected,
    selectLeague: (lid: string) => setSelected(lid),
    context,
    contextError,
    loadContext,
    refreshLeague,
    isWatched: rid => {
      const owner = rawContext?.rosters.find(r => r.roster_id === rid)?.owner_id
      return !!owner && (settings?.watchOnline ?? []).some(w => w.userId === owner)
    },
    async toggleWatch(rid) {
      // The real name from the raw context: Hide names only masks what's shown, not what's kept.
      const r = rawContext?.rosters.find(x => x.roster_id === rid)
      if (!r?.owner_id) return
      const list = settings?.watchOnline ?? []
      const on = list.some(w => w.userId === r.owner_id)
      await setSettings({ watchOnline: on ? list.filter(w => w.userId !== r.owner_id) : [...list, { userId: r.owner_id, name: r.team_name }] })
    },
    hide,
    bb,
    bbBase,
    runBB: opts => id && settings && void runBBFor(id, opts ?? { sims: settings.sims, strengthCV: settings.strengthCV, cached: true }),
    pw,
    runPW: () => id && void runPWFor(id),
    trade,
    setTrade: f => setTradeState(f),
    playersUi,
    setPlayersUi: f => setPlayersUiState(f),
    picksSeg,
    setPicksSeg,
    forced,
    setForced,
    sheet,
    sheetError,
    sheetBusy,
    async setSheetLink(link) {
      const r = await monte.setSheetLink(link)
      if (!r.ok) return r.error
      setSheet(r.value)
      setSheetError(null)
      setSettingsState(await monte.getSettings())
      return null
    },
    async pickSheet() {
      setSheetError(null)
      setSheetBusy(true)
      const r = await monte.pickSheet().finally(() => setSheetBusy(false))
      if (!r.ok) return setSheetError(r.error)
      if (r.value) {
        setSheet(r.value)
        setSheetError(null)
        setSettingsState(await monte.getSettings())
      }
    },
    dataVersion,
    addToTrade(assetId, owner) {
      if (owner === myRid) setTradeState(t => (t.give.includes(assetId) ? t : { ...t, give: [...t.give, assetId] }))
      else
        setTradeState(t =>
          t.partner !== owner ? { ...t, partner: owner, get: [assetId] } : t.get.includes(assetId) ? t : { ...t, get: [...t.get, assetId] },
        )
    },
    tradeWith(owner) {
      setTradeState(t => ({ ...t, partner: owner, get: t.partner === owner ? t.get : [] }))
      router.navigate('/trade')
    },
    openTrade() {
      router.navigate('/trade')
    },
    openPicks(seg) {
      setPicksSeg(seg)
      router.navigate('/picks')
    },
    openTeam(rid) {
      if (rid === myRid) {
        setMyTeamTab('roster')
        return router.navigate('/')
      }
      router.navigate({ pathname: '/team', params: { rid: String(rid) } })
    },
    myTeamTab,
    setMyTeamTab,
    openLineup() {
      setMyTeamTab('lineup')
      router.navigate('/')
    },
    openMe(tab) {
      if (tab) setMeTab(tab)
      router.navigate('/me')
    },
    meTab,
    setMeTab,
    onBlock: pid => !!rawContext?.block?.includes(pid),
    async setBlock(pid, on) {
      if (!id) return 'No league is open.'
      const r = await monte.setTradeBlock({ leagueId: id, playerId: pid, on })
      if (!r.ok) {
        if (r.needsConnect) void setSettings({ sleeperLink: undefined })
        return r.error
      }
      setContext(c => (c && c.league.league_id === id ? { ...c, block: [...(c.block ?? []).filter(x => x !== pid), ...(r.value.on ? [pid] : [])] } : c))
      return null
    },
    openChat(key) {
      if (!key) return router.navigate('/messages')
      setChatOpen(key)
      router.navigate('/chat')
    },
    chat: { inbox: chatInbox, error: chatError, unread: chatUnread, open: chatOpen, reload: reloadChat, markSeen },
    openPlayer(id, name) {
      router.navigate({ pathname: '/player', params: { id, name } })
    },
    async connectSleeper(token) {
      const r = await monte.connectSleeper(token)
      if (!r.ok) return r.error
      setSettingsState(r.value)
      return null
    },
    async disconnectSleeper() {
      setSettingsState(await monte.disconnectSleeper())
    },
    scouts,
    scoutLeft,
    wantScout,
    guest,
    openGuest(g) {
      // Looking yourself up is just your own leagues.
      if (g.userId === saved?.userId) return value.exitGuest()
      void monte.setSettings({ recentGuests: rememberGuest(saved?.recentGuests, g) }).then(setSettingsState)
      router.navigate('/league')
      // The same manager again only moves league; anyone else reloads the leagues as theirs.
      if (guest?.userId === g.userId) {
        setGuest(g)
        if (g.leagueId) setSelected(g.leagueId)
        return
      }
      setLeagues([])
      setSelected(null)
      setContext(null)
      setGuestLocal({})
      setGuest(g)
    },
    exitGuest() {
      if (!guest) return
      router.navigate('/')
      setLeagues([])
      setSelected(null)
      setContext(null)
      setGuestLocal({})
      setGuest(null)
    },
    async switchUser() {
      await monte.disconnectSleeper()
      setLeagues([])
      setSelected(null)
      setContext(null)
      setBB({})
      setPW({})
      setSettingsState(await monte.setSettings({ userId: undefined, username: undefined, displayName: undefined }))
    },
  }
  // Injury overrides change who can play, so cached sims are stale.
  useEffect(() => {
    setBB({})
    setPW({})
  }, [injSig])
  // So does a trade: when the open league's rosters change under a finished run, run it again
  // (the saved result is keyed on the rosters, so this one simulates).
  const seenRosters = useRef<{ id: string | null; sig: string }>({ id: null, sig: '' })
  useEffect(() => {
    const was = seenRosters.current
    seenRosters.current = { id, sig: rosters }
    if (!id || !rosters || was.id !== id || !was.sig || was.sig === rosters) return
    setPW(m => ({ ...m, [id]: {} }))
    if (settings && bbRuns[id]?.base) void runBBFor(id, { sims: settings.sims, strengthCV: settings.strengthCV, cached: true })
  }, [id, rosters]) // eslint-disable-line react-hooks/exhaustive-deps

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
