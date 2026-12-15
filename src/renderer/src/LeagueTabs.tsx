// League's Matchups and Trades tabs. Matchups: this week's pairs, yours first and open, each with
// Monte's win chance and (click) the starters side by side. Trades: your open offers when Sleeper is
// connected, then the league's completed trades this season, newest first.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { leagueRadar, radarInbox } from '@shared/scout/radar'
import { connectionItems, irItems, lineupItems, lowestNote, offerItems, orderInbox, waiverItems, type InboxAction, type InboxItem } from '@shared/inbox'
import { hasKickedOff, isFinal, matchupPollMs, winLabel, type LeagueTrades, type LeagueWeek, type MatchPlayer, type MatchSide, type TradeTx } from '@shared/leagueWeek'
import { endsIn, endsTone, lapsed, offerRole, pickAssetId } from '@shared/offers'
import { dismissLineup, lineupDismissed, markLabel, resolveTrade, TRADE_MARKS, tradeMarks, unresolveTrade, type TradeMark } from '@shared/dismiss'
import { bidProblem } from '@shared/sleeperWaivers'
import { moveDrop, moveTitle, type WaiverDesk, type WaiverMove } from '@shared/waivers'
import { basisLabel, compareBases, matchupBasis } from '@shared/projBasis'
import type { Result, StartSitData } from '@shared/types'
import type { RuleSection } from '@shared/leagueRules'
import { teamLabel } from './names'
import { BasisLine, ProjCompare } from './ProjCompare'
import { normCdf, WIN_SD } from '@shared/startSitLogic'
import { useApp } from './store'
import { useTrade } from './tradeModel'
import { LeagueNoteCard } from './Notes'
import { gradeText, gradeTrade, managerRecords, recordLine, recordRead, type Graded } from '@shared/tradeGrade'
import { Btn, ErrorBox, GradCard, Headshot, HeatChip, Link, Loading, nflColor, Notice, ORD, RING_SOFT, Seg, signed, Stack2, StatTile, Tag, TeamAvatar, teamColor, useHeat } from './ui'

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
  return { res, busy, load, refresh }
}

function TabHead({ title, sub, busy, onRefresh }: { title: string; sub?: string; busy: boolean; onRefresh: () => void }) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
      <span className="title-l">{title}</span>
      <span className="row" style={{ gap: 12 }}>
        {sub && <span className="small mute">{sub}</span>}
        <Link label={busy ? 'Refreshing…' : 'Refresh'} onClick={onRefresh} />
      </span>
    </div>
  )
}

const SHEET_NEEDED: Result<StartSitData> = { ok: false, error: 'Add your rankings sheet to check your lineup.' }
/** Sheet ranks run about this deep, for colouring a rank chip. */
const RANK_SPAN = 350
const NEUTRAL_CHIP = { bg: 'var(--surf2)', fg: 'var(--ink)' }
const shortDate = (ms: number) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' })
const shortTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** What needs you this week in this league: the top thing first, then the rest, then waivers. */
export function ThisWeek({ onTrades }: { onTrades: () => void }) {
  const { context, sheet, settings, setSettings, settingsSaved, showToast, go, openLineup, openPlayer, openSettings, guest, scouts, refreshLeague } = useApp()
  // What league-mates just did in their other leagues that bears on this one.
  const radar = useMemo(() => (context ? radarInbox(leagueRadar(context, scouts)) : []), [context, scouts])
  const { rank } = useHeat()
  const [irBusy, setIrBusy] = useState<string | null>(null)
  const x = useTrade()
  const me = context?.myRosterId ?? null
  const trades = useLoad(id => window.monte.leagueTrades(id))
  const lineup = useLoad(id => (sheet && settings.userId ? window.monte.startSit(id, settings.userId) : Promise.resolve(SHEET_NEEDED)))
  const waivers = useLoad(id => window.monte.waiverDesk(id, settings.userId ?? ''))
  const desk = waivers.res?.ok ? waivers.res.value : null
  const lt = trades.res?.ok ? trades.res.value : null
  const leagueId = context?.league.league_id
  const marks = tradeMarks(settings, leagueId)
  // An offer past its end time isn't waiting on you any more, even while Sleeper still lists it.
  const received = (lt?.pending ?? []).filter(t => offerRole(t, me) === 'received' && !lapsed(t))
  const resolvedCount = received.filter(t => marks.has(t.id)).length
  const offers = offerItems(received.filter(t => !marks.has(t.id)).map(tx => ({ tx, from: x.teamName(tx.creator) || 'Another team', verdict: x.readOffer(tx).label })))
  const ssWeek = lineup.res?.ok ? lineup.res.value.week : undefined
  const waved = lineupDismissed(settings, leagueId, ssWeek)
  const fixes = lineup.res?.ok ? lineupItems(lineup.res.value, undefined, new Set(waved.map(d => d.key))) : []
  const items = orderInbox([...irItems(desk?.ir ?? null).filter(i => i.id.startsWith('ir-off')), ...offers, ...fixes, ...irItems(desk?.ir ?? null).filter(i => !i.id.startsWith('ir-off')), ...(guest ? [] : connectionItems(settings.sleeperLink, lt?.pendingNote ?? null)), ...radar])
  const acts = items.filter(i => i.tone === 'act')
  const notes = items.filter(i => i.tone === 'note')
  const worth = x.d ? waiverItems(x.d.freeAgents, x.mine, x.d.ranks, desk?.likelyOnWaivers) : []
  const [top, ...rest] = acts
  const loading = !trades.res || !lineup.res
  const mine = context?.rosters.find(r => r.roster_id === me)
  const kicker = [context && context.week > 0 ? `Week ${context.week}` : null, mine ? `${mine.wins}-${mine.losses}` : null].filter(Boolean).join(' · ')
  const summary = [offers.length ? `${offers.length} offer${offers.length === 1 ? '' : 's'} to answer` : '', fixes.filter(i => i.tone === 'act').length ? `${fixes.filter(i => i.tone === 'act').length} lineup fix${fixes.filter(i => i.tone === 'act').length === 1 ? '' : 'es'}` : ''].filter(Boolean).join(' · ')
  const run = (a: InboxAction) => {
    if (a.kind === 'trades') onTrades()
    else if (a.kind === 'lineup') openLineup()
    else if (a.kind === 'player') openPlayer(a.id, a.name)
    else if (a.kind === 'ir') void moveIr(a)
    else openSettings()
  }
  const moveIr = async (a: Extract<InboxAction, { kind: 'ir' }>) => {
    const leagueId = context?.league.league_id
    if (!leagueId || me == null || irBusy) return
    setIrBusy(a.id)
    const r = await window.monte.moveIr({ leagueId, rosterId: me, playerId: a.id, to: a.to })
    setIrBusy(null)
    if (!r.ok) {
      showToast(r.error)
      if (r.needsConnect) settingsSaved(await window.monte.getSettings())
      return
    }
    showToast(r.value.mismatch ?? `${a.name} ${a.to === 'ir' ? 'moved to IR' : 'moved off IR'}`)
    waivers.load()
    lineup.load()
    void refreshLeague()
  }
  // Waved off here, it's still on My team's lineup (Dismissed) or Trades (Resolved) to bring back.
  const dismiss = (i: InboxItem) => {
    const d = i.dismiss
    if (!d || !leagueId) return
    if (d.kind === 'trade') {
      void setSettings({ resolvedTrades: resolveTrade(settings, leagueId, d.txId, 'dismissed') })
      return showToast('Offer dismissed. It’s under Resolved on Trades.')
    }
    if (ssWeek == null) return
    void setSettings({ dismissedLineup: dismissLineup(settings, d.keys.map(k => ({ leagueId, week: ssWeek, ...k }))) })
    showToast('Dismissed. It’s under Dismissed on My team.')
  }
  const ctaOf = (i: InboxItem) => (i.action.kind === 'ir' && irBusy === i.action.id ? 'Moving…' : i.cta ?? 'Open')
  const refreshAll = () => {
    trades.load()
    lineup.load()
    waivers.load()
  }
  return (
    <div className="stack" style={{ gap: 20, maxWidth: 1520 }}>
      {/* The side card is the top action; with nothing to do the hero says so on its own. */}
      <div style={{ display: 'grid', gridTemplateColumns: top || loading ? 'minmax(0,1fr) minmax(0,1fr)' : 'minmax(0,1fr)', gap: 16 }}>
        <div className="hero" style={{ padding: 24 }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}>
            <span className="small mute">{kicker}</span>
            <Link label={trades.busy || lineup.busy || waivers.busy ? 'Refreshing…' : 'Refresh'} onClick={refreshAll} />
          </div>
          <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.15, letterSpacing: '-.01em', textWrap: 'pretty' }}>
            {loading ? 'Checking your league…' : acts.length ? `${acts.length} thing${acts.length === 1 ? ' needs' : 's need'} you this week.` : "You're all set this week."}
          </div>
          <div className="sub" style={{ fontSize: 15 }}>
            {loading ? '' : summary || 'No offers waiting and no lineup fixes.'}
          </div>
        </div>
        {(top || loading) && (
          <div className="hero" style={{ padding: 24, background: top ? 'var(--acc-tint)' : 'var(--surf)', justifyContent: 'center', gap: 12 }}>
            <span style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.3, textWrap: 'pretty' }}>{top ? top.lead ?? top.title : 'Looking for your best next move…'}</span>
            {top && (
              <div className="row" style={{ gap: 14 }}>
                <Btn kind="primary" label={ctaOf(top)} disabled={!!irBusy} onClick={() => run(top.action)} style={{ minHeight: 42 }} />
                {top.dismiss && <Link label="Dismiss" onClick={() => dismiss(top)} />}
              </div>
            )}
          </div>
        )}
      </div>

      <LeagueNoteCard />
      {trades.res && !trades.res.ok && <ErrorBox message={trades.res.error} onRetry={trades.load} />}
      {lineup.res && !lineup.res.ok && <Notice tone="mute" message={`Lineup check unavailable: ${lineup.res.error}`} />}
      {waivers.res && !waivers.res.ok && <Notice tone="mute" message={`Waivers unavailable: ${waivers.res.error}`} />}
      {notes.map(n => (
        <button key={n.id} onClick={() => run(n.action)} style={{ textAlign: 'left' }}>
          <Notice message={n.detail ? `${n.title}. ${n.detail}.` : n.title} />
        </button>
      ))}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1fr)', gap: 24, alignItems: 'start' }}>
        <div className="stack" style={{ gap: 20, minWidth: 0 }}>
          {rest.length > 0 && (
            <section className="stack" style={{ gap: 8 }}>
              <span className="title-l">Also needs you</span>
              {rest.map(i => (
                <WeekCard
                  key={i.id}
                  item={i}
                  onClick={() => (i.action.kind === 'ir' ? openPlayer(i.action.id, i.action.name) : run(i.action))}
                  div={i.action.kind === 'ir' || !!i.dismiss}
                  chip={
                    i.action.kind === 'ir' ? (
                      <span onClick={e => e.stopPropagation()}>
                        <Btn size="sm" label={ctaOf(i)} disabled={!!irBusy} onClick={() => run(i.action)} />
                      </span>
                    ) : i.dismiss ? (
                      <span onClick={e => e.stopPropagation()}>
                        <Btn size="sm" label="Dismiss" onClick={() => dismiss(i)} bg="var(--surf)" />
                      </span>
                    ) : null
                  }
                />
              ))}
            </section>
          )}
          {(waved.length > 0 || resolvedCount > 0) && (
            <span className="small mute row" style={{ gap: 12, flexWrap: 'wrap' }}>
              {waved.length > 0 && <Link label={`${waved.length} lineup suggestion${waved.length === 1 ? '' : 's'} dismissed`} onClick={() => openLineup()} />}
              {resolvedCount > 0 && <Link label={`${resolvedCount} offer${resolvedCount === 1 ? '' : 's'} resolved by hand`} onClick={onTrades} />}
            </span>
          )}
          {worth.length > 0 && x.d && (
            <section className="stack" style={{ gap: 8 }}>
              <div className="stack" style={{ gap: 2 }}>
                <span className="title-l">Worth a look</span>
                <span className="sub">Unrostered. {lowestNote(x.mine, x.d.ranks)}</span>
              </div>
              {worth.map(i => (
                <WeekCard key={i.id} item={i} onClick={() => run(i.action)} chip={i.rank != null ? <HeatChip label={`#${i.rank}`} colors={rank(i.rank, RANK_SPAN)} /> : null} />
              ))}
            </section>
          )}
        </div>
        {desk && <WaiverBlock desk={desk} onChanged={waivers.load} />}
      </div>
    </div>
  )
}

/** One thing on This week, on the same tinted card as the rest of the app. */
function WeekCard({ item, onClick, chip, div }: { item: InboxItem; onClick: () => void; chip: ReactNode; div?: boolean }) {
  const f = item.face
  const color = f?.kind === 'player' ? nflColor(f.team) : f?.kind === 'team' ? teamColor(f.rid) : null
  return (
    <GradCard div={div} color={color} minHeight={68} onClick={onClick} style={{ gap: 14 }}>
      {f?.kind === 'player' && <Headshot id={f.id} name={f.name} />}
      {f?.kind === 'team' && <TeamAvatar rid={f.rid} name={f.name} />}
      <Stack2 title={item.title} sub={item.detail} size={16} right={item.tag && <Tag label={item.tag.label} tone={item.tag.tone} />} />
      {chip}
    </GradCard>
  )
}

const MOVE_FACE = 38
const MOVE_FACE_OVERLAP = 10

/** A move's team, with the player it's about overlapping on top. */
function MoveFaces({ move, teamName }: { move: WaiverMove; teamName: string }) {
  const player = move.adds[0] ?? move.drops[0]
  return (
    <span className="row" style={{ flex: 'none' }}>
      {move.rosterId != null && <TeamAvatar rid={move.rosterId} name={teamName} size={MOVE_FACE} />}
      {player && (
        <span style={{ display: 'flex', position: 'relative', marginLeft: move.rosterId != null ? -MOVE_FACE_OVERLAP : 0, borderRadius: '50%', boxShadow: '0 0 0 2px var(--card)' }}>
          <Headshot id={player.id} name={player.name} size={MOVE_FACE} />
        </span>
      )}
    </span>
  )
}

/** The league's waivers at a glance, with your pending claims to change or cancel. */
function WaiverBlock({ desk, onChanged }: { desk: WaiverDesk; onChanged: () => void }) {
  const { openPlayer } = useApp()
  const x = useTrade()
  const bidOf = (m: WaiverMove) => (m.kind === 'free_agent' ? 'FA' : desk.faab ? `$${m.bid}` : 'Claim')
  return (
    <section className="stack" style={{ gap: 8, minWidth: 0 }}>
      <span className="title-l">Waivers</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
        {desk.faab ? <StatTile k="FAAB left" v={`$${desk.faab.left}`} sub={`of $${desk.faab.budget}`} size={26} /> : <StatTile k="Your priority" v={desk.priority != null ? `#${desk.priority}` : '—'} sub="waiver order" size={26} />}
        <StatTile k="Median winning bid" v={desk.bids ? `$${desk.bids.median}` : '—'} sub={desk.bids ? `${desk.bids.count} paid, high $${desk.bids.high}` : 'none paid yet'} size={26} />
        <StatTile k="Last run" v={desk.lastRun ? shortDate(desk.lastRun) : '—'} sub={desk.lastRun ? `${desk.cadence} · ${shortTime(desk.lastRun)}` : desk.cadence} size={26} />
      </div>
      {desk.pendingNote && <Notice message={desk.pendingNote} />}
      {desk.pending && (
        <div className="stack" style={{ gap: 8, paddingTop: 8 }}>
          <span className="label">Your claims</span>
          {desk.pending.length === 0 && <span className="sub">You have no pending claims.</span>}
          {desk.pending.map(m => (
            <ClaimCard key={m.id} m={m} desk={desk} onChanged={onChanged} />
          ))}
        </div>
      )}
      {desk.recent.length > 0 && (
        <div className="stack" style={{ gap: 8, paddingTop: 8 }}>
          <span className="label">Recent moves</span>
          {desk.recent.map(m => (
            <GradCard key={m.id} color={m.rosterId != null ? teamColor(m.rosterId) : null} minHeight={60} onClick={m.adds[0] ? () => openPlayer(m.adds[0].id, m.adds[0].name) : undefined} style={{ gap: 12 }}>
              <MoveFaces move={m} teamName={m.rosterId != null ? x.teamName(m.rosterId) : ''} />
              <Stack2 title={moveTitle(m)} sub={[m.rosterId != null ? x.teamName(m.rosterId) : '', moveDrop(m)].filter(Boolean).join(' · ')} size={15} />
              <HeatChip label={bidOf(m)} colors={NEUTRAL_CHIP} height={30} size={14} minWidth={48} />
            </GradCard>
          ))}
        </div>
      )}
    </section>
  )
}

export function Matchups() {
  const { context, hide, settings, sheet } = useApp()
  const { res, busy, load, refresh } = useLoad(id => window.monte.leagueWeek(id))
  const me = context?.myRosterId ?? null
  // Lineup's read, fetched only when the comparison opens: it needs the sheet.
  const [cmpOpen, setCmpOpen] = useState(false)
  const [ss, setSs] = useState<Result<StartSitData> | null>(null)
  // Polling replaces `res` every minute; the comparison only goes stale with a new week or league.
  const shownWeek = res?.ok ? res.value.week : null
  useEffect(() => setSs(null), [shownWeek, context?.league.league_id])
  useEffect(() => {
    const leagueId = context?.league.league_id
    if (!cmpOpen || ss || !sheet || !leagueId || !settings.userId) return
    void window.monte.startSit(leagueId, settings.userId).then(setSs)
  }, [cmpOpen, ss, sheet, context, settings.userId])
  const lw: LeagueWeek | null = res?.ok ? res.value : null
  const pollMs = matchupPollMs(lw)
  useEffect(() => {
    if (!pollMs) return
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh()
    }, pollMs)
    return () => window.clearInterval(timer)
  }, [pollMs, context?.league.league_id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Yours first; within each pair, yours on the left.
  const pairs = useMemo(() => {
    if (!lw) return []
    return lw.matchups
      .map(m => (m.sides[1].rosterId === me ? { ...m, sides: [m.sides[1], m.sides[0]] as [MatchSide, MatchSide] } : m))
      .sort((a, b) => Number(b.sides[0].rosterId === me) - Number(a.sides[0].rosterId === me))
  }, [lw, me])
  const [open, setOpen] = useState<number | null>(null)
  const shownOpen = open ?? pairs[0]?.id ?? null
  const label = (s: MatchSide) => (hide ? teamLabel(s.rosterId) : s.team)
  const updated = lw ? `updated ${new Date(lw.builtAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : undefined

  return (
    <div className="stack" style={{ gap: 12, maxWidth: 980 }}>
      <TabHead title={lw ? `Week ${lw.week} ${lw.playoffs ? 'playoffs' : 'matchups'}` : 'Matchups'} sub={updated} busy={busy} onRefresh={load} />
      {res && !res.ok && <ErrorBox message={res.error} onRetry={load} />}
      {!res && <Loading label="Reading this week’s matchups…" />}
      {lw && pairs.length === 0 && <div className="mute">{lw.playoffs ? 'No playoff games this week: the bracket is done.' : 'No head-to-head matchups this week.'}</div>}
      {pairs.map(m => {
        const [a, b] = m.sides
        const isOpen = shownOpen === m.id
        const live = hasKickedOff(m.sides)
        // Both sides are done: the card is a result, with no chance or projection left to show.
        const over = isFinal(m.sides)
        return (
          <div key={m.id} className="stack" style={{ borderRadius: 6, background: 'var(--card)', overflow: 'hidden', boxShadow: a.rosterId === me ? RING_SOFT : undefined }}>
            <button
              className="gcard"
              onClick={() => setOpen(isOpen ? -1 : m.id)}
              style={{ background: 'transparent', padding: '16px 18px', flexDirection: 'column', alignItems: 'stretch', gap: 12, borderRadius: 0 }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)', gap: 16, alignItems: 'center' }}>
                <SideHead s={a} name={label(a)} live={live} over={over} lost={over && a.points < b.points} />
                <span className="small mute">vs</span>
                <SideHead s={b} name={label(b)} live={live} over={over} lost={over && b.points < a.points} right />
              </div>
              {!over && <WinBar a={a} b={b} />}
            </button>
            {a.rosterId === me && (
              <div className="stack" style={{ gap: 10, padding: '0 18px 12px' }}>
                <BasisLine label={basisLabel(matchupBasis(a, b))} open={cmpOpen} onToggle={() => setCmpOpen(o => !o)} other="My team" />
                {cmpOpen && (
                  <ProjCompare
                    here="matchups"
                    c={!sheet || ss ? compareBases({ me: a, opp: b, d: ss?.ok ? ss.value : null, win: x => normCdf(x / WIN_SD) }) : null}
                    note={!sheet ? 'My team needs the sheet, so only this screen’s numbers are shown.' : ss && !ss.ok ? `Couldn’t read My team: ${ss.error}` : null}
                  />
                )}
              </div>
            )}
            {isOpen && <StarterRows a={a} b={b} live={live} />}
          </div>
        )
      })}
      {lw && (
        <div className="small mute">
          Win % is Monte’s estimate (Sleeper doesn’t publish one): finished games count as scored, the rest as Sleeper’s projection in your league’s scoring, with a typical week’s
          spread around it. Click a matchup for its starters.
        </div>
      )}
    </div>
  )
}

// Before kickoff the big number is the projection; once games start it's the score.
function SideHead({ s, name, right, live, over, lost }: { s: MatchSide; name: string; right?: boolean; live: boolean; over: boolean; lost: boolean }) {
  const { hide } = useApp()
  return (
    <div className="row" style={{ gap: 12, minWidth: 0, flexDirection: right ? 'row-reverse' : 'row', textAlign: right ? 'right' : 'left' }}>
      <TeamAvatar rid={s.rosterId} name={name} size={44} src={hide ? null : s.avatar} />
      <div className="stack" style={{ minWidth: 0, flex: 1, alignItems: right ? 'flex-end' : 'flex-start' }}>
        <span className="trunc" style={{ fontWeight: 700, fontSize: 16, maxWidth: '100%' }}>
          {name}
        </span>
        <span className="small mute num">{over ? 'Final' : live ? `on pace for ${s.projected.toFixed(1)}` : 'projected'}</span>
      </div>
      <span className="num" style={{ fontSize: 28, fontWeight: 700, color: lost ? 'var(--mute)' : undefined }}>
        {(live ? s.points : s.projected).toFixed(1)}
      </span>
    </div>
  )
}

function WinBar({ a, b }: { a: MatchSide; b: MatchSide }) {
  const pa = Math.round(a.winPct * 100)
  const lead = a.winPct >= b.winPct
  const pct = (x: number, on: boolean, right?: boolean) => (
    <span className="num" style={{ width: 48, textAlign: right ? 'right' : 'left', fontWeight: 700, color: on ? 'var(--pos)' : 'var(--acc)' }}>
      {winLabel(x)}
    </span>
  )
  return (
    <div className="row" style={{ gap: 10 }}>
      {pct(a.winPct, lead)}
      {/* Each side's share from its own end: the favourite's in green, the other's in the brand orange. */}
      <span style={{ flex: 1, height: 10, borderRadius: 3, overflow: 'hidden', display: 'flex' }} role="img" aria-label={`${pa}% to ${100 - pa}%`}>
        <span style={{ width: `${pa}%`, background: lead ? 'var(--pos)' : 'var(--acc)' }} />
        <span style={{ flex: 1, background: lead ? 'var(--acc)' : 'var(--pos)' }} />
      </span>
      {pct(b.winPct, !lead, true)}
    </div>
  )
}

const STATE_LABEL: Record<MatchPlayer['state'], string> = { pre: '', live: 'Live', done: 'Final', bye: 'Bye', empty: '' }

function StarterRows({ a, b, live }: { a: MatchSide; b: MatchSide; live: boolean }) {
  const { openPlayer } = useApp()
  const n = Math.max(a.starters.length, b.starters.length)
  const cell = (p: MatchPlayer | undefined, right: boolean) => {
    if (!p) return <span />
    const empty = p.state === 'empty'
    return (
      <button
        className="row"
        disabled={empty}
        onClick={() => openPlayer(p.id, p.name)}
        style={{
          width: '100%',
          gap: 12,
          minWidth: 0,
          padding: '8px 10px',
          borderRadius: 6,
          background: 'var(--surf)',
          border: 0,
          color: 'inherit',
          font: 'inherit',
          cursor: empty ? 'default' : 'pointer',
          flexDirection: right ? 'row-reverse' : 'row',
          textAlign: right ? 'right' : 'left',
        }}
      >
        <Headshot id={empty ? null : p.id} name={p.name} size={34} />
        <span className="stack" style={{ minWidth: 0, flex: 1, alignItems: right ? 'flex-end' : 'flex-start' }}>
          <span className="trunc" style={{ fontWeight: 600, maxWidth: '100%', color: empty ? 'var(--bad)' : undefined }}>
            {p.name}
          </span>
          <span className="small mute">{[p.pos, p.team, STATE_LABEL[p.state]].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="stack num" style={{ alignItems: right ? 'flex-start' : 'flex-end', minWidth: 52 }}>
          {live ? (
            <>
              <span style={{ fontWeight: 700, fontSize: 15, color: p.state === 'pre' || p.state === 'bye' ? 'var(--mute)' : 'var(--ink)' }}>{p.state === 'pre' || p.state === 'bye' ? '–' : p.points.toFixed(1)}</span>
              <span className="small mute">{p.state === 'bye' ? '\u00a0' : p.proj.toFixed(1)}</span>
            </>
          ) : (
            <span style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink2)' }}>{p.proj.toFixed(1)}</span>
          )}
        </span>
      </button>
    )
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 6, padding: '0 18px 18px' }}>
      {Array.from({ length: n }, (_, i) => [<span key={`a${i}`}>{cell(a.starters[i], false)}</span>, <span key={`b${i}`}>{cell(b.starters[i], true)}</span>])}
    </div>
  )
}

const ago = (ms: number) => {
  const d = Math.round((Date.now() - ms) / 86400000)
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export function Trades() {
  const { context, settings, setSettings, showToast, openTeam } = useApp()
  const { byId, d, teamName } = useTrade()
  const [by, setBy] = useState<'trade' | 'manager'>('trade')
  const { res, busy, load } = useLoad(id => window.monte.leagueTrades(id))
  const lt: LeagueTrades | null = res?.ok ? res.value : null
  const me = context?.myRosterId ?? null
  const leagueId = context?.league.league_id
  // Every completed trade graded on your sheet and the market (needs the sheet, so the values are in).
  const gamma = d?.gamma
  const grades = useMemo(() => (lt && gamma != null ? new Map(lt.recent.map(t => [t.id, gradeTrade(t, byId, gamma)])) : null), [lt, byId, gamma])
  const records = useMemo(() => (lt && grades ? managerRecords(lt.recent, grades) : []), [lt, grades])
  const marks = tradeMarks(settings, leagueId)
  const mine = (lt?.pending ?? []).filter(t => me == null || t.sides.some(s => s.rosterId === me))
  const open = mine.filter(t => !marks.has(t.id) && !lapsed(t))
  const gone = mine.filter(t => !marks.has(t.id) && lapsed(t))
  // Only what Sleeper still has pending: once it completes or lapses there, the mark has done its job.
  const resolved = mine.filter(t => marks.has(t.id)).sort((a, b) => marks.get(b.id)!.at - marks.get(a.id)!.at)
  const mark = (t: TradeTx, m: TradeMark | null) => {
    if (!leagueId) return
    void setSettings({ resolvedTrades: m ? resolveTrade(settings, leagueId, t.id, m) : unresolveTrade(settings, leagueId, t.id) })
    showToast(m ? `Marked ${markLabel(m).toLowerCase()}. Nothing was sent to Sleeper.` : 'Back in your open offers')
  }
  return (
    <div className="stack" style={{ gap: 24, maxWidth: 980 }}>
      <TabHead title="Trades" busy={busy} onRefresh={load} />
      {res && !res.ok && <ErrorBox message={res.error} onRetry={load} />}
      {!res && <Loading label="Reading the league’s trades…" />}
      {lt && (
        <Block title={`Your open offers${open.length ? ` · ${open.length}` : ''}`}>
          {lt.pendingNote ? <div className="mute">{lt.pendingNote}</div> : open.length === 0 ? <div className="mute">No open offers.</div> : open.map(t => <TradeCard key={t.id} t={t} onAnswered={load} onMark={m => mark(t, m)} />)}
        </Block>
      )}
      {gone.length > 0 && (
        <Block title={`Expired, still listed in Sleeper · ${gone.length}`}>
          <span className="small mute">Past their end time. Sleeper keeps listing an expired offer until it’s removed.</span>
          {gone.map(t => (
            <TradeCard key={t.id} t={t} onAnswered={load} onMark={m => mark(t, m)} />
          ))}
        </Block>
      )}
      {resolved.length > 0 && (
        <Block title={`Resolved by you · ${resolved.length}`}>
          <span className="small mute">Still open in Sleeper, but settled as far as Monte is concerned. Undo puts one back.</span>
          {resolved.map(t => (
            <TradeCard key={t.id} t={t} marked={marks.get(t.id)!.mark} onMark={m => mark(t, m)} />
          ))}
        </Block>
      )}
      {lt && (
        <Block title={`Completed this season${lt.recent.length ? ` · ${lt.recent.length}` : ''}`}>
          {grades && lt.recent.length > 0 && (
            <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
              <Seg value={by} onChange={setBy} options={[{ value: 'trade', label: 'By trade' }, { value: 'manager', label: 'By manager' }]} />
              <span className="small mute" style={{ flex: 1, minWidth: 260 }}>
                Graded on your sheet and on the market at today’s values: your sheet keeps no history, so this is how each trade looks now, not how it looked that day.
              </span>
            </div>
          )}
          {lt.recent.length === 0 ? (
            <div className="mute">No trades yet this season.</div>
          ) : by === 'manager' && grades ? (
            records.map(r => {
              const read = recordRead(r)
              const name = r.rosterId === me ? 'You' : teamName(r.rosterId)
              return (
                <GradCard key={r.rosterId} color={teamColor(r.rosterId)} minHeight={72} onClick={r.rosterId === me ? undefined : () => openTeam(r.rosterId, teamName(r.rosterId))} title={r.rosterId === me ? undefined : 'Their team and scouting'}>
                  <TeamAvatar rid={r.rosterId} name={teamName(r.rosterId)} size={40} />
                  <span className="stack" style={{ flex: 1, minWidth: 0, textAlign: 'left', gap: 2 }}>
                    <span style={{ fontWeight: 700 }}>
                      {name} <span style={{ fontWeight: 500, fontSize: 13, color: 'var(--ink2)' }}>{r.trades} trade{r.trades === 1 ? '' : 's'}{r.graded < r.trades ? `, ${r.graded} graded` : ''}</span>
                    </span>
                    <span className="sub">{recordLine(r)}</span>
                    <span className="small mute" style={{ textWrap: 'pretty' }}>{read ?? (r.graded ? 'Too few graded trades to read a habit from.' : '')}</span>
                  </span>
                  {r.graded > 0 && (
                    <span className="stack" style={{ flex: 'none', alignItems: 'flex-end' }}>
                      <span className="num" style={{ fontWeight: 700, color: r.sheetNet > 0 ? 'var(--pos)' : r.sheetNet < 0 ? 'var(--neg)' : undefined }}>{signed(r.sheetNet)}</span>
                      <span className="small mute">net on your sheet</span>
                    </span>
                  )}
                </GradCard>
              )
            })
          ) : (
            lt.recent.map(t => <TradeCard key={t.id} t={t} graded={grades?.get(t.id)} />)
          )}
        </Block>
      )}
    </div>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="stack" style={{ gap: 10 }}>
      <span className="label">{title}</span>
      {children}
    </section>
  )
}

/** Your answer to an offer: Monte's read, then Accept / Reject (each confirmed) or Counter. */
/**
 * What you can do with an open offer: accept, reject or counter one sent to you, withdraw one you
 * sent. On Trades the offer's league is the open one (`here`); a DM's card can be from any league of
 * yours, where the read and the deadline aren't known and Counter switches to that league first.
 */
export function OfferActions({ t, leagueId, myRosterId, here, showRead, canSwitch = true, onAnswered }: { t: TradeTx; leagueId: string; myRosterId: number | null; here: boolean; showRead?: boolean; canSwitch?: boolean; onAnswered?: () => void }) {
  const { showToast, settingsSaved, sheet, refreshLeague } = useApp()
  const x = useTrade()
  const [ask, setAsk] = useState<'accept' | 'reject' | 'withdraw' | null>(null)
  const [busy, setBusy] = useState(false)
  const [did, setDid] = useState<'accept' | 'reject' | 'withdraw' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const role = offerRole(t, myRosterId)
  const over = lapsed(t)
  if (did) return <span className="small mute">{did === 'accept' ? "You accepted this. It's waiting on the other team or the league's review." : did === 'reject' ? 'You rejected this offer.' : 'You withdrew this offer.'}</span>
  if (role === 'accepted') return <span className="small mute">You accepted this. It's waiting on the other team or the league's review.</span>
  if ((role !== 'received' && role !== 'sent') || myRosterId == null) return null

  const read = here ? x.readOffer(t) : null
  const closed = here && !!x.d?.deadline.closed
  const canCounter = read ? read.partner != null && !closed && !read.missing.length : t.sides.length === 2 && !!sheet && canSwitch
  const answer = async (action: 'accept' | 'reject' | 'withdraw') => {
    setBusy(true)
    setError(null)
    const r = await window.monte.answerOffer({ leagueId, transactionId: t.id, leg: t.week, myRosterId, action })
    setBusy(false)
    if (!r.ok) {
      setError(r.error)
      if (r.needsConnect) settingsSaved(await window.monte.getSettings())
      return
    }
    setAsk(null)
    setDid(action)
    // An accepted trade moves players: read the rosters again now.
    if (action === 'accept') void refreshLeague()
    showToast(r.value.mismatch ?? (action === 'accept' ? 'Offer accepted' : action === 'reject' ? 'Offer rejected' : over ? 'Expired offer removed' : 'Offer withdrawn'))
    onAnswered?.()
  }
  return (
    <div className="stack" style={{ gap: 10 }}>
      {!showRead || !read || role !== 'received' ? null : read.verdict ? (
        <span style={{ fontWeight: 700, color: `var(--${read.tone === 'mute' ? 'ink2' : read.tone})` }}>
          {read.label} <span className="small mute">({read.verdict.em > 0 ? '+' : ''}{Math.round(read.verdict.em)} effective value to you)</span>
        </span>
      ) : read.missing.length ? (
        <span className="small mute">Monte has no value for {read.missing.join(', ')}, so no verdict.</span>
      ) : read.partner == null ? (
        <span className="small mute">A three-team trade: Monte doesn't value these.</span>
      ) : !sheet ? (
        <span className="small mute">Add your rankings sheet for a verdict.</span>
      ) : null}
      {ask && <Notice message={ask === 'accept' ? "Accept this offer? If your league has no trade review period, the trade completes right away. Monte can't undo it." : ask === 'reject' ? "Reject this offer? Monte can't undo it." : over ? "Remove this expired offer from Sleeper? Monte can't undo it." : "Withdraw this offer? They won't be able to accept it any more. Monte can't undo it."} />}
      {error && <ErrorBox message={error} />}
      {ask ? (
        <div className="row" style={{ gap: 8 }}>
          <Btn kind="primary" label={busy ? 'Sending…' : ask === 'accept' ? 'Yes, accept' : ask === 'reject' ? 'Yes, reject' : over ? 'Yes, remove it' : 'Yes, withdraw'} disabled={busy} onClick={() => void answer(ask)} />
          <Btn label="Back" disabled={busy} onClick={() => setAsk(null)} />
        </div>
      ) : role === 'sent' ? (
        <div className="row" style={{ gap: 8 }}>
          <Btn label={over ? 'Remove from Sleeper' : 'Withdraw'} onClick={() => setAsk('withdraw')} />
        </div>
      ) : over ? (
        // Past its end time: there is nothing left to accept, only to clear away.
        <div className="row" style={{ gap: 8 }}>
          <Btn label="Reject and clear" onClick={() => setAsk('reject')} />
        </div>
      ) : (
        <div className="row" style={{ gap: 8 }}>
          <Btn kind="primary" label="Accept" disabled={closed} title={closed ? 'The trade deadline has passed' : undefined} onClick={() => setAsk('accept')} />
          <Btn label="Reject" onClick={() => setAsk('reject')} />
          <Btn label="Counter" disabled={!canCounter} title={here ? undefined : 'Opens this league and loads the offer into Trade'} onClick={() => (here ? x.counterOffer(t) : x.counterIn(leagueId, t))} />
        </div>
      )}
    </div>
  )
}

/** Settle a pending trade in Monte only: refused, completed, or just out of the way. */
function MarkControl({ marked, onMark }: { marked?: TradeMark; onMark: (m: TradeMark | null) => void }) {
  const [open, setOpen] = useState(false)
  if (marked) return <Link label="Undo" onClick={() => onMark(null)} />
  if (!open) return <Link label="Resolve…" onClick={() => setOpen(true)} />
  return (
    <span className="row" style={{ gap: 6 }}>
      {TRADE_MARKS.map(m => (
        <Btn
          key={m.mark}
          size="sm"
          label={m.label}
          onClick={() => {
            setOpen(false)
            onMark(m.mark)
          }}
        />
      ))}
      <Link label="Back" onClick={() => setOpen(false)} />
    </span>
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

export function TradeCard({ t, onAnswered, marked, onMark, graded }: { t: TradeTx; onAnswered?: () => void; marked?: TradeMark; onMark?: (m: TradeMark | null) => void; /** a completed trade's grade (see tradeGrade.ts) */ graded?: Graded }) {
  const { context, openPlayer } = useApp()
  const { byId, teamName, num } = useTrade()
  const me = context?.myRosterId ?? null
  const sides = [...t.sides].sort((a, b) => Number(b.rosterId === me) - Number(a.rosterId === me))
  const ends = t.status === 'proposed' ? endsIn(t.expiresAt) : null
  useCountdown(t.status === 'proposed' ? t.expiresAt : null)
  // Sleeper files an offseason trade under week 1.
  const offseason = t.week <= 1 && new Date(t.created).getMonth() < 8
  const mineToo = t.status === 'complete' && me != null && t.sides.some(s => s.rosterId === me)
  const status =
    t.status === 'complete'
      ? `${offseason ? 'Offseason' : `Week ${t.week}`} · ${ago(t.created)}`
      : `${t.creator === me ? 'You sent this' : t.creator != null ? `From ${teamName(t.creator)}` : 'Open'} · ${ago(t.created)}`
  return (
    <div className="stack" style={{ gap: 12, padding: '16px 18px', borderRadius: 6, background: 'var(--card)', opacity: marked ? 0.75 : undefined, boxShadow: mineToo ? RING_SOFT : undefined }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}>
        <span className="row" style={{ gap: 8 }}>
          {marked && <Tag label={markLabel(marked)} tone="mid" />}
          {t.status === 'proposed' && t.seen != null && (
            <span title={t.seen ? 'They have read your DM with them since this offer went out.' : 'They have not read your DM with them since this offer went out.'}>
              {/* a quiet tag either way: the accent is for the countdown and the actions */}
              <Tag label={t.seen ? 'Seen ✓' : 'Not seen'} tone="mid" />
            </span>
          )}
          <span className="small mute">{status}</span>
          {ends && (
            <span title={`This offer lapses ${new Date(t.expiresAt!).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`}>
              <Tag label={ends} tone={endsTone(t.expiresAt)} />
            </span>
          )}
        </span>
        <span className="row" style={{ gap: 14 }}>
          {t.status === 'proposed' && onMark && <MarkControl marked={marked} onMark={onMark} />}
          {t.status === 'proposed' && context && <Link label="Open in Sleeper ↗" onClick={() => window.open(`https://sleeper.com/leagues/${context.league.league_id}/trades`, '_blank')} />}
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, sides.length)}, minmax(0,1fr))`, gap: 12 }}>
        {sides.map(s => (
          <div key={s.rosterId} className="stack" style={{ gap: 6, minWidth: 0 }}>
            {/* Who gets it: a band of its own, so the team's avatar can't be read as one of the assets. */}
            <div className="row" style={{ gap: 10, minWidth: 0, padding: '8px 10px', marginBottom: 4, borderRadius: 6, background: 'var(--bg)' }}>
              <TeamAvatar rid={s.rosterId} name={teamName(s.rosterId)} size={28} />
              <span className="cap trunc" style={{ fontSize: 17 }}>
                {s.rosterId === me ? 'You get' : `${teamName(s.rosterId)} gets`}
              </span>
            </div>
            {s.players.map(p => {
              const a = byId.get(p.id)
              return (
                <GradCard key={p.id} color={nflColor(p.team)} minHeight={48} onClick={() => openPlayer(p.id, p.name)} style={{ padding: '6px 12px' }}>
                  <Headshot id={p.id} name={p.name} size={32} />
                  <Stack2 title={p.name} sub={[p.pos, p.team].filter(Boolean).join(' · ')} size={14} />
                  {a && (
                    <span className="num" style={{ fontWeight: 700, fontSize: 13 }}>
                      {num(a)}
                    </span>
                  )}
                </GradCard>
              )
            })}
            {s.picks.map((p, i) => {
              const a = byId.get(pickAssetId(p))
              return (
                <GradCard key={i} color={teamColor(p.orig)} minHeight={44} style={{ padding: '6px 12px' }}>
                  <Stack2 title={`${p.season} ${ORD[p.round] ?? `R${p.round}`}`} sub={p.orig === s.rosterId ? 'own pick' : `via ${teamName(p.orig)}`} size={14} />
                  {a && (
                    <span className="num" style={{ fontWeight: 700, fontSize: 13 }}>
                      {num(a)}
                    </span>
                  )}
                </GradCard>
              )
            })}
            {s.players.length === 0 && s.picks.length === 0 && <span className="small mute">Nothing</span>}
          </div>
        ))}
      </div>
      {t.status === 'proposed' && onAnswered && context && <OfferActions t={t} leagueId={context.league.league_id} myRosterId={me} here showRead onAnswered={onAnswered} />}
      {graded && <GradeLine graded={graded} me={me} teamName={teamName} />}
    </div>
  )
}

/** A completed trade's grade under its card: who came out ahead on your sheet and on the market. */
function GradeLine({ graded, me, teamName }: { graded: Graded; me: number | null; teamName: (rid: number) => string }) {
  if (!graded.grade)
    return graded.multi || graded.missing.length ? (
      <span className="small mute">{graded.multi ? 'A three-team trade: Monte doesn’t grade these.' : `No grade: Monte has no value today for ${graded.missing.join(', ')}.`}</span>
    ) : null
  const g = gradeText(graded.grade, teamName, me)
  return (
    <div className="row" style={{ gap: 10, alignItems: 'baseline', flexWrap: 'wrap', paddingTop: 10, borderTop: '1px solid var(--surf2)' }}>
      <span style={{ fontWeight: 700, color: `var(--${g.tone === 'mute' ? 'ink2' : g.tone})` }}>{g.title}</span>
      <span className="small mute" style={{ flex: 1, minWidth: 240 }}>
        {g.line}
      </span>
    </div>
  )
}

/** One of your pending claims, with its bid to change and a cancel that asks first. */
function ClaimCard({ m, desk, onChanged }: { m: WaiverMove; desk: WaiverDesk; onChanged: () => void }) {
  const { context, openPlayer, showToast, settingsSaved } = useApp()
  const [mode, setMode] = useState<'view' | 'bid' | 'cancel' | 'busy'>('view')
  const [bidText, setBidText] = useState(String(m.bid ?? 0))
  const [error, setError] = useState<string | null>(null)
  const leagueId = context?.league.league_id
  const rosterId = context?.myRosterId ?? null
  const faab = desk.faab
  const bid = bidText.trim() === '' ? null : Number(bidText)
  const bad = faab ? bidProblem(bid, faab) : null
  const ref = leagueId && rosterId != null ? { leagueId, rosterId, transactionId: m.id } : null
  const finish = async (r: Awaited<ReturnType<typeof window.monte.cancelWaiverClaim>>, done: string) => {
    if (r.ok) {
      showToast(r.value.mismatch ?? done)
      setMode('view')
      return onChanged()
    }
    setError(r.error)
    if (r.needsConnect) settingsSaved(await window.monte.getSettings())
    setMode('view')
  }
  const cancel = async () => {
    if (!ref) return
    setMode('busy')
    setError(null)
    await finish(await window.monte.cancelWaiverClaim(ref), `Claim on ${m.adds[0]?.name ?? 'him'} cancelled`)
  }
  const saveBid = async () => {
    if (!ref || bid == null) return
    setMode('busy')
    setError(null)
    await finish(await window.monte.updateWaiverBid(ref, bid), `Bid changed to $${bid}`)
  }
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()
  return (
    <div className="stack" style={{ gap: 6 }}>
      <GradCard div color="var(--acc)" minHeight={60} onClick={m.adds[0] ? () => openPlayer(m.adds[0].id, m.adds[0].name) : undefined} style={{ gap: 12 }}>
        {m.adds[0] && <Headshot id={m.adds[0].id} name={m.adds[0].name} size={38} />}
        <Stack2 title={moveTitle(m)} sub={moveDrop(m)} size={15} />
        <span className="row" style={{ gap: 6, flex: 'none' }} onClick={stop}>
          {mode === 'bid' ? (
            <>
              <label className="field on-surf" style={{ width: 80, minHeight: 34 }}>
                <input inputMode="numeric" aria-label="New bid in dollars" value={bidText} autoFocus onChange={e => setBidText(e.target.value)} onKeyDown={e => e.key === 'Enter' && !bad && void saveBid()} />
              </label>
              <Btn size="sm" kind="primary" label="Save" disabled={!!bad} onClick={() => void saveBid()} />
              <Btn size="sm" label="Back" onClick={() => setMode('view')} />
            </>
          ) : mode === 'cancel' ? (
            <>
              <Btn size="sm" kind="primary" label="Cancel claim" onClick={() => void cancel()} />
              <Btn size="sm" label="Keep it" onClick={() => setMode('view')} />
            </>
          ) : mode === 'busy' ? (
            <span className="small mute">Sending…</span>
          ) : (
            <>
              {faab && <Btn size="sm" label={`$${m.bid ?? 0}`} title="Change the bid" onClick={() => setMode('bid')} />}
              <Btn size="sm" label="Cancel" onClick={() => setMode('cancel')} />
            </>
          )}
        </span>
      </GradCard>
      {mode === 'bid' && bad && bidText.trim() !== '' && <span className="small" style={{ color: 'var(--neg)' }}>{bad}</span>}
      {mode === 'cancel' && <span className="small mute">Cancel this claim in Sleeper? It can't be undone, but you can claim him again.</span>}
      {error && <ErrorBox message={error} />}
    </div>
  )
}

/** My team › Roster, at the bottom: your open waiver claims and your open trade offers, both ways. */
export function MyMoves() {
  const { context, settings, setSettings, showToast } = useApp()
  const trades = useLoad(id => window.monte.leagueTrades(id))
  const waivers = useLoad(id => window.monte.waiverDesk(id, settings.userId ?? ''))
  const me = context?.myRosterId ?? null
  const lt = trades.res?.ok ? trades.res.value : null
  const desk = waivers.res?.ok ? waivers.res.value : null
  // Offers you've marked resolved on League › Trades are settled here too.
  const leagueId = context?.league.league_id
  const marks = tradeMarks(settings, leagueId)
  const all = (lt?.pending ?? []).filter(t => me != null && t.sides.some(s => s.rosterId === me))
  const offers = all.filter(t => !marks.has(t.id) && !lapsed(t))
  const gone = all.filter(t => !marks.has(t.id) && lapsed(t))
  const resolved = all.filter(t => marks.has(t.id)).length
  const mark = (t: TradeTx, m: TradeMark | null) => {
    if (!leagueId || !m) return
    void setSettings({ resolvedTrades: resolveTrade(settings, leagueId, t.id, m) })
    showToast(`Marked ${markLabel(m).toLowerCase()}. Nothing was sent to Sleeper.`)
  }
  const claims = desk?.pending ?? []
  const reload = () => {
    trades.load()
    waivers.load()
  }
  return (
    <div className="stack" style={{ gap: 18, paddingTop: 10 }}>
      <section className="stack" style={{ gap: 8 }}>
        <span className="title-l">
          Waiver claims <span className="mute">{claims.length}</span>
        </span>
        {!waivers.res && <Loading label="Reading your claims…" />}
        {desk && claims.map(m => <ClaimCard key={m.id} m={m} desk={desk} onChanged={reload} />)}
        {desk && !claims.length && <span className="small mute">{desk.pendingNote ?? 'No open claims.'}</span>}
        {waivers.res && !waivers.res.ok && <span className="small mute">Couldn’t read your claims: {waivers.res.error}</span>}
      </section>
      <section className="stack" style={{ gap: 8 }}>
        <span className="title-l">
          Open trades <span className="mute">{offers.length}</span>
        </span>
        {!trades.res && <Loading label="Reading your offers…" />}
        {offers.map(t => (
          <TradeCard key={t.id} t={t} onAnswered={reload} onMark={m => mark(t, m)} />
        ))}
        {lt && !offers.length && <span className="small mute">{lt.pendingNote ?? 'No open offers, sent or received.'}</span>}
        {gone.length > 0 && (
          <>
            <span className="label" style={{ paddingTop: 8 }}>
              Expired, still listed in Sleeper · {gone.length}
            </span>
            {gone.map(t => (
              <TradeCard key={t.id} t={t} onAnswered={reload} onMark={m => mark(t, m)} />
            ))}
          </>
        )}
        {resolved > 0 && (
          <span className="small mute">
            {resolved} more {resolved === 1 ? 'is' : 'are'} still open in Sleeper but marked resolved by you: see League › Trades to undo.
          </span>
        )}
        {trades.res && !trades.res.ok && <span className="small mute">Couldn’t read your offers: {trades.res.error}</span>}
        {[...offers, ...gone].some(t => t.seen != null) && (
          <span className="small mute">Seen means they’ve read your DM with them since the offer went out: Sleeper doesn’t say whether an offer itself was opened.</span>
        )}
      </section>
    </div>
  )
}

/** One block of settings: a title over label / value lines. */
function RuleCard({ s }: { s: RuleSection }) {
  return (
    <div className="card stack" style={{ gap: 0, breakInside: 'avoid', marginBottom: 20 }}>
      <span className="title-l" style={{ paddingBottom: 6 }}>
        {s.title}
      </span>
      {s.rows.map((r, i) => (
        <div key={r.label + i} className="row" style={{ gap: 16, alignItems: 'baseline', justifyContent: 'space-between', padding: '7px 0', borderTop: i ? '1px solid var(--surf2)' : undefined }}>
          <span className="sub" style={{ flex: 'none' }}>
            {r.label}
          </span>
          <span className="num" style={{ fontWeight: 600, textAlign: 'right', textWrap: 'pretty' }}>
            {r.value}
          </span>
        </div>
      ))}
    </div>
  )
}

/** Rules: the league's settings as Sleeper holds them. How it's set up, then everything that scores. */
export function Rules() {
  const { res, busy, load } = useLoad(id => window.monte.leagueRules(id))
  const rules = res?.ok ? res.value : null
  return (
    <div className="stack" style={{ gap: 16, maxWidth: 980 }}>
      <TabHead title="League settings" sub={rules?.summary.join(' · ')} busy={busy} onRefresh={load} />
      {res && !res.ok && <ErrorBox message={res.error} onRetry={load} />}
      {!res && <Loading label="Reading the league’s settings…" />}
      {rules && (
        <>
          <div style={{ columns: 2, columnGap: 20 }}>
            {rules.sections.map(s => (
              <RuleCard key={s.title} s={s} />
            ))}
          </div>
          <span className="title-l">Scoring</span>
          {rules.scoring.length === 0 && <div className="card mute small">Sleeper lists no scoring for this league.</div>}
          <div style={{ columns: 2, columnGap: 20 }}>
            {rules.scoring.map(s => (
              <RuleCard key={s.title} s={s} />
            ))}
          </div>
          <span className="small mute">Read from Sleeper, where the commissioner sets them. Stats worth nothing here are left out, as is scoring for kickers, defenses and IDP when the league has no slot for them.</span>
        </>
      )}
    </div>
  )
}
