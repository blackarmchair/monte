// League's Matchups and Trades tabs, phone-sized. Matchups: this week's pairs, yours first and open,
// each team on its own row with Monte's win chance under them; tap for the starters slot by slot.
// Trades: your open offers when Sleeper is connected, then the league's completed trades this
// season, newest first, each side stacked ("You get" first).
import { useFocusEffect, router } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { leagueRadar, radarInbox } from '@monte/core/scout/radar'
import { AppState, Linking, Pressable, View } from 'react-native'
import { connectionItems, irItems, lineupItems, lowestNote, offerItems, orderInbox, waiverItems, type InboxAction, type InboxItem } from '@monte/core/inbox'
import { isFinal, winLabel, hasKickedOff, matchupPollMs, pickSub, type LeagueTrades, type LeagueWeek, type MatchPlayer, type MatchSide, type TradeTx } from '@monte/core/leagueWeek'
import { endsIn, endsTone, lapsed, offerRole, pickAssetId } from '@monte/core/offers'
import { dismissLineup, lineupDismissed, markLabel, resolveTrade, TRADE_MARKS, tradeMarks, unresolveTrade, type TradeMark } from '@monte/core/dismiss'
import { bidProblem } from '@monte/core/sleeperWaivers'
import { moveDrop, moveTitle, type WaiverDesk, type WaiverMove } from '@monte/core/waivers'
import { teamLabel } from '@monte/core/names'
import { basisLabel, compareBases, matchupBasis } from '@monte/core/projBasis'
import type { Result, StartSitData } from '@monte/core/types'
import type { RuleSection } from '@monte/core/leagueRules'
import { useAppUpdate } from '@/lib/appUpdate'
import { monte } from '@/lib/monte'
import { useRefreshable } from '@/lib/refresh'
import { useApp } from '@/lib/store'
import { useTrade } from '@/lib/trade'
import { Btn, Card, ErrorBox, Field, Fold, GradCard, Headshot, HeatChip, Hero, Loading, Notice, ORD, Row, Section, Seg, signed, Stack2, StatTile, T, Tag, TeamAvatar } from '@/ui/kit'
import { useOverlay } from '@/ui/overlay'
import { nflColor, R, rankHeat, ring, teamColor, useTheme } from '@/ui/theme'
import { BasisLine, ProjCompare } from './ProjCompare'
import { LeagueNoteCard } from './Notes'
import { gradeText, gradeTrade, managerRecords, recordLine, recordRead, type Graded } from '@monte/core/tradeGrade'
import { normCdf, WIN_SD } from '@monte/core/startSitLogic'

/** Load once per league, with a manual refresh. */
function useLoad<T>(fetcher: (leagueId: string) => Promise<Result<T>>) {
  const { context } = useApp()
  const leagueId = context?.league.league_id
  const [res, setRes] = useState<Result<T> | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => {
    if (!leagueId) return
    setBusy(true)
    void fetcher(leagueId).then(r => {
      setRes(r)
      setBusy(false)
    })
  }
  // A quiet re-read for polling: no spinner, and a failure keeps what's on screen.
  const current = useRef(leagueId)
  useEffect(() => {
    current.current = leagueId
  }, [leagueId])
  const refresh = () => {
    if (!leagueId) return
    void fetcher(leagueId).then(r => {
      if (r.ok && current.current === leagueId) setRes(r)
    })
  }
  useEffect(load, [leagueId]) // eslint-disable-line react-hooks/exhaustive-deps
  // Pulled down: read again, and show what comes back, error or not.
  useRefreshable(async () => {
    if (!leagueId) return
    const r = await fetcher(leagueId)
    if (current.current === leagueId) setRes(r)
  })
  return { res, busy, load, refresh }
}

function Head({ title, busy, onRefresh }: { title: string; busy: boolean; onRefresh: () => void }) {
  return (
    <Section
      title={title}
      right={
        <T v="smallSemi" c="acc" onPress={busy ? undefined : onRefresh}>
          {busy ? 'Refreshing…' : 'Refresh'}
        </T>
      }
    />
  )
}

const SHEET_NEEDED: Result<StartSitData> = { ok: false, error: 'Add your rankings sheet to check your lineup.' }
/** Sheet ranks run about this deep, for colouring a rank chip. */
const RANK_SPAN = 350
const shortDate = (ms: number) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' })

/** What needs you this week in this league: the top thing first, then the rest, then waivers. */
export function ThisWeek({ onTrades }: { onTrades: () => void }) {
  const t = useTheme()
  const { context, sheet, settings, setSettings, openPlayer, openLineup, guest, scouts, refreshLeague } = useApp()
  // What league-mates just did in their other leagues that bears on this one.
  const radar = useMemo(() => (context ? radarInbox(leagueRadar(context, scouts)) : []), [context, scouts])
  const { showToast } = useOverlay()
  const x = useTrade()
  const update = useAppUpdate()
  const [irBusy, setIrBusy] = useState<string | null>(null)
  const me = context?.myRosterId ?? null
  const trades = useLoad(id => monte.leagueTrades(id))
  const lineup = useLoad(id => (sheet && settings?.userId ? monte.startSit(id, settings.userId) : Promise.resolve(SHEET_NEEDED)))
  const waivers = useLoad(id => monte.waiverDesk(id, settings?.userId ?? ''))
  const desk = waivers.res?.ok ? waivers.res.value : null
  const lt = trades.res?.ok ? trades.res.value : null
  const leagueId = context?.league.league_id
  const marks = tradeMarks(settings ?? {}, leagueId)
  // An offer past its end time isn't waiting on you any more, even while Sleeper still lists it.
  const received = (lt?.pending ?? []).filter(tx => offerRole(tx, me) === 'received' && !lapsed(tx))
  const resolvedCount = received.filter(tx => marks.has(tx.id)).length
  const offers = offerItems(received.filter(tx => !marks.has(tx.id)).map(tx => ({ tx, from: x.teamName(tx.creator) || 'Another team', verdict: x.readOffer(tx).label })))
  const ssWeek = lineup.res?.ok ? lineup.res.value.week : undefined
  const waved = lineupDismissed(settings ?? {}, leagueId, ssWeek)
  const fixes = lineup.res?.ok ? lineupItems(lineup.res.value, undefined, new Set(waved.map(d => d.key))) : []
  const ir = irItems(desk?.ir ?? null)
  const items = orderInbox([
    ...ir.filter(i => i.id.startsWith('ir-off')),
    ...offers,
    ...fixes,
    ...ir.filter(i => !i.id.startsWith('ir-off')),
    ...(guest ? [] : connectionItems(settings?.sleeperLink, lt?.pendingNote ?? null)),
    ...radar,
    ...(update ? [{ id: 'app-update', tone: 'note' as const, title: `Monte ${update.version} is ready`, detail: 'Download it from Settings', action: { kind: 'settings' as const } }] : []),
  ])
  const acts = items.filter(i => i.tone === 'act')
  const notes = items.filter(i => i.tone === 'note')
  const worth = x.d ? waiverItems(x.d.freeAgents, x.mine, x.d.ranks, desk?.likelyOnWaivers) : []
  const [top, ...rest] = acts
  const loading = !trades.res || !lineup.res
  const mine = context?.rosters.find(r => r.roster_id === me)
  const kicker = [context && context.week > 0 ? `Week ${context.week}` : null, mine ? `${mine.wins}-${mine.losses}` : null].filter(Boolean).join(' · ')
  const fixCount = fixes.filter(i => i.tone === 'act').length
  const summary = [offers.length ? `${offers.length} offer${offers.length === 1 ? '' : 's'} to answer` : '', fixCount ? `${fixCount} lineup fix${fixCount === 1 ? '' : 'es'}` : ''].filter(Boolean).join(' · ')
  const run = (a: InboxAction) => {
    if (a.kind === 'trades') onTrades()
    else if (a.kind === 'lineup') openLineup()
    // Only unrostered suggestions land here, so open where he can be claimed.
    else if (a.kind === 'player') openPlayer(a.id, a.name)
    else if (a.kind === 'ir') void moveIr(a)
    else router.navigate('/settings')
  }
  const moveIr = async (a: Extract<InboxAction, { kind: 'ir' }>) => {
    const leagueId = context?.league.league_id
    if (!leagueId || me == null || irBusy) return
    setIrBusy(a.id)
    const r = await monte.moveIr({ leagueId, rosterId: me, playerId: a.id, to: a.to })
    setIrBusy(null)
    if (!r.ok) {
      showToast(r.error)
      if (r.needsConnect) void setSettings({ sleeperLink: undefined })
      return
    }
    showToast(r.value.mismatch ?? `${a.name} ${a.to === 'ir' ? 'moved to IR' : 'moved off IR'}`)
    waivers.load()
    lineup.load()
    void refreshLeague()
  }
  const ctaOf = (i: InboxItem) => (i.action.kind === 'ir' && irBusy === i.action.id ? 'Moving…' : i.cta ?? 'Open')
  // Waved off here, it's still on My team's lineup (Dismissed) or Trades (Resolved) to bring back.
  const dismiss = (i: InboxItem) => {
    const d = i.dismiss
    if (!d || !leagueId || !settings) return
    if (d.kind === 'trade') {
      void setSettings({ resolvedTrades: resolveTrade(settings, leagueId, d.txId, 'dismissed') })
      return showToast('Offer dismissed. It’s under Resolved on Trades.')
    }
    if (ssWeek == null) return
    void setSettings({ dismissedLineup: dismissLineup(settings, d.keys.map(k => ({ leagueId, week: ssWeek, ...k }))) })
    showToast('Dismissed. It’s under Dismissed on My team.')
  }
  const refreshAll = () => {
    trades.load()
    lineup.load()
    waivers.load()
  }
  const busy = trades.busy || lineup.busy || waivers.busy
  return (
    <View style={{ gap: 18 }}>
      <Hero>
        <Row style={{ justifyContent: 'space-between' }}>
          <T v="small" c="mute">
            {kicker}
          </T>
          <T v="smallSemi" c="acc" onPress={busy ? undefined : refreshAll}>
            {busy ? 'Refreshing…' : 'Refresh'}
          </T>
        </Row>
        <T v="head" size={26}>
          {loading ? 'Checking your league…' : acts.length ? `${acts.length} thing${acts.length === 1 ? ' needs' : 's need'} you this week.` : "You're all set this week."}
        </T>
        {!loading && <T c="ink2">{summary || 'No offers waiting and no lineup fixes.'}</T>}
      </Hero>
      {top && (
        <View style={{ gap: 12, padding: 18, borderRadius: R.hero, backgroundColor: t.accTint }}>
          <T v="bold" size={18}>
            {top.lead ?? top.title}
          </T>
          <Row gap={16}>
            <Btn kind="primary" label={ctaOf(top)} disabled={!!irBusy} onPress={() => run(top.action)} />
            {top.dismiss && (
              <T v="smallSemi" c="acc" onPress={() => dismiss(top)}>
                Dismiss
              </T>
            )}
          </Row>
        </View>
      )}
      <LeagueNoteCard />
      {trades.res && !trades.res.ok && <ErrorBox message={trades.res.error} onRetry={trades.load} />}
      {lineup.res && !lineup.res.ok && <Notice tone="mute" message={`Lineup check unavailable: ${lineup.res.error}`} />}
      {waivers.res && !waivers.res.ok && <Notice tone="mute" message={`Waivers unavailable: ${waivers.res.error}`} />}
      {notes.map(n => (
        <Pressable key={n.id} onPress={() => run(n.action)} accessibilityRole="button">
          <Notice message={n.detail ? `${n.title}. ${n.detail}.` : n.title} />
        </Pressable>
      ))}
      {rest.length > 0 && (
        <View style={{ gap: 8 }}>
          <Section title="Also needs you" />
          {rest.map(i => (
            <WeekCard
              key={i.id}
              item={i}
              onPress={() => (i.action.kind === 'ir' ? openPlayer(i.action.id, i.action.name) : run(i.action))}
              button={
                i.action.kind === 'ir' ? (
                  <Btn size="sm" label={ctaOf(i)} disabled={!!irBusy} onPress={() => run(i.action)} />
                ) : i.dismiss ? (
                  <Btn size="sm" label="Dismiss" onPress={() => dismiss(i)} />
                ) : null
              }
            />
          ))}
        </View>
      )}
      {(waved.length > 0 || resolvedCount > 0) && (
        <View style={{ gap: 6 }}>
          {waved.length > 0 && (
            <T v="small" c="mute" onPress={() => openLineup()}>
              {waved.length} lineup suggestion{waved.length === 1 ? '' : 's'} dismissed ›
            </T>
          )}
          {resolvedCount > 0 && (
            <T v="small" c="mute" onPress={onTrades}>
              {resolvedCount} offer{resolvedCount === 1 ? '' : 's'} resolved by hand ›
            </T>
          )}
        </View>
      )}
      {worth.length > 0 && x.d && (
        <View style={{ gap: 8 }}>
          <Section title="Worth a look" />
          <T v="small" c="ink2">
            Unrostered. {lowestNote(x.mine, x.d.ranks)}
          </T>
          {worth.map(i => (
            <WeekCard key={i.id} item={i} onPress={() => run(i.action)} />
          ))}
        </View>
      )}
      {desk && <WaiverBlock desk={desk} onChanged={waivers.load} />}
    </View>
  )
}

/** One thing on This week, on the same tinted card as the rest of the app. */
function WeekCard({ item, onPress, button }: { item: InboxItem; onPress: () => void; button?: ReactNode }) {
  const t = useTheme()
  const f = item.face
  const color = f?.kind === 'player' ? nflColor(t, f.team) : f?.kind === 'team' ? teamColor(f.rid) : null
  return (
    <GradCard color={color} minHeight={66} onPress={onPress} accessibilityLabel={item.title}>
      {f?.kind === 'player' && <Headshot id={f.id} name={f.name} size={42} />}
      {f?.kind === 'team' && <TeamAvatar rid={f.rid} name={f.name} size={42} />}
      <Stack2 title={item.title} sub={item.detail} size={15} right={item.tag && <Tag label={item.tag.label} tone={item.tag.tone} />} />
      {item.rank != null && <HeatChip label={`#${item.rank}`} colors={rankHeat(t, item.rank, RANK_SPAN)} />}
      {button}
    </GradCard>
  )
}

const MOVE_FACE = 38
const MOVE_FACE_OVERLAP = 10
const MOVE_FACE_RING = 2

/** A move's team, with the player it's about overlapping on top. */
function MoveFaces({ move, teamName }: { move: WaiverMove; teamName: string }) {
  const t = useTheme()
  const player = move.adds[0] ?? move.drops[0]
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {move.rosterId != null && <TeamAvatar rid={move.rosterId} name={teamName} size={MOVE_FACE} />}
      {player && (
        <View style={{ marginLeft: move.rosterId != null ? -MOVE_FACE_OVERLAP : 0, padding: MOVE_FACE_RING, borderRadius: MOVE_FACE, backgroundColor: t.card }}>
          <Headshot id={player.id} name={player.name} size={MOVE_FACE} />
        </View>
      )}
    </View>
  )
}

/** The league's waivers at a glance, with your pending claims to change or cancel. */
function WaiverBlock({ desk, onChanged }: { desk: WaiverDesk; onChanged: () => void }) {
  const t = useTheme()
  const { openPlayer } = useApp()
  const x = useTrade()
  const neutral = { bg: t.surf2, fg: t.ink }
  const bidOf = (m: WaiverMove) => (m.kind === 'free_agent' ? 'FA' : desk.faab ? `$${m.bid}` : 'Claim')
  const moveCard = (m: WaiverMove) => {
    const who = m.adds[0] ?? m.drops[0]
    return (
      <GradCard key={m.id} color={m.rosterId != null ? teamColor(m.rosterId) : null} minHeight={58} onPress={who ? () => openPlayer(who.id, who.name) : undefined} accessibilityLabel={moveTitle(m)}>
        <MoveFaces move={m} teamName={m.rosterId != null ? x.teamName(m.rosterId) : ''} />
        <Stack2 title={moveTitle(m)} sub={[m.rosterId != null ? x.teamName(m.rosterId) : '', moveDrop(m), shortDate(m.at)].filter(Boolean).join(' · ')} size={15} />
        <HeatChip label={bidOf(m)} colors={neutral} height={30} size={14} minWidth={48} />
      </GradCard>
    )
  }
  return (
    <View style={{ gap: 8 }}>
      <Section title="Waivers" />
      <Row gap={8} style={{ alignItems: 'stretch' }}>
        {desk.faab ? <StatTile k="FAAB left" v={`$${desk.faab.left}`} sub={`of $${desk.faab.budget}`} size={22} /> : <StatTile k="Your priority" v={desk.priority != null ? `#${desk.priority}` : '—'} sub="waiver order" size={22} />}
        <StatTile k="Median bid" v={desk.bids ? `$${desk.bids.median}` : '—'} sub={desk.bids ? `high $${desk.bids.high}` : 'none paid'} size={22} />
        <StatTile k="Last run" v={desk.lastRun ? shortDate(desk.lastRun) : '—'} sub={desk.cadence} size={22} />
      </Row>
      {!!desk.pendingNote && <Notice message={desk.pendingNote} />}
      {desk.pending && (
        <View style={{ gap: 8, paddingTop: 8 }}>
          <T v="label">Your claims</T>
          {desk.pending.length === 0 && (
            <T v="small" c="ink2">
              You have no pending claims.
            </T>
          )}
          {desk.pending.map(m => (
            <ClaimCard key={m.id} m={m} desk={desk} onChanged={onChanged} />
          ))}
        </View>
      )}
      {desk.recent.length > 0 && (
        <View style={{ gap: 8, paddingTop: 8 }}>
          <T v="label">Recent moves</T>
          {desk.recent.map(moveCard)}
          {/* The rest of the season's adds and drops, shut until asked for: Sleeper's transactions list. */}
          {(desk.earlier ?? []).length > 0 && (
            <Fold title="Earlier this season" count={desk.earlier.length}>
              {desk.earlier.map(moveCard)}
            </Fold>
          )}
        </View>
      )}
    </View>
  )
}

export function Matchups() {
  const t = useTheme()
  const { context, hide, settings, sheet } = useApp()
  const { res, busy, load, refresh } = useLoad(id => monte.leagueWeek(id))
  const me = context?.myRosterId ?? null
  // Lineup's read, fetched only when the comparison opens: it needs the sheet.
  const [cmpOpen, setCmpOpen] = useState(false)
  const [ss, setSs] = useState<Result<StartSitData> | null>(null)
  // Polling replaces `res` every minute; the comparison only goes stale with a new week or league.
  const shownWeek = res?.ok ? res.value.week : null
  useEffect(() => setSs(null), [shownWeek, context?.league.league_id])
  useRefreshable(() => setSs(null))
  useEffect(() => {
    const leagueId = context?.league.league_id
    if (!cmpOpen || ss || !sheet || !leagueId || !settings?.userId) return
    void monte.startSit(leagueId, settings.userId).then(setSs)
  }, [cmpOpen, ss, sheet, context, settings?.userId])
  const lw: LeagueWeek | null = res?.ok ? res.value : null
  const pollMs = matchupPollMs(lw)
  // Only while this screen is showing and the app is in front.
  useFocusEffect(
    useCallback(() => {
      if (!pollMs) return
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') refresh()
      }, pollMs)
      return () => clearInterval(timer)
    }, [pollMs, context?.league.league_id]), // eslint-disable-line react-hooks/exhaustive-deps
  )
  // Yours first; within each pair, yours on top.
  const pairs = useMemo(() => {
    if (!lw) return []
    return lw.matchups
      .map(m => (m.sides[1].rosterId === me ? { ...m, sides: [m.sides[1], m.sides[0]] as [MatchSide, MatchSide] } : m))
      .sort((a, b) => Number(b.sides[0].rosterId === me) - Number(a.sides[0].rosterId === me))
  }, [lw, me])
  const [open, setOpen] = useState<number | null>(null)
  const shownOpen = open ?? pairs[0]?.id ?? null
  const label = (s: MatchSide) => (hide ? teamLabel(s.rosterId) : s.team)

  return (
    <View style={{ gap: 12 }}>
      <Head title={lw ? `Week ${lw.week} ${lw.playoffs ? 'playoffs' : 'matchups'}` : 'Matchups'} busy={busy} onRefresh={load} />
      {res && !res.ok && <ErrorBox message={res.error} onRetry={load} />}
      {!res && <Loading label="Reading this week’s matchups…" />}
      {lw && pairs.length === 0 && (
        <T c="mute" size={14}>
          {lw.playoffs ? 'No playoff games this week: the bracket is done.' : 'No head-to-head matchups this week.'}
        </T>
      )}
      {pairs.map(m => {
        const [a, b] = m.sides
        const live = hasKickedOff(m.sides)
        // Both sides are done: the card is a result, with no chance or projection left to show.
        const over = isFinal(m.sides)
        const isOpen = shownOpen === m.id
        return (
          <View key={m.id} style={[{ borderRadius: R.card, backgroundColor: t.surf, overflow: 'hidden' }, a.rosterId === me && ring(t, true)]}>
            <Pressable onPress={() => setOpen(isOpen ? -1 : m.id)} style={({ pressed }) => [{ padding: 14, gap: 10 }, pressed && { opacity: 0.8 }]}>
              <SideRow s={a} name={label(a)} lead={over ? a.points >= b.points : a.winPct >= b.winPct} live={live} over={over} />
              <SideRow s={b} name={label(b)} lead={over ? b.points > a.points : b.winPct > a.winPct} live={live} over={over} />
              {!over && <WinBar a={a} b={b} />}
            </Pressable>
            {a.rosterId === me && (
              <View style={{ gap: 10, paddingHorizontal: 14, paddingBottom: 12 }}>
                <BasisLine label={basisLabel(matchupBasis(a, b))} open={cmpOpen} onToggle={() => setCmpOpen(o => !o)} other="My team" />
                {cmpOpen && (
                  <ProjCompare
                    here="matchups"
                    c={!sheet || ss ? compareBases({ me: a, opp: b, d: ss?.ok ? ss.value : null, win: x => normCdf(x / WIN_SD) }) : null}
                    note={!sheet ? 'My team needs the sheet, so only this screen’s numbers are shown.' : ss && !ss.ok ? `Couldn’t read My team: ${ss.error}` : null}
                  />
                )}
              </View>
            )}
            {isOpen && <StarterRows a={a} b={b} live={live} />}
          </View>
        )
      })}
      {lw && (
        <T v="small" c="mute">
          {pairs.every(m => isFinal(m.sides))
            ? 'Every game this week is final. Tap a matchup for its starters.'
            : 'Win % is Monte’s estimate (Sleeper doesn’t publish one): finished games count as scored, the rest as Sleeper’s projection in your league’s scoring, with a typical week’s spread around it. Tap a matchup for its starters.'}
        </T>
      )}
    </View>
  )
}

// Before kickoff the big number is the projection; once games start it's the score.
function SideRow({ s, name, lead, live, over }: { s: MatchSide; name: string; lead: boolean; live: boolean; over: boolean }) {
  const { hide } = useApp()
  const pct = `${winLabel(s.winPct)} to win`
  return (
    <Row gap={12}>
      <TeamAvatar rid={s.rosterId} name={name} size={38} src={hide ? null : s.avatar} />
      <Stack2 title={name} sub={over ? (lead ? 'Final · won' : 'Final') : live ? `on pace ${s.projected.toFixed(1)} · ${pct}` : `projected · ${pct}`} subC={lead ? 'pos' : 'mute'} size={15} titleC={over && !lead ? 'ink2' : undefined} />
      <T v="bold" size={24} num c={over && !lead ? 'mute' : 'ink'}>
        {(live ? s.points : s.projected).toFixed(1)}
      </T>
    </Row>
  )
}

function WinBar({ a, b }: { a: MatchSide; b: MatchSide }) {
  const t = useTheme()
  const pa = Math.round(a.winPct * 100)
  const lead = a.winPct >= b.winPct
  return (
    // Each side's share from its own end: the favourite's in green, the other's in the brand orange.
    <View style={{ height: 10, borderRadius: 3, overflow: 'hidden', flexDirection: 'row' }} accessibilityLabel={`${pa}% to ${100 - pa}%`}>
      <View style={{ width: `${pa}%`, backgroundColor: lead ? t.pos : t.acc }} />
      <View style={{ flex: 1, backgroundColor: lead ? t.acc : t.pos }} />
    </View>
  )
}

const STATE_LABEL: Record<MatchPlayer['state'], string> = { pre: '', live: 'Live', done: 'Final', bye: 'Bye', empty: '' }

function StarterRows({ a, b, live }: { a: MatchSide; b: MatchSide; live: boolean }) {
  const t = useTheme()
  const { openPlayer } = useApp()
  const n = Math.max(a.starters.length, b.starters.length)
  const cell = (p: MatchPlayer | undefined, right: boolean) => {
    if (!p) return <View style={{ flex: 1 }} />
    const empty = p.state === 'empty'
    const score = (
      <View style={{ alignItems: right ? 'flex-start' : 'flex-end', minWidth: 40 }}>
        {live ? (
          <>
            <T v="bold" size={14} num c={p.state === 'pre' || p.state === 'bye' ? 'mute' : 'ink'}>
              {p.state === 'pre' || p.state === 'bye' ? '–' : p.points.toFixed(1)}
            </T>
            <T v="small" c="mute" num>
              {p.state === 'bye' ? ' ' : p.proj.toFixed(1)}
            </T>
          </>
        ) : (
          <T v="bold" size={14} num c="ink2">
            {p.proj.toFixed(1)}
          </T>
        )}
      </View>
    )
    return (
      <Pressable
        disabled={empty}
        onPress={() => openPlayer(p.id, p.name)}
        style={({ pressed }) => [
          { flex: 1, minWidth: 0, flexDirection: right ? 'row-reverse' : 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 6, backgroundColor: t.bg },
          pressed && { opacity: 0.8 },
        ]}
      >
        <View style={{ flex: 1, minWidth: 0, alignItems: right ? 'flex-end' : 'flex-start' }}>
          <T v="semi" size={13} lines={1} color={empty ? t.bad : undefined}>
            {p.name}
          </T>
          <T v="small" c="mute" lines={1} size={11}>
            {[p.pos, p.team, STATE_LABEL[p.state]].filter(Boolean).join(' · ')}
          </T>
        </View>
        {score}
      </Pressable>
    )
  }
  return (
    <View style={{ gap: 5, paddingHorizontal: 10, paddingBottom: 12 }}>
      {Array.from({ length: n }, (_, i) => (
        <Row key={i} gap={5} align="stretch">
          {cell(a.starters[i], false)}
          {cell(b.starters[i], true)}
        </Row>
      ))}
    </View>
  )
}

const ago = (ms: number) => {
  const d = Math.round((Date.now() - ms) / 86400000)
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export function Trades() {
  const t = useTheme()
  const { context, settings, setSettings, openTeam } = useApp()
  const { byId, d, teamName } = useTrade()
  const [by, setBy] = useState<'trade' | 'manager'>('trade')
  const { showToast } = useOverlay()
  const { res, busy, load } = useLoad(id => monte.leagueTrades(id))
  const lt: LeagueTrades | null = res?.ok ? res.value : null
  const me = context?.myRosterId ?? null
  const leagueId = context?.league.league_id
  // Every completed trade graded on your sheet and the market (needs the sheet, so the values are in).
  const gamma = d?.gamma
  const grades = useMemo(() => (lt && gamma != null ? new Map(lt.recent.map(x => [x.id, gradeTrade(x, byId, gamma)])) : null), [lt, byId, gamma])
  const records = useMemo(() => (lt && grades ? managerRecords(lt.recent, grades) : []), [lt, grades])
  const marks = tradeMarks(settings ?? {}, leagueId)
  const mine = (lt?.pending ?? []).filter(t => me == null || t.sides.some(s => s.rosterId === me))
  const open = mine.filter(t => !marks.has(t.id) && !lapsed(t))
  const gone = mine.filter(t => !marks.has(t.id) && lapsed(t))
  // Only what Sleeper still has pending: once it completes or lapses there, the mark has done its job.
  const resolved = mine.filter(t => marks.has(t.id)).sort((a, b) => marks.get(b.id)!.at - marks.get(a.id)!.at)
  const mark = (t: TradeTx, m: TradeMark | null) => {
    if (!leagueId || !settings) return
    void setSettings({ resolvedTrades: m ? resolveTrade(settings, leagueId, t.id, m) : unresolveTrade(settings, leagueId, t.id) })
    showToast(m ? `Marked ${markLabel(m).toLowerCase()}. Nothing was sent to Sleeper.` : 'Back in your open offers')
  }
  return (
    <View style={{ gap: 20 }}>
      <Head title="Trades" busy={busy} onRefresh={load} />
      {res && !res.ok && <ErrorBox message={res.error} onRetry={load} />}
      {!res && <Loading label="Reading the league’s trades…" />}
      {lt && (
        <Block title={`Your open offers${open.length ? ` · ${open.length}` : ''}`}>
          {lt.pendingNote ? (
            <T c="mute" size={14}>
              {lt.pendingNote}
            </T>
          ) : open.length === 0 ? (
            <T c="mute" size={14}>
              No open offers.
            </T>
          ) : (
            open.map(t => <TradeCard key={t.id} t={t} onAnswered={load} onMark={m => mark(t, m)} />)
          )}
        </Block>
      )}
      {gone.length > 0 && (
        <Block title={`Expired, still listed in Sleeper · ${gone.length}`}>
          <T v="small" c="mute">
            Past their end time. Sleeper keeps listing an expired offer until it’s removed.
          </T>
          {gone.map(t => (
            <TradeCard key={t.id} t={t} onAnswered={load} onMark={m => mark(t, m)} />
          ))}
        </Block>
      )}
      {resolved.length > 0 && (
        <Block title={`Resolved by you · ${resolved.length}`}>
          <T v="small" c="mute">
            Still open in Sleeper, but settled as far as Monte is concerned. Undo puts one back.
          </T>
          {resolved.map(t => (
            <TradeCard key={t.id} t={t} marked={marks.get(t.id)!.mark} onMark={m => mark(t, m)} />
          ))}
        </Block>
      )}
      {lt && (
        <Block title={`Completed this season${lt.recent.length ? ` · ${lt.recent.length}` : ''}`}>
          {lt.recent.length === 0 ? (
            <T c="mute" size={14}>
              No trades yet this season.
            </T>
          ) : (
            <>
              {grades && (
                <>
                  <Seg fill value={by} onChange={setBy} options={[{ value: 'trade', label: 'By trade' }, { value: 'manager', label: 'By manager' }]} />
                  <T v="small" c="mute">
                    Graded on your sheet and on the market at today’s values: your sheet keeps no history, so this is how each trade looks now, not how it looked that day.
                  </T>
                </>
              )}
              {by === 'manager' && grades
                ? records.map(r => {
                    const read = recordRead(r)
                    const isMe = r.rosterId === me
                    return (
                      <Card key={r.rosterId} pad={14} gap={6} onPress={isMe ? undefined : () => openTeam(r.rosterId)}>
                        <Row gap={12}>
                          <TeamAvatar rid={r.rosterId} name={teamName(r.rosterId)} size={36} />
                          <Stack2 title={isMe ? 'You' : teamName(r.rosterId)} sub={`${r.trades} trade${r.trades === 1 ? '' : 's'}${r.graded < r.trades ? `, ${r.graded} graded` : ''}`} />
                          {r.graded > 0 && (
                            <View style={{ alignItems: 'flex-end' }}>
                              <T v="bold" num color={r.sheetNet > 0 ? t.pos : r.sheetNet < 0 ? t.neg : undefined}>
                                {signed(r.sheetNet)}
                              </T>
                              <T v="small" c="mute">
                                on your sheet
                              </T>
                            </View>
                          )}
                        </Row>
                        <T v="small" c="ink2">
                          {recordLine(r)}
                        </T>
                        {(read || r.graded > 0) && (
                          <T v="small" c="mute">
                            {read ?? 'Too few graded trades to read a habit from.'}
                          </T>
                        )}
                      </Card>
                    )
                  })
                : lt.recent.map(x => <TradeCard key={x.id} t={x} graded={grades?.get(x.id)} />)}
            </>
          )}
        </Block>
      )}
    </View>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <T v="label">{title}</T>
      {children}
    </View>
  )
}

/** Your answer to an offer: Monte's read, then Accept / Reject (each confirmed) or Counter. */
/**
 * What you can do with an open offer: accept, reject or counter one sent to you, withdraw one you
 * sent. On Trades the offer's league is the open one (`here`); a DM's card can be from any league of
 * yours, where the read and the deadline aren't known and Counter switches to that league first.
 */
export function OfferActions({ t: tx, leagueId, myRosterId, here, showRead, canSwitch = true, onAnswered }: { t: TradeTx; leagueId: string; myRosterId: number | null; here: boolean; showRead?: boolean; canSwitch?: boolean; onAnswered?: () => void }) {
  const t = useTheme()
  const { setSettings, sheet, refreshLeague } = useApp()
  const { showToast } = useOverlay()
  const x = useTrade()
  const [ask, setAsk] = useState<'accept' | 'reject' | 'withdraw' | null>(null)
  const [busy, setBusy] = useState(false)
  const [did, setDid] = useState<'accept' | 'reject' | 'withdraw' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const role = offerRole(tx, myRosterId)
  const over = lapsed(tx)
  if (did || role === 'accepted')
    return (
      <T v="small" c="mute">
        {did === 'reject' ? 'You rejected this offer.' : did === 'withdraw' ? 'You withdrew this offer.' : "You accepted this. It's waiting on the other team or the league's review."}
      </T>
    )
  if ((role !== 'received' && role !== 'sent') || myRosterId == null) return null

  const read = here ? x.readOffer(tx) : null
  const closed = here && !!x.d?.deadline.closed
  const canCounter = read ? read.partner != null && !closed && !read.missing.length : tx.sides.length === 2 && !!sheet && canSwitch
  const answer = async (action: 'accept' | 'reject' | 'withdraw') => {
    setBusy(true)
    setError(null)
    const r = await monte.answerOffer({ leagueId, transactionId: tx.id, leg: tx.week, myRosterId, action })
    setBusy(false)
    if (!r.ok) {
      setError(r.error)
      if (r.needsConnect) void setSettings({ sleeperLink: undefined })
      return
    }
    setAsk(null)
    setDid(action)
    // An accepted trade moves players: read the rosters again now.
    if (action === 'accept') void refreshLeague()
    showToast(r.value.mismatch ?? (action === 'accept' ? 'Offer accepted' : action === 'reject' ? 'Offer rejected' : over ? 'Expired offer removed' : 'Offer withdrawn'))
    onAnswered?.()
  }
  const toneColor = !read ? t.ink2 : read.tone === 'pos' ? t.pos : read.tone === 'warn' ? t.warn : read.tone === 'neg' ? t.neg : t.ink2
  return (
    <View style={{ gap: 10 }}>
      {!showRead || !read || role !== 'received' ? null : read.verdict ? (
        <T v="bold" color={toneColor}>
          {read.label}{' '}
          <T v="small" c="mute">
            ({read.verdict.em > 0 ? '+' : ''}
            {Math.round(read.verdict.em)} effective value to you)
          </T>
        </T>
      ) : (
        <T v="small" c="mute">
          {read.missing.length ? `Monte has no value for ${read.missing.join(', ')}, so no verdict.` : read.partner == null ? "A three-team trade: Monte doesn't value these." : !sheet ? 'Add your rankings sheet for a verdict.' : ''}
        </T>
      )}
      {ask && <Notice message={ask === 'accept' ? "Accept this offer? If your league has no trade review period, the trade completes right away. Monte can't undo it." : ask === 'reject' ? "Reject this offer? Monte can't undo it." : over ? "Remove this expired offer from Sleeper? Monte can't undo it." : "Withdraw this offer? They won't be able to accept it any more. Monte can't undo it."} />}
      {error && <ErrorBox message={error} />}
      {ask ? (
        <Row gap={8}>
          <Btn kind="primary" label={busy ? 'Sending…' : ask === 'accept' ? 'Yes, accept' : ask === 'reject' ? 'Yes, reject' : over ? 'Yes, remove it' : 'Yes, withdraw'} disabled={busy} style={{ flex: 1 }} onPress={() => void answer(ask)} />
          <Btn label="Back" disabled={busy} style={{ flex: 1 }} onPress={() => setAsk(null)} />
        </Row>
      ) : role === 'sent' ? (
        // A quiet, left-sized button: on a chat card it sits right above the composer, and a
        // full-width block there was the biggest target on the screen.
        <Row gap={8}>
          <Btn size="sm" label={over ? 'Remove from Sleeper' : 'Withdraw'} onPress={() => setAsk('withdraw')} />
        </Row>
      ) : over ? (
        // Past its end time: there is nothing left to accept, only to clear away.
        <Row gap={8}>
          <Btn size="sm" label="Reject and clear" onPress={() => setAsk('reject')} />
        </Row>
      ) : (
        <Row gap={8}>
          <Btn kind="primary" label="Accept" disabled={closed} style={{ flex: 1 }} onPress={() => setAsk('accept')} />
          <Btn label="Reject" style={{ flex: 1 }} onPress={() => setAsk('reject')} />
          <Btn label="Counter" disabled={!canCounter} style={{ flex: 1 }} onPress={() => (here ? x.counterOffer(tx) : x.counterIn(leagueId, tx))} />
        </Row>
      )}
    </View>
  )
}

/** Settle a pending trade in Monte only: refused, completed, or just out of the way. */
function MarkRow({ onMark, onClose }: { onMark: (m: TradeMark) => void; onClose: () => void }) {
  return (
    <Row gap={8}>
      {TRADE_MARKS.map(m => (
        <Btn
          key={m.mark}
          size="sm"
          label={m.label}
          style={{ flex: 1 }}
          onPress={() => {
            onClose()
            onMark(m.mark)
          }}
        />
      ))}
      <Btn size="sm" kind="link" label="Back" onPress={onClose} />
    </Row>
  )
}

/** Redraws every half minute while an offer's countdown is on show. */
function useCountdown(expiresAt: number | null | undefined) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (expiresAt == null || expiresAt <= Date.now()) return
    const id = setInterval(() => tick(n => n + 1), 30000)
    return () => clearInterval(id)
  }, [expiresAt])
}

function TradeCard({ t: tx, onAnswered, marked, onMark, graded }: { t: TradeTx; onAnswered?: () => void; marked?: TradeMark; onMark?: (m: TradeMark | null) => void; /** a completed trade's grade (see tradeGrade.ts) */ graded?: Graded }) {
  const t = useTheme()
  const { context, openPlayer } = useApp()
  const { byId, teamName, num } = useTrade()
  const [marking, setMarking] = useState(false)
  const me = context?.myRosterId ?? null
  const sides = [...tx.sides].sort((a, b) => Number(b.rosterId === me) - Number(a.rosterId === me))
  const ends = tx.status === 'proposed' ? endsIn(tx.expiresAt) : null
  useCountdown(tx.status === 'proposed' ? tx.expiresAt : null)
  // Sleeper files an offseason trade under week 1.
  const offseason = tx.week <= 1 && new Date(tx.created).getMonth() < 8
  const mineToo = tx.status === 'complete' && me != null && tx.sides.some(s => s.rosterId === me)
  // "Sent" or who it's from: short enough to sit beside the tags without being cut off.
  const status =
    tx.status === 'complete'
      ? `${offseason ? 'Offseason' : `Week ${tx.week}`} · ${ago(tx.created)}`
      : `${tx.creator === me ? 'Sent' : tx.creator != null ? `From ${teamName(tx.creator)}` : 'Open'} ${ago(tx.created)}`
  return (
    <Card gap={12} style={[marked ? { opacity: 0.75 } : null, mineToo ? ring(t, true) : null]}>
      {/* tags and the date on one line, the two links on the next: five things on one line cut the date off */}
      <Row gap={8} wrap style={{ rowGap: 6 }}>
        {marked && <Tag label={markLabel(marked)} tone="mid" />}
        {/* a quiet tag either way: the accent is for the countdown and the actions */}
        {tx.status === 'proposed' && tx.seen != null && <Tag label={tx.seen ? 'Seen' : 'Not seen'} tone="mid" />}
        {!!ends && <Tag label={ends} tone={endsTone(tx.expiresAt)} />}
        <T v="small" c="mute" lines={1} style={{ flexShrink: 1 }}>
          {status}
        </T>
      </Row>
      <Row style={{ justifyContent: 'flex-end', display: tx.status === 'proposed' ? 'flex' : 'none', marginTop: -6 }}>
        <Row gap={18}>
          {tx.status === 'proposed' && onMark && !marking && (
            <T v="smallSemi" c="acc" onPress={() => (marked ? onMark(null) : setMarking(true))}>
              {marked ? 'Undo' : 'Resolve…'}
            </T>
          )}
          {tx.status === 'proposed' && context && (
            <T v="smallSemi" c="acc" onPress={() => void Linking.openURL(`https://sleeper.com/leagues/${context.league.league_id}/trades`)}>
              Sleeper ↗
            </T>
          )}
        </Row>
      </Row>
      {marking && onMark && <MarkRow onMark={onMark} onClose={() => setMarking(false)} />}
      {sides.map(s => (
        <View key={s.rosterId} style={{ gap: 6 }}>
          {/* Who gets it: a band of its own, so the team's avatar can't be read as one of the assets. */}
          <Row gap={10} style={{ paddingVertical: 7, paddingHorizontal: 9, marginBottom: 2, borderRadius: 6, backgroundColor: t.bg }}>
            <TeamAvatar rid={s.rosterId} name={teamName(s.rosterId)} size={26} />
            <T v="cap" size={16} lines={1} style={{ flexShrink: 1 }}>
              {s.rosterId === me ? 'You get' : `${teamName(s.rosterId)} gets`}
            </T>
          </Row>
          {s.players.map(p => {
            const a = byId.get(p.id)
            return (
              <GradCard key={p.id} color={nflColor(t, p.team)} minHeight={52} onPress={() => openPlayer(p.id, p.name)} style={{ paddingVertical: 6 }} accessibilityLabel={p.name}>
                <Headshot id={p.id} name={p.name} size={34} />
                <Stack2 title={p.name} sub={[p.pos, p.team].filter(Boolean).join(' · ')} size={15} />
                {a && (
                  <T v="bold" size={14} num>
                    {num(a)}
                  </T>
                )}
              </GradCard>
            )
          })}
          {s.picks.map((p, i) => {
            const a = byId.get(pickAssetId(p))
            return (
              <GradCard key={i} color={teamColor(p.orig)} minHeight={46} style={{ paddingVertical: 6 }}>
                <Stack2 title={`${p.season} ${ORD[p.round] ?? `R${p.round}`}`} sub={pickSub(p, p.orig === s.rosterId, teamName)} size={15} />
                {a && (
                  <T v="bold" size={14} num>
                    {num(a)}
                  </T>
                )}
              </GradCard>
            )
          })}
          {s.players.length === 0 && s.picks.length === 0 && (
            <T v="small" c="mute">
              Nothing
            </T>
          )}
        </View>
      ))}
      {tx.status === 'proposed' && onAnswered && context && <OfferActions t={tx} leagueId={context.league.league_id} myRosterId={me} here showRead onAnswered={onAnswered} />}
      {graded && <GradeLine graded={graded} me={me} teamName={teamName} />}
    </Card>
  )
}

/** A completed trade's grade under its card: who came out ahead on your sheet and on the market. */
function GradeLine({ graded, me, teamName }: { graded: Graded; me: number | null; teamName: (rid: number) => string }) {
  const t = useTheme()
  if (!graded.grade)
    return graded.multi || graded.missing.length ? (
      <T v="small" c="mute">
        {graded.multi ? 'A three-team trade: Monte doesn’t grade these.' : `No grade: Monte has no value today for ${graded.missing.join(', ')}.`}
      </T>
    ) : null
  const g = gradeText(graded.grade, teamName, me)
  return (
    <View style={{ gap: 2, paddingTop: 10, borderTopWidth: 1, borderTopColor: t.surf2 }}>
      <T v="bold" c={g.tone === 'mute' ? 'ink2' : g.tone}>
        {g.title}
      </T>
      <T v="small" c="mute">
        {g.line}
      </T>
    </View>
  )
}

/** One of your pending claims, with its bid to change and a cancel that asks first. */
function ClaimCard({ m, desk, onChanged }: { m: WaiverMove; desk: WaiverDesk; onChanged: () => void }) {
  const t = useTheme()
  const { context, openPlayer, setSettings } = useApp()
  const { showToast } = useOverlay()
  const [mode, setMode] = useState<'view' | 'bid' | 'cancel' | 'busy'>('view')
  const [bidText, setBidText] = useState(String(m.bid ?? 0))
  const [error, setError] = useState<string | null>(null)
  const leagueId = context?.league.league_id
  const rosterId = context?.myRosterId ?? null
  const faab = desk.faab
  const bid = bidText.trim() === '' ? null : Number(bidText)
  const bad = faab ? bidProblem(bid, faab) : null
  const ref = leagueId && rosterId != null ? { leagueId, rosterId, transactionId: m.id } : null
  const finish = (r: Awaited<ReturnType<typeof monte.cancelWaiverClaim>>, done: string) => {
    setMode('view')
    if (r.ok) {
      showToast(r.value.mismatch ?? done)
      return onChanged()
    }
    setError(r.error)
    if (r.needsConnect) void setSettings({ sleeperLink: undefined })
  }
  const cancel = async () => {
    if (!ref) return
    setMode('busy')
    setError(null)
    finish(await monte.cancelWaiverClaim(ref), `Claim on ${m.adds[0]?.name ?? 'him'} cancelled`)
  }
  const saveBid = async () => {
    if (!ref || bid == null) return
    setMode('busy')
    setError(null)
    finish(await monte.updateWaiverBid(ref, bid), `Bid changed to $${bid}`)
  }
  return (
    <View style={{ gap: 6 }}>
      <GradCard color={t.acc} minHeight={58} onPress={m.adds[0] ? () => openPlayer(m.adds[0].id, m.adds[0].name) : undefined} accessibilityLabel={moveTitle(m)}>
        {m.adds[0] && <Headshot id={m.adds[0].id} name={m.adds[0].name} size={36} />}
        <Stack2 title={moveTitle(m)} sub={moveDrop(m)} size={15} />
        {mode === 'busy' ? (
          <T v="small" c="mute">
            Sending…
          </T>
        ) : (
          mode === 'view' && (
            <Row gap={6}>
              {faab && <Btn size="sm" label={`$${m.bid ?? 0}`} onPress={() => setMode('bid')} />}
              <Btn size="sm" label="Cancel" onPress={() => setMode('cancel')} />
            </Row>
          )
        )}
      </GradCard>
      {mode === 'bid' && (
        <View style={{ gap: 6 }}>
          <Row gap={8}>
            <Field value={bidText} onChangeText={setBidText} keyboardType="number-pad" accessibilityLabel="New bid in dollars" autoFocus boxStyle={{ flex: 1 }} />
            <Btn kind="primary" label="Save" disabled={!!bad} onPress={() => void saveBid()} />
            <Btn label="Back" onPress={() => setMode('view')} />
          </Row>
          {!!bad && bidText.trim() !== '' && (
            <T v="small" color={t.neg}>
              {bad}
            </T>
          )}
        </View>
      )}
      {mode === 'cancel' && (
        <View style={{ gap: 6 }}>
          <T v="small" c="ink2">
            Cancel this claim in Sleeper? You can claim him again afterwards.
          </T>
          <Row gap={8}>
            <Btn kind="primary" label="Cancel claim" onPress={() => void cancel()} />
            <Btn label="Keep it" onPress={() => setMode('view')} />
          </Row>
        </View>
      )}
      {error && <ErrorBox message={error} />}
    </View>
  )
}

/** My team › Roster, at the bottom: your open waiver claims and your open trade offers, both ways.
 *  Offers marked resolved on League › Trades are settled here too. */
export function MyMoves() {
  const { context, settings, setSettings } = useApp()
  const { showToast } = useOverlay()
  const trades = useLoad(id => monte.leagueTrades(id))
  const waivers = useLoad(id => monte.waiverDesk(id, settings?.userId ?? ''))
  const me = context?.myRosterId ?? null
  const leagueId = context?.league.league_id
  const lt = trades.res?.ok ? trades.res.value : null
  const desk = waivers.res?.ok ? waivers.res.value : null
  const marks = tradeMarks(settings ?? {}, leagueId)
  const all = (lt?.pending ?? []).filter(t => me != null && t.sides.some(s => s.rosterId === me))
  const offers = all.filter(t => !marks.has(t.id) && !lapsed(t))
  const gone = all.filter(t => !marks.has(t.id) && lapsed(t))
  const resolved = all.filter(t => marks.has(t.id)).length
  const claims = desk?.pending ?? []
  const reload = () => {
    trades.load()
    waivers.load()
  }
  const mark = (t: TradeTx, m: TradeMark | null) => {
    if (!leagueId || !settings || !m) return
    void setSettings({ resolvedTrades: resolveTrade(settings, leagueId, t.id, m) })
    showToast(`Marked ${markLabel(m).toLowerCase()}. Nothing was sent to Sleeper.`)
  }
  return (
    <View style={{ gap: 8, paddingTop: 12 }}>
      <Section title={`Waiver claims ${claims.length}`} />
      {!waivers.res && <Loading label="Reading your claims…" />}
      {desk && claims.map(m => <ClaimCard key={m.id} m={m} desk={desk} onChanged={reload} />)}
      {desk && !claims.length && (
        <T v="small" c="mute">
          {desk.pendingNote ?? 'No open claims.'}
        </T>
      )}
      {waivers.res && !waivers.res.ok && (
        <T v="small" c="mute">
          Couldn’t read your claims: {waivers.res.error}
        </T>
      )}
      <Section title={`Open trades ${offers.length}`} style={{ paddingTop: 12 }} />
      {!trades.res && <Loading label="Reading your offers…" />}
      {offers.map(t => (
        <TradeCard key={t.id} t={t} onAnswered={reload} onMark={m => mark(t, m)} />
      ))}
      {lt && !offers.length && (
        <T v="small" c="mute">
          {lt.pendingNote ?? 'No open offers, sent or received.'}
        </T>
      )}
      {gone.length > 0 && (
        <>
          <T v="label" style={{ paddingTop: 8 }}>
            Expired, still listed in Sleeper · {gone.length}
          </T>
          {gone.map(t => (
            <TradeCard key={t.id} t={t} onAnswered={reload} onMark={m => mark(t, m)} />
          ))}
        </>
      )}
      {resolved > 0 && (
        <T v="small" c="mute">
          {resolved} more {resolved === 1 ? 'is' : 'are'} still open in Sleeper but marked resolved by you: see League › Trades to undo.
        </T>
      )}
      {[...offers, ...gone].some(t => t.seen != null) && (
        <T v="small" c="mute">
          Seen means they’ve read your DM with them since the offer went out: Sleeper doesn’t say whether an offer itself was opened.
        </T>
      )}
      {trades.res && !trades.res.ok && (
        <T v="small" c="mute">
          Couldn’t read your offers: {trades.res.error}
        </T>
      )}
    </View>
  )
}

/** One block of settings: label / value lines on a card. */
function RuleCard({ s }: { s: RuleSection }) {
  const t = useTheme()
  return (
    <Card gap={0} pad={14}>
      {s.rows.map((r, i) => (
        <View key={r.label + i} style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 14, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: t.surf2 }}>
          <T c="ink2">{r.label}</T>
          <T v="semi" num style={{ flex: 1, textAlign: 'right' }}>
            {r.value}
          </T>
        </View>
      ))}
    </Card>
  )
}

/** Rules: the league's settings as Sleeper holds them. How it's set up, then everything that scores. */
export function Rules() {
  const { res, load } = useLoad(id => monte.leagueRules(id))
  const rules = res?.ok ? res.value : null
  return (
    <View style={{ gap: 10 }}>
      {res && !res.ok && <ErrorBox message={res.error} onRetry={load} />}
      {!res && <Loading label="Reading the league’s settings…" />}
      {rules && (
        <>
          <T v="small" c="mute">
            {rules.summary.join(' · ')}
          </T>
          {rules.sections.map(s => (
            <View key={s.title} style={{ gap: 8 }}>
              <Section title={s.title} />
              <RuleCard s={s} />
            </View>
          ))}
          {rules.scoring.map(s => (
            <View key={s.title} style={{ gap: 8 }}>
              <Section title={`Scoring: ${s.title.toLowerCase()}`} />
              <RuleCard s={s} />
            </View>
          ))}
          <T v="small" c="mute" style={{ paddingTop: 4 }}>
            Read from Sleeper, where the commissioner sets them. Stats worth nothing here are left out, as is scoring for kickers, defenses and IDP when the league has no slot for them.
          </T>
        </>
      )}
    </View>
  )
}
