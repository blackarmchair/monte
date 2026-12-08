// The league schedule. League's Matchups tab: one week's pairs at a time (this week first, as the
// live Matchups view), final scores for weeks played and the pick-odds sim's win chance for the rest. Team's Schedule pill: one
// team's season, opponent by opponent. Click a team for its page.
import { useEffect, useMemo, useState } from 'react'
import { simWinPct, teamSchedule, type LeagueSchedule, type SchedSide, type TeamGame } from '@shared/schedule'
import { winLabel } from '@shared/leagueWeek'
import type { Result } from '@shared/types'
import { teamLabel } from './names'
import { useApp } from './store'
import { ErrorBox, Link, Loading, Pills, RING_SOFT, TeamAvatar } from './ui'
import { Matchups } from './LeagueTabs'

// The last schedule loaded per league, so switching tabs or teams doesn't fetch again.
const cache = new Map<string, Result<LeagueSchedule>>()

export function useSchedule() {
  const { context, bbBase, runBB, hide, sheet } = useApp()
  const leagueId = context?.league.league_id
  const [tick, setTick] = useState(0)
  const [res, setRes] = useState<Result<LeagueSchedule> | null>(() => (leagueId ? cache.get(leagueId) ?? null : null))
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!leagueId) return
    const hit = cache.get(leagueId)
    if (!tick && hit?.ok) return setRes(hit)
    let live = true
    setBusy(true)
    void window.monte.leagueSchedule(leagueId).then(r => {
      cache.set(leagueId, r)
      if (!live) return
      setRes(r)
      setBusy(false)
    })
    return () => {
      live = false
    }
  }, [leagueId, tick])
  // The odds for games not yet played come from the sim; start it if this league has none yet.
  useEffect(() => {
    if (leagueId && sheet && !bbBase.result && !bbBase.busy && !bbBase.error) runBB()
  }, [leagueId, !!sheet]) // eslint-disable-line react-hooks/exhaustive-deps
  const s = res?.ok ? res.value : null
  const name = (rid: number) => (hide ? teamLabel(rid) : s?.teams[rid]?.name ?? teamLabel(rid))
  const avatar = (rid: number) => (hide ? null : s?.teams[rid]?.avatar ?? null)
  // The sim leaves out the week it counts as under way (the one after a week whose games are all
  // over, until Sleeper moves on). That week's chances come from its matchups instead, on Sleeper's projections.
  const sim = bbBase.result?.weekWinPct
  const gapWeek = bbBase.result ? s?.weeks.find(w => w.state !== 'final' && !sim?.[w.week])?.week ?? null : null
  const [gap, setGap] = useState<{ week: number; pct: Record<number, number> } | null>(null)
  useEffect(() => {
    if (!leagueId || gapWeek == null) return setGap(null)
    let live = true
    void window.monte.leagueWeek(leagueId, gapWeek).then(r => {
      if (live && r.ok) setGap({ week: gapWeek, pct: Object.fromEntries(r.value.matchups.flatMap(m => m.sides.map(x => [x.rosterId, x.winPct] as const))) })
    })
    return () => {
      live = false
    }
  }, [leagueId, gapWeek])
  const winPct = (week: number, rid: number) => simWinPct(sim, week, rid) ?? (gap?.week === week ? gap.pct[rid] ?? null : null)
  return { res, s, busy, load: () => setTick(x => x + 1), name, avatar, winPct, simBusy: !!bbBase.busy }
}

const fmt = (x: number) => x.toFixed(2)
const pct = winLabel

/** League › Matchups: every week of the season from one row of week buttons; this week is the live view. */
export function Schedule() {
  const { context, openTeam } = useApp()
  const me = context?.myRosterId ?? null
  const { res, s, busy, load, name, avatar, winPct, simBusy } = useSchedule()
  const [pick, setPick] = useState<number | null>(null)
  const week = pick ?? (s?.currentWeek && s.weeks.some(w => w.week === s.currentWeek) ? s.currentWeek : s?.weeks.find(w => w.state !== 'final')?.week ?? s?.weeks.at(-1)?.week ?? null)
  const w = s?.weeks.find(x => x.week === week) ?? null
  // Yours first, on the left.
  const games = useMemo(
    () =>
      (w?.games ?? [])
        .map(g => (g.sides[1].rosterId === me ? { ...g, sides: [g.sides[1], g.sides[0]] as [SchedSide, SchedSide] } : g))
        .sort((a, b) => Number(b.sides[0].rosterId === me) - Number(a.sides[0].rosterId === me)),
    [w, me],
  )

  if (res && !res.ok) return <ErrorBox message={res.error} onRetry={load} />
  if (!s) return <Loading label="Reading the schedule…" />
  if (!s.weeks.length) return <div className="mute">This league has no regular-season weeks.</div>
  const sub = w?.state === 'final' ? 'Final' : w?.state === 'current' ? 'This week' : 'Upcoming'
  const weeks = <Pills value={String(week)} onChange={v => setPick(Number(v))} options={s.weeks.map(x => ({ value: String(x.week), label: x.week === s.currentWeek ? `${x.week} •` : String(x.week) }))} />
  // This week is played live: scores, win chances that move, and each side's starters.
  if (w?.state === 'current')
    return (
      <div className="stack" style={{ gap: 14 }}>
        {weeks}
        <Matchups />
      </div>
    )
  return (
    <div className="stack" style={{ gap: 14, maxWidth: 980 }}>
      {/* The week buttons stay put from week to week; the heading under them is what changes. */}
      {weeks}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <span className="title-l">
          Week {week} <span className="mute" style={{ fontWeight: 500 }}>· {sub}</span>
        </span>
        <Link label={busy ? 'Refreshing…' : 'Refresh'} onClick={load} />
      </div>
      {games.length === 0 && <div className="mute">No head-to-head games this week.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))', gap: 10 }}>
        {games.map(g => {
          const final = w!.state === 'final'
          const [a, b] = g.sides
          const pa = final ? null : winPct(w!.week, a.rosterId)
          return (
            <div key={g.id} className="stack" style={{ gap: 4, padding: '10px 14px', borderRadius: 6, background: 'var(--card)', boxShadow: a.rosterId === me ? RING_SOFT : undefined }}>
              {g.sides.map((x, i) => {
                const other = g.sides[1 - i]
                const won = final && x.points != null && other.points != null && x.points > other.points
                const p = pa == null ? null : i === 0 ? pa : 1 - pa
                return (
                  <button key={x.rosterId} className="row" onClick={() => openTeam(x.rosterId, name(x.rosterId))} style={{ gap: 12, padding: '4px 0', textAlign: 'left' }}>
                    <TeamAvatar rid={x.rosterId} name={name(x.rosterId)} size={34} src={avatar(x.rosterId)} />
                    <span className="trunc" style={{ flex: 1, minWidth: 0, fontWeight: final && !won ? 500 : 700, color: final && !won ? 'var(--ink2)' : 'var(--ink)' }}>
                      {name(x.rosterId)}
                    </span>
                    {final ? (
                      <span className="num" style={{ fontSize: 17, fontWeight: 700, color: won ? 'var(--ink)' : 'var(--mute)' }}>
                        {x.points == null ? '—' : fmt(x.points)}
                      </span>
                    ) : (
                      <span className="num" style={{ fontWeight: 700, color: p != null && p > 0.5 ? 'var(--pos)' : 'var(--mute)' }}>
                        {p == null ? (simBusy ? '…' : '') : pct(p)}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
      <div className="small mute">
        {w?.state === 'final'
          ? 'Click a team for its page.'
          : games.some(g => winPct(w!.week, g.sides[0].rosterId) != null)
          ? 'Win % is the share of Pick odds simulations each team won that week. Click a team for its page.'
          : simBusy
          ? 'Simulating the rest of the season for each game’s win chance…'
          : 'Win chances come from Pick odds: open Picks to run it. Click a team for its page.'}
      </div>
    </div>
  )
}

/** Team › Schedule: one team's regular season. */
export function TeamSchedule({ rid }: { rid: number }) {
  const { openTeam, context } = useApp()
  const { res, s, load, name, avatar, winPct, simBusy } = useSchedule()
  const record = (r: number) => {
    const x = context?.rosters.find(q => q.roster_id === r)
    return x ? `${x.wins}-${x.losses}` : ''
  }
  if (res && !res.ok) return <ErrorBox message={res.error} onRetry={load} />
  if (!s) return <Loading label="Reading the schedule…" />
  const games = teamSchedule(s, rid)
  if (!games.length) return <div className="mute">No regular-season games on Sleeper’s schedule.</div>
  const done = games.filter(g => g.result)
  const rec = ['W', 'L', 'T'].map(r => done.filter(g => g.result === r).length)
  return (
    <div className="stack" style={{ gap: 8, maxWidth: 860 }}>
      {/* One column, top to bottom: the season reads in order. */}
      {games.map(g => (
        <TeamGameRow key={g.week} g={g} name={name(g.opp)} avatar={avatar(g.opp)} record={record(g.opp)} p={g.state === 'final' ? null : winPct(g.week, rid)} simBusy={simBusy} onOpen={() => openTeam(g.opp, name(g.opp))} />
      ))}
      <div className="small mute">
        {done.length ? `${rec[0]}-${rec[1]}${rec[2] ? `-${rec[2]}` : ''} in ${done.length} final game${done.length === 1 ? '' : 's'}. ` : ''}
        {games.some(g => !g.result) ? 'Win % for games still to play is the share of Pick odds simulations this team won that week.' : ''}
      </div>
    </div>
  )
}

/** One week of a team's season: the week on a tile, the opponent, then how it went (the result and
 *  both scores, the winner's larger) or how it's likely to go (the win chance as a green and orange bar). */
function TeamGameRow({ g, name, avatar, record, p, simBusy, onOpen }: { g: TeamGame; name: string; avatar: string | null; record: string; p: number | null; simBusy: boolean; onOpen: () => void }) {
  const now = g.state === 'current'
  const won = g.result === 'W'
  const tone = won ? 'var(--pos)' : g.result === 'L' ? 'var(--neg)' : 'var(--ink2)'
  const score = (x: number | null | undefined, big: boolean) => (
    <span className="numx" style={{ fontSize: big ? 30 : 21, color: big ? 'var(--ink)' : 'var(--mute)' }}>
      {fmt(x ?? 0)}
    </span>
  )
  return (
    <button className="pblock" onClick={onOpen} style={{ height: 68, boxShadow: now ? RING_SOFT : undefined }}>
      <span className="stack" style={{ flex: 'none', width: 68, alignItems: 'center', justifyContent: 'center', background: now ? 'var(--acc)' : 'var(--surf2)', color: now ? 'var(--acc-ink)' : 'var(--ink)' }}>
        <span className="cap" style={{ fontSize: 12, opacity: 0.8 }}>
          Week
        </span>
        <span className="numx" style={{ fontSize: 30 }}>
          {g.week}
        </span>
      </span>
      <span className="row" style={{ flex: 1, minWidth: 0, gap: 12, padding: '0 16px' }}>
        <TeamAvatar rid={g.opp} name={name} size={40} src={avatar} />
        <span className="stack" style={{ minWidth: 0, gap: 2 }}>
          <span className="trunc" style={{ fontWeight: 700, fontSize: 16 }}>
            {name}
          </span>
          <span className="small mute">{[record, now ? 'This week' : g.state === 'final' ? 'Final' : 'Upcoming'].filter(Boolean).join(' · ')}</span>
        </span>
      </span>
      {g.result ? (
        <span className="row" style={{ gap: 12, paddingRight: 18 }}>
          <span className="row" style={{ gap: 8, alignItems: 'baseline' }}>
            {score(g.me, won || g.result === 'T')}
            <span className="mute">–</span>
            {score(g.them, !won)}
          </span>
          <span className="cap" style={{ width: 34, padding: '3px 0', borderRadius: 4, textAlign: 'center', fontSize: 18, background: tone, color: 'var(--on-color)' }}>
            {g.result}
          </span>
        </span>
      ) : (
        <span className="stack" style={{ width: 220, gap: 5, paddingRight: 18, justifyContent: 'center' }}>
          {p == null ? (
            // No sim to read a chance from: say so, rather than a label beside a dash.
            <span className="small mute" style={{ textAlign: 'right' }}>
              {simBusy ? 'Simulating…' : 'Win chance comes with Pick odds'}
            </span>
          ) : (
            <span className="row" style={{ justifyContent: 'space-between' }}>
              <span className="small mute">to win</span>
              <span className="numx" style={{ fontSize: 24, color: p > 0.5 ? 'var(--pos)' : 'var(--acc)' }}>
                {pct(p)}
              </span>
            </span>
          )}
          {p != null && (
            <span style={{ display: 'flex', height: 8, borderRadius: 3, overflow: 'hidden' }}>
              <span style={{ width: `${Math.round(p * 100)}%`, background: p >= 0.5 ? 'var(--pos)' : 'var(--acc)' }} />
              <span style={{ flex: 1, background: p >= 0.5 ? 'var(--acc)' : 'var(--pos)' }} />
            </span>
          )}
        </span>
      )}
    </button>
  )
}
