// App-wide state: settings, leagues, the selected league's context, cached engine runs, the
// rankings file, the trade being built, the filters other screens can set, Pick odds' what-if
// results, and navigation (five sections plus pushed pages: Player, Settings). The same shape as
// the phone's store, so screens port across.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { BBResult, LeagueContext, LeagueSummary, PickOddsOpts, PWOPRResult, RanksFileInfo, Run, Settings } from '@shared/types'
import { anonBB, anonContext, leagueLabel } from './names'
import { rosterSig } from '@shared/simCache'
import { guestView, rememberGuest, splitGuestPatch, type Guest, type GuestLocal } from '@monte/core/guest'
import type { Dossier } from '@monte/core/scout/dossier'
import { unreadCount, type ChatInbox } from '@monte/core/chat'
import { snowflakeAfter } from '@monte/core/presence'

export type TradeState = {
  give: string[]
  get: string[]
  partner: number | null
  /** the offer this would replace, when building a counter */
  counter?: { transactionId: string; leg: number; partner: number }
}
export const EMPTY_TRADE: TradeState = { give: [], get: [], partner: null }
export type PlayersUi = { mode: 'value' | 'usage'; pos: string; q: string; /** 'fa': free agents only */ who: 'all' | 'fa' }
export const PLAYERS_UI: PlayersUi = { mode: 'value', pos: 'All', q: '', who: 'all' }
/** Pick odds what-if: NFL week -> roster ids the user picked to win that week. */
export type Forced = Record<number, number[]>

/** 'team' is your own team: this week's lineup, the roster, schedule and scouting */
export type Section = 'league' | 'team' | 'trade' | 'players' | 'picks' | 'draft' | 'games'
/** the tabs of your own team's page */
export type MyTeamTab = 'lineup' | 'roster' | 'schedule'
/** the tabs of Me: what is yours across every league */
export type MeTab = 'portfolio' | 'notes' | 'scouting'
export type Page = { kind: 'player'; id: string; name: string } | { kind: 'team'; rid: number; name: string } | { kind: 'settings' } | { kind: 'chat' } | { kind: 'me' }
type Toast = { msg: string; action?: { label: string; onClick: () => void } }

type Runs<T> = Record<string, Run<T>>
const TOAST_MS = 2800
/** how often the inbox is read for the sidebar's unread count */
const CHAT_IDLE_MS = 3 * 60 * 1000

type App = {
  /** your settings, or while a guest is open the guest's view of them (their userId, none of your per-league choices) */
  settings: Settings
  setSettings: (patch: Partial<Settings>) => Promise<void>
  /** settings main already saved (Sleeper connected or dropped) */
  settingsSaved: (s: Settings) => void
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
  /** re-read the open league's rosters without blanking the screen (the window coming back to the front) */
  refreshLeague: () => Promise<void>
  hide: boolean
  bb: Run<BBResult>
  /** the latest baseline (no what-ifs), for pricing picks */
  bbBase: Run<BBResult>
  runBB: (opts?: PickOddsOpts) => void
  pw: Run<PWOPRResult>
  runPW: () => void
  sheet: RanksFileInfo | null
  sheetError: string | null
  chooseSheet: () => Promise<void>
  /** keep the sheet current from a Google Sheets link; null stops. The error, or null if it worked. */
  setSheetLink: (link: string | null) => Promise<string | null>
  resync: () => Promise<void>
  /** changes whenever the workbook, injury overrides or any roster change: screens reload on it */
  dataVersion: string
  trade: TradeState
  setTrade: (f: (t: TradeState) => TradeState) => void
  playersUi: PlayersUi
  setPlayersUi: (f: (u: PlayersUi) => PlayersUi) => void
  forced: Forced
  setForced: (f: Forced) => void
  section: Section
  page: Page | null
  go: (s: Section) => void
  /** the tab My team is showing */
  myTeamTab: MyTeamTab
  setMyTeamTab: (t: MyTeamTab) => void
  /** My team, on this week's lineup */
  openLineup: () => void
  /** is this player on his own team's Sleeper trade block */
  onBlock: (playerId: string) => boolean
  /** list one of your players on Sleeper's trade block, or take him off. The error, or null if it worked. */
  setBlock: (playerId: string, on: boolean) => Promise<string | null>
  openPlayer: (id: string, name: string) => void
  /** the NFL game open on Games (null: the week's list), and opening one from anywhere */
  gameId: string | null
  setGameId: (id: string | null) => void
  openGame: (id: string) => void
  openTeam: (rid: number, name: string) => void
  openSettings: () => void
  /** Me: your portfolio, notes and own scouting, across every league */
  openMe: (tab?: MeTab) => void
  meTab: MeTab
  setMeTab: (t: MeTab) => void
  /** Messages: every DM and league chat. `key` opens that chat. */
  openChat: (key?: string) => void
  chat: {
    inbox: ChatInbox | null
    error: string | null
    /** chats with something new to you */
    unread: number
    /** the chat on screen, by key */
    open: string | null
    setOpen: (key: string | null) => void
    reload: () => Promise<void>
    /** you've seen this chat up to this message, in Monte only */
    markSeen: (key: string, messageId: string) => void
  }
  back: () => void
  /** the scroll container, so navigation can start a page at the top */
  scrollRef: React.RefObject<HTMLDivElement | null>
  toast: Toast | null
  showToast: (msg: string, action?: Toast['action']) => void
  hideToast: () => void
  /** Your asset goes to Give; anyone else's goes to Get with their team as partner. */
  addToTrade: (assetId: string, owner: number) => void
  tradeWith: (owner: number) => void
  switchUser: () => Promise<void>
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

const Ctx = createContext<App | null>(null)

export function useApp(): App {
  const a = useContext(Ctx)
  if (!a) throw new Error('useApp outside AppProvider')
  return a
}

export function AppProvider({ settings: saved, setSettingsState, children }: { settings: Settings; setSettingsState: (s: Settings) => void; children: ReactNode }) {
  const [guest, setGuest] = useState<Guest | null>(null)
  const [guestLocal, setGuestLocal] = useState<GuestLocal>({})
  const settings = useMemo(() => guestView(saved, guest, guestLocal), [saved, guest, guestLocal])
  // Main refuses Sleeper writes while a guest is open; this also clears it after a reload.
  useEffect(() => void window.monte.setGuest(!!guest), [guest])
  const [leagues, setLeagues] = useState<LeagueSummary[]>([])
  const [leagueError, setLeagueError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [rawContext, setContext] = useState<LeagueContext | null>(null)
  const [contextError, setContextError] = useState<string | null>(null)
  const [bbRuns, setBB] = useState<Runs<BBResult>>({})
  const [pwRuns, setPW] = useState<Runs<PWOPRResult>>({})
  const [sheet, setSheet] = useState<RanksFileInfo | null>(null)
  const [sheetError, setSheetError] = useState<string | null>(null)
  const [trade, setTradeState] = useState<TradeState>(EMPTY_TRADE)
  const [playersUi, setPlayersUiState] = useState<PlayersUi>(PLAYERS_UI)
  const [forced, setForced] = useState<Forced>({})
  const [section, setSection] = useState<Section>('team')
  const [gameId, setGameId] = useState<string | null>(null)
  const [stack, setStack] = useState<Page[]>([])
  const [chatInbox, setChatInbox] = useState<ChatInbox | null>(null)
  const [chatError, setChatError] = useState<string | null>(null)
  const [chatOpen, setChatOpen] = useState<string | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  /** latest pick-odds request per league: a slow run must not overwrite a newer one */
  const bbSeq = useRef<Record<string, number>>({})
  /** when the open league's rosters were last asked for */
  const lastRead = useRef(0)

  useEffect(() => {
    void window.monte.ranksFileInfo().then(r => (r.ok ? setSheet(r.value) : setSheetError(r.error)))
    return window.monte.onRanksFileChanged(info => {
      setSheet(info)
      setSheetError(info ? null : 'The file moved or could not be read.')
    })
  }, [])

  // A new-offer notification was clicked: League opens on This week, which lists it.
  useEffect(
    () =>
      window.monte.onOpenLeague(leagueId => {
        setSelected(leagueId)
        setSection('league')
        setStack([])
      }),
    [],
  )

  // While a guest is open, their per-league choices stay in memory and only the rest is saved.
  const guestRef = useRef(guest)
  guestRef.current = guest
  const setSettings = useCallback(
    async (patch: Partial<Settings>) => {
      if (!guestRef.current) return setSettingsState(await window.monte.setSettings(patch))
      const { local, saved } = splitGuestPatch(patch)
      if (Object.keys(local).length) setGuestLocal(l => ({ ...l, ...local }))
      if (Object.keys(saved).length) setSettingsState(await window.monte.setSettings(saved))
    },
    [setSettingsState],
  )

  const loadLeagues = useCallback(() => {
    if (!settings.userId) return
    setLeagueError(null)
    void window.monte.listLeagues(settings.userId).then(r => {
      if (!r.ok) return setLeagueError(r.error)
      setLeagues(r.value)
      const hidden = new Set(settings.hiddenLeagues ?? [])
      const shown = r.value.filter(l => !hidden.has(l.league_id))
      const keep = shown.find(l => l.league_id === settings.lastLeagueId)
      // A guest opened from a league link starts there, even one from an earlier season.
      const linked = guestRef.current?.leagueId
      setSelected(s => s ?? (linked && !keep ? linked : (keep ?? shown[0] ?? r.value[0])?.league_id) ?? null)
    })
  }, [settings.userId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(loadLeagues, [loadLeagues])

  const loadContext = useCallback(() => {
    if (!selected || !settings.userId) return
    setContext(null)
    setContextError(null)
    setTradeState(EMPTY_TRADE)
    setForced({})
    // a team page belongs to the league it was opened in
    setStack(s => s.filter(p => p.kind !== 'team'))
    lastRead.current = Date.now()
    void window.monte.leagueContext(selected, settings.userId).then(r => (r.ok ? setContext(r.value) : setContextError(r.error)))
  }, [selected, settings.userId])
  useEffect(() => {
    if (selected) void setSettings({ lastLeagueId: selected })
    loadContext()
  }, [loadContext, selected])

  // Trades and waiver claims land in Sleeper, not here: re-read the rosters quietly when the window
  // comes back to the front (at most every 30s) and every 5 minutes while it's in view. Screens
  // keep what they show until the new rosters arrive, and reload only if someone's roster changed.
  const refreshLeague = useCallback(async () => {
    if (!selected || !settings.userId) return
    lastRead.current = Date.now()
    const r = await window.monte.leagueContext(selected, settings.userId)
    if (r.ok) setContext(c => (c && c.league.league_id === r.value.league.league_id ? r.value : c))
  }, [selected, settings.userId])
  useEffect(() => {
    // Ten seconds: about what an add in Sleeper takes before coming back here.
    const onFocus = () => Date.now() - lastRead.current > 10_000 && void refreshLeague()
    const timer = window.setInterval(() => document.visibilityState === 'visible' && Date.now() - lastRead.current > 5 * 60_000 && void refreshLeague(), 60_000)
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.clearInterval(timer)
    }
  }, [refreshLeague])

  const runBBFor = useCallback(async (leagueId: string, opts: PickOddsOpts) => {
    const seq = (bbSeq.current[leagueId] ?? 0) + 1
    bbSeq.current[leagueId] = seq
    setBB(m => ({ ...m, [leagueId]: { ...m[leagueId], busy: true, error: undefined } }))
    const r = await window.monte.runPickOdds(leagueId, opts)
    if (bbSeq.current[leagueId] !== seq) return
    // A run with no what-if results is the baseline that what-if runs are compared against.
    const baseline = r.ok && !Object.values(opts.forced ?? {}).some(w => w.length)
    setBB(m => ({ ...m, [leagueId]: r.ok ? { result: r.value, base: baseline ? r.value : m[leagueId]?.base } : { ...m[leagueId], busy: false, error: r.error } }))
  }, [])
  const runPWFor = useCallback(async (leagueId: string) => {
    setPW(m => ({ ...m, [leagueId]: { ...m[leagueId], busy: true, error: undefined } }))
    const r = await window.monte.runPwopr(leagueId)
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
      const r = await window.monte.scout(id)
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
  const scoutLeague = settings.scoutLeague !== false
  const scoutLeagueId = rawContext?.league.league_id
  useEffect(() => {
    if (!scoutLeague || !rawContext) return
    for (const r of rawContext.rosters) if (r.roster_id !== rawContext.myRosterId) wantScout(r.owner_id)
  }, [scoutLeague, scoutLeagueId]) // eslint-disable-line react-hooks/exhaustive-deps

  const hide = !!settings.hideNames
  const id = rawContext?.league.league_id ?? null
  const context = useMemo(() => (rawContext && hide ? anonContext(rawContext) : rawContext), [rawContext, hide])
  // League names identify people too, so Hide names numbers them in the user's Sleeper order.
  const hiddenKey = (settings.hiddenLeagues ?? []).join(',')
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
    const hidden = settings.hiddenLeagues ?? []
    if (hidden.includes(lid)) return void setSettings({ hiddenLeagues: hidden.filter(x => x !== lid) })
    if (shownLeagues.length <= 1) return
    void setSettings({ hiddenLeagues: [...hidden, lid] })
  }
  const bb = useMemo<Run<BBResult>>(() => {
    const r = (id && bbRuns[id]) || {}
    return hide ? { ...anonBB(r), base: r.base && anonBB({ result: r.base }).result } : r
  }, [bbRuns, id, hide])
  // League and Trade price picks off the real odds, not whatever what-if Pick odds last ran.
  const bbBase = useMemo(() => (bb.base ? { ...bb, result: bb.base } : bb), [bb])
  const pw = (id && pwRuns[id]) || {}

  const injSig = (settings.injuries ?? []).map(i => `${i.id}:${i.returnWeek ?? 'S'}`).join(',')
  const rosters = useMemo(() => (rawContext ? rosterSig(rawContext.rosters) : ''), [rawContext])
  const dataVersion = `${sheet ? `${sheet.path}|${sheet.modifiedAt}|${sheet.syncedAt}` : ''}|${injSig}|${rosters}|${(rawContext?.spots?.taxi ?? []).join(',')}`
  // Overrides change who can play, so every cached sim is stale.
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
    if (bbRuns[id]?.base) void runBBFor(id, { sims: settings.sims, strengthCV: settings.strengthCV, seed: settings.seed, model: settings.model, cached: true })
  }, [id, rosters]) // eslint-disable-line react-hooks/exhaustive-deps

  // Messages: read on start and every few minutes for the sidebar's count; the Messages page asks
  // more often while it's open. Your own only, so not for a guest, and only with a Sleeper session.
  const connected = !!saved.sleeperLink && !guest
  const reloadChat = useCallback(async () => {
    const r = await window.monte.chatInbox()
    if (r.ok) {
      setChatInbox(r.value)
      setChatError(null)
    } else {
      setChatError(r.error)
      if (r.needsConnect) {
        setChatInbox(null)
        setSettingsState(await window.monte.getSettings())
      }
    }
  }, [setSettingsState])
  useEffect(() => {
    if (!connected) {
      setChatInbox(null)
      setChatError(null)
      return
    }
    void reloadChat()
    const t = window.setInterval(() => void reloadChat(), CHAT_IDLE_MS)
    return () => window.clearInterval(t)
  }, [connected, reloadChat])
  // The background check found new messages, or one of its notifications was clicked (`open`).
  useEffect(
    () =>
      window.monte.onChatNews(open => {
        void reloadChat()
        // settings carry what's been announced and seen; main just saved them
        void window.monte.getSettings().then(setSettingsState)
        if (!open) return
        setChatOpen(open)
        setStack(s => (s[s.length - 1]?.kind === 'chat' ? s : [...s.filter(p => p.kind !== 'chat'), { kind: 'chat' }]))
      }),
    [reloadChat, setSettingsState],
  )
  const chatSeen = saved.chatSeen
  const chatUnread = useMemo(() => (chatInbox?.threads ?? []).filter(t => unreadCount(t, chatSeen) > 0).length, [chatInbox, chatSeen])
  const seenRef = useRef(chatSeen)
  seenRef.current = chatSeen
  const markSeen = useCallback(
    (key: string, messageId: string) => {
      const at = seenRef.current?.[key]
      if (at && !snowflakeAfter(messageId, at)) return
      seenRef.current = { ...seenRef.current, [key]: messageId }
      void window.monte.setSettings({ chatSeen: seenRef.current }).then(setSettingsState)
    },
    [setSettingsState],
  )

  const top = () => scrollRef.current?.scrollTo(0, 0)
  const [myTeamTab, setMyTeamTab] = useState<MyTeamTab>('lineup')
  const [meTab, setMeTab] = useState<MeTab>('portfolio')
  const go = (s: Section) => {
    setSection(s)
    setStack([])
    top()
  }
  const showToast = useCallback((msg: string, action?: Toast['action']) => {
    window.clearTimeout(toastTimer.current)
    setToast({ msg, action })
    toastTimer.current = window.setTimeout(() => setToast(null), TOAST_MS)
  }, [])
  useEffect(() => () => window.clearTimeout(toastTimer.current), [])
  const myRid = rawContext?.myRosterId ?? null

  const value: App = {
    settings,
    setSettings,
    settingsSaved: setSettingsState,
    leagues: shownLeagues,
    allLeagues,
    toggleLeagueHidden,
    leagueError,
    loadLeagues,
    selected,
    selectLeague: lid => setSelected(lid),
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
    runBB: opts => id && void runBBFor(id, opts ?? { sims: settings.sims, strengthCV: settings.strengthCV, seed: settings.seed, model: settings.model, cached: true }),
    pw,
    runPW: () => id && void runPWFor(id),
    sheet,
    sheetError,
    async chooseSheet() {
      const r = await window.monte.chooseRanksFile()
      if (!r.ok) return setSheetError(r.error)
      if (r.value) {
        setSheet(r.value)
        setSheetError(null)
        setSettingsState(await window.monte.getSettings())
      }
    },
    async setSheetLink(link) {
      const r = await window.monte.setSheetLink(link)
      if (!r.ok) return r.error
      setSheet(r.value)
      setSheetError(null)
      setSettingsState(await window.monte.getSettings())
      return null
    },
    async resync() {
      const r = await window.monte.ranksFileInfo()
      if (r.ok) {
        setSheet(r.value)
        setSheetError(null)
      } else setSheetError(r.error)
    },
    dataVersion,
    trade,
    setTrade: f => setTradeState(f),
    playersUi,
    setPlayersUi: f => setPlayersUiState(f),
    forced,
    setForced,
    section,
    page: stack[stack.length - 1] ?? null,
    go,
    myTeamTab,
    setMyTeamTab,
    openLineup() {
      setMyTeamTab('lineup')
      go('team')
    },
    onBlock: pid => !!rawContext?.block?.includes(pid),
    async setBlock(pid, on) {
      if (!id) return 'No league is open.'
      const r = await window.monte.setTradeBlock({ leagueId: id, playerId: pid, on })
      if (!r.ok) {
        // a refused token was dropped in main; keep the app's settings in step
        if (r.needsConnect) setSettingsState(await window.monte.getSettings())
        return r.error
      }
      setContext(c => (c && c.league.league_id === id ? { ...c, block: [...(c.block ?? []).filter(x => x !== pid), ...(r.value.on ? [pid] : [])] } : c))
      return null
    },
    gameId,
    setGameId,
    openGame(id) {
      setGameId(id)
      setSection('games')
      setStack([])
      top()
    },
    openPlayer(pid, name) {
      setStack(s => [...s.filter(p => !(p.kind === 'player' && p.id === pid)), { kind: 'player', id: pid, name }])
      top()
    },
    openTeam(rid, name) {
      // Your own team is a section, not a pushed page.
      if (rid === myRid) {
        setMyTeamTab('roster')
        return go('team')
      }
      setStack(s => [...s.filter(p => !(p.kind === 'team' && p.rid === rid)), { kind: 'team', rid, name }])
      top()
    },
    openChat(key) {
      if (key) setChatOpen(key)
      setStack(s => (s[s.length - 1]?.kind === 'chat' ? s : [...s.filter(p => p.kind !== 'chat'), { kind: 'chat' }]))
    },
    chat: { inbox: chatInbox, error: chatError, unread: chatUnread, open: chatOpen, setOpen: setChatOpen, reload: reloadChat, markSeen },
    openSettings() {
      setStack(s => (s[s.length - 1]?.kind === 'settings' ? s : [...s, { kind: 'settings' }]))
      top()
    },
    openMe(tab) {
      if (tab) setMeTab(tab)
      setStack(s => (s[s.length - 1]?.kind === 'me' ? s : [...s.filter(p => p.kind !== 'me'), { kind: 'me' }]))
      top()
    },
    meTab,
    setMeTab,
    back() {
      setStack(s => s.slice(0, -1))
      top()
    },
    scrollRef,
    toast,
    showToast,
    hideToast: () => {
      window.clearTimeout(toastTimer.current)
      setToast(null)
    },
    addToTrade(assetId, owner) {
      if (owner === myRid) setTradeState(t => (t.give.includes(assetId) ? t : { ...t, give: [...t.give, assetId] }))
      else setTradeState(t => (t.partner !== owner ? { ...t, partner: owner, get: [assetId] } : t.get.includes(assetId) ? t : { ...t, get: [...t.get, assetId] }))
    },
    tradeWith(owner) {
      setTradeState(t => ({ ...t, partner: owner, get: t.partner === owner ? t.get : [] }))
      go('trade')
    },
    scouts,
    scoutLeft,
    wantScout,
    guest,
    openGuest(g) {
      // Looking yourself up is just your own leagues.
      if (g.userId === saved.userId) return value.exitGuest()
      void window.monte.setSettings({ recentGuests: rememberGuest(saved.recentGuests, g) }).then(setSettingsState)
      setStack([])
      setSection('league')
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
      setLeagues([])
      setSelected(null)
      setContext(null)
      setStack([])
      setSection('league')
      setGuestLocal({})
      setGuest(null)
    },
    async switchUser() {
      setLeagues([])
      setSelected(null)
      setContext(null)
      setBB({})
      setPW({})
      setStack([])
      // the Sleeper session belongs to the old account
      if (settings.sleeperLink) await window.monte.disconnectSleeper()
      setSettingsState(await window.monte.setSettings({ userId: undefined, username: undefined, displayName: undefined }))
    },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
