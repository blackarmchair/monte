// My team's live parts on desktop, the same as the phone's: your game as two slabs whose widths are
// the win chance (the favourite's in the accent), the player block (his portrait flush on a panel
// of his NFL team's colour), the opponent's starters and the league's other games. Scores come from
// the league's matchups, and each player's game line from the NFL week's scores.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { canPlace, hasKickedOff, isFinal, matchupPollMs, place, winLabel, type LeagueWeek, type MatchPlayer, type MatchSide } from '@shared/leagueWeek'
import { teamLabel } from '@shared/names'
import { gameLine, gamesByTeam, type NflScore } from '@shared/nflLive'
import type { Result } from '@shared/types'
import { useApp } from './store'
import { Btn, ErrorBox, headshotUrl, Link, Loading, nflColor, Notice, RING, RING_THIN, TeamAvatar } from './ui'

/** Your game in a week (this week unless `week` says another), re-read while it is live: both sides, and every NFL game by team. */
export function useMyMatchup(week?: number) {
  const { context } = useApp()
  const leagueId = context?.league.league_id
  const rid = context?.myRosterId ?? null
  const [res, setRes] = useState<Result<LeagueWeek> | null>(null)
  const [games, setGames] = useState<Record<string, NflScore>>({})
  const load = useCallback(() => {
    if (!leagueId) return
    void window.monte.leagueWeek(leagueId, week).then(setRes)
    void window.monte.nflWeek(week).then(r => r.ok && setGames(gamesByTeam(r.value.games)))
  }, [leagueId, week])
  useEffect(() => {
    setRes(null)
    load()
  }, [load])
  const lw = res?.ok ? res.value : null
  const pollMs = matchupPollMs(lw)
  useEffect(() => {
    if (!pollMs) return
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), pollMs)
    return () => clearInterval(timer)
  }, [pollMs, load])
  const mine = lw?.matchups.find(m => m.sides.some(s => s.rosterId === rid))
  const me = mine?.sides.find(s => s.rosterId === rid) ?? null
  const opp = mine?.sides.find(s => s.rosterId !== rid) ?? null
  const others = (lw?.matchups ?? []).filter(m => m !== mine)
  return { res, lw, me, opp, others, games, load }
}

export type BoardSide = { name: string; record?: string; score: string; sub: string; win: number | null }

/** Two slabs side by side, as wide as each side's chance to win (kept between 30% and 70%). */
export function Scoreboard({ you, them }: { you: BoardSide; them: BoardSide | null }) {
  const win = you.win
  const share = them && win != null ? Math.max(0.3, Math.min(0.7, win)) : them ? 0.5 : 1
  // With no win chance to go by (a week already played), whoever has more points leads.
  const youLead = win != null ? win >= 0.5 : !them || Number(you.score) >= Number(them.score)
  const slab = (s: BoardSide, lead: boolean, flex: number, right: boolean) => (
    <div className={`slab${lead ? ' lead' : ''}${right ? ' right' : ''}`} style={{ flex }}>
      <span className="cap trunc" style={{ fontSize: 16, maxWidth: '100%' }}>
        {[s.name, s.record].filter(Boolean).join(' · ')}
      </span>
      <span className="numx" style={{ fontSize: 84 }}>
        {s.score}
      </span>
      <span className="slab-sub">{[s.win != null ? `${winLabel(s.win)} to win` : null, s.sub].filter(Boolean).join(' · ')}</span>
    </div>
  )
  return (
    <div className="board" role="group" aria-label={`${you.name} ${you.score}${them ? `, ${them.name} ${them.score}` : ''}`}>
      {slab(you, youLead, share, false)}
      {them && slab(them, !youLead, 1 - share, true)}
    </div>
  )
}

/** A portrait flush in a panel of the team's colour: the left end of a player block. */
export function Portrait({ id, team, w, badge, badgeOn }: { id: string | null | undefined; team: string | null | undefined; w: number; badge?: string; badgeOn?: boolean }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className="portrait" style={{ width: w, background: id ? nflColor(team) : undefined }} aria-hidden>
      {!!id && !failed && <img src={headshotUrl(id)} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} />}
      {!!badge && <span className={`cap${badgeOn ? ' on' : ''}`}>{badge}</span>}
    </span>
  )
}

/** A player as a block: portrait panel, name over his game line, then points (or the projection, grey, before his game). */
export function PlayerBlock(props: {
  id: string | null
  team: string | null
  name: ReactNode
  badge?: string
  line: string
  live?: boolean
  /** a click on the game line (not the rest of the block): opens his game */
  onLine?: () => void
  big: string
  dimBig?: boolean
  small?: string
  cue?: string
  state?: 'idle' | 'on' | 'cand' | 'dim'
  height?: number
  /** the other side's: portrait on the right, points on the left, so the two lineups face each other */
  mirror?: boolean
  onClick?: () => void
  title?: string
}) {
  const h = props.height ?? 58
  const state = props.state ?? 'idle'
  const m = !!props.mirror
  const style = { height: h, boxShadow: state === 'on' ? RING : state === 'cand' ? RING_THIN : undefined, opacity: state === 'dim' ? 0.35 : 1, flexDirection: m ? ('row-reverse' as const) : ('row' as const) }
  const body = (
    <>
      <Portrait id={props.id} team={props.team} w={h + 8} badge={props.badge} badgeOn={state === 'on'} />
      <span className="stack" style={{ flex: 1, minWidth: 0, justifyContent: 'center', gap: 2, padding: '0 14px', alignItems: m ? 'flex-end' : 'stretch' }}>
        <span className="row" style={{ gap: 6, minWidth: 0, maxWidth: '100%' }}>
          {props.name}
        </span>
        <span className="row" style={{ gap: 6, minWidth: 0, maxWidth: '100%', flexDirection: m ? 'row-reverse' : 'row' }}>
          {props.live && <span className="cap live-tag">Live</span>}
          {props.onLine ? (
            // Not a <button>: the block itself may be one, and buttons don't nest.
            <span
              className="small trunc game-line"
              role="link"
              tabIndex={0}
              title="Open this game"
              style={{ color: props.live ? 'var(--ink2)' : 'var(--mute)' }}
              onClick={e => {
                e.stopPropagation()
                props.onLine!()
              }}
              onKeyDown={e => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                e.stopPropagation()
                props.onLine!()
              }}
            >
              {props.line}
            </span>
          ) : (
            <span className="small mute trunc">{props.line}</span>
          )}
        </span>
      </span>
      {!!props.cue && (
        <span className="cap" style={{ alignSelf: 'center', fontSize: 14, color: 'var(--acc)' }}>
          {props.cue}
        </span>
      )}
      {!!props.small && (
        <span className="small mute num" style={{ alignSelf: 'center', padding: m ? '0 10px 0 0' : '0 0 0 10px', fontWeight: 600 }}>
          {props.small}
        </span>
      )}
      <span className="numx" style={{ alignSelf: 'center', width: 76, textAlign: m ? 'left' : 'right', padding: m ? '0 0 0 16px' : '0 16px 0 0', fontSize: 30, color: props.dimBig ? 'var(--mute)' : 'var(--ink)' }}>
        {props.big}
      </span>
    </>
  )
  return props.onClick ? (
    <button className="pblock" style={style} onClick={props.onClick} title={props.title}>
      {body}
    </button>
  ) : (
    <div className="pblock" style={style} title={props.title}>
      {body}
    </div>
  )
}

/** The numbers on a matchup player's block. Points once his game has started, his projection (grey)
 *  before it. With nothing to show (a bye, an empty slot, or a finished game he had no part in and no
 *  projection for) the slot holds a quiet dash and no "proj" label, never a row of zeros. */
export function sideNumbers(p: MatchPlayer | undefined): { big: string; small: string; dim: boolean } {
  if (!p || p.state === 'empty' || p.state === 'bye') return { big: '–', small: '', dim: true }
  if (p.state === 'pre') return { big: p.proj.toFixed(1), small: p.proj > 0 ? 'proj' : '', dim: true }
  if (p.points === 0 && p.proj === 0) return { big: '–', small: '', dim: true }
  return { big: p.points.toFixed(1), small: p.proj > 0 ? `proj ${p.proj.toFixed(1)}` : '', dim: false }
}

/** One of the other side's starters, as the same block: points, or his projection before his game. */
export function OpponentBlock({ p, games, onOpen, onGame, bench }: { p: MatchPlayer; games: Record<string, NflScore>; onOpen: (id: string, name: string) => void; onGame: (id: string) => void; bench?: boolean }) {
  const empty = p.state === 'empty'
  const game = gameLine(p.team, games)
  const n = sideNumbers(p)
  return (
    <PlayerBlock
      id={empty ? null : p.id}
      team={p.team}
      badge={p.pos}
      mirror
      height={bench ? 52 : 58}
      name={
        <span className="trunc" style={{ fontWeight: 700, color: empty ? 'var(--mute)' : bench ? 'var(--ink2)' : 'var(--ink)' }}>
          {empty ? 'Empty' : p.name}
        </span>
      }
      line={empty ? '' : p.state === 'bye' ? 'Bye week' : game.text}
      live={game.live}
      onLine={!empty && p.state !== 'bye' && game.game ? () => onGame(game.game!.id) : undefined}
      big={n.big}
      dimBig={n.dim}
      small={n.small}
      onClick={empty ? undefined : () => onOpen(p.id, p.name)}
    />
  )
}

/** The league's other games this week: each side with its avatar, the score that's behind set smaller and grey. */
export function AroundLeague({ others, hide }: { others: LeagueWeek['matchups']; hide: boolean }) {
  if (!others.length) return null
  const label = (s: MatchSide) => (hide ? teamLabel(s.rosterId) : s.team)
  return (
    <section className="stack" style={{ gap: 8 }}>
      <span className="title-l">Around the league</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))', gap: 8 }}>
        {others.map(m => {
          const started = hasKickedOff(m.sides)
          const score = (s: MatchSide) => (started ? s.points : s.projected)
          const side = (s: MatchSide, o: MatchSide, right: boolean) => {
            const ahead = score(s) >= score(o)
            return (
              <span className="row" style={{ flex: 1, minWidth: 0, gap: 10, flexDirection: right ? 'row-reverse' : 'row' }}>
                <TeamAvatar rid={s.rosterId} name={label(s)} size={32} src={hide ? null : s.avatar} />
                <span className="trunc" style={{ flex: 1, minWidth: 0, textAlign: right ? 'right' : 'left', fontWeight: 700, color: ahead ? 'var(--ink)' : 'var(--mute)' }}>
                  {label(s)}
                </span>
                <span className="numx" style={{ fontSize: ahead ? 26 : 19, color: ahead ? 'var(--ink)' : 'var(--mute)' }}>
                  {score(s).toFixed(1)}
                </span>
              </span>
            )
          }
          return (
            <div key={m.id} className="row" style={{ gap: 10, minHeight: 52, padding: '0 12px', borderRadius: 6, background: 'var(--surf)', fontSize: 14 }}>
              {side(m.sides[0], m.sides[1], false)}
              <span className="mute">–</span>
              {side(m.sides[1], m.sides[0], true)}
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** "‹ Week 13 ›": step My team's Matchup through the season. `week` null is the current one. */
export function WeekNav({ week, current, last = 18, onChange }: { week: number | null; current: number; last?: number; onChange: (w: number | null) => void }) {
  const shown = week ?? current
  const go = (d: number) => {
    const next = Math.max(1, Math.min(last, shown + d))
    onChange(next === current ? null : next)
  }
  const arrow = (label: string, d: number, title: string) => (
    <button onClick={() => go(d)} title={title} aria-label={title} disabled={shown + d < 1 || shown + d > last} style={{ width: 40, height: 40, borderRadius: 6, background: 'var(--surf)', fontSize: 18, textAlign: 'center', opacity: shown + d < 1 || shown + d > last ? 0.4 : 1 }}>
      {label}
    </button>
  )
  return (
    <div className="row" style={{ gap: 8 }}>
      {arrow('‹', -1, 'Earlier week')}
      <span className="title-l num" style={{ minWidth: 104, textAlign: 'center', fontSize: 22 }}>
        Week {shown}
      </span>
      {arrow('›', 1, 'Later week')}
      {week != null && <Link label="This week" onClick={() => onChange(null)} />}
    </div>
  )
}

const SLOT_SHORT: Record<string, string> = { SUPER_FLEX: 'SF', FLEX: 'FLX', REC_FLEX: 'FLX', WRRB_FLEX: 'FLX', IDP_FLEX: 'IDP' }

/**
 * My team › Matchup for a week other than this one (and for this one when there is no sheet). A
 * week already played reads back as it finished. Any other shows both lineups as they are set now,
 * on Sleeper's projections (the sheet's boards only cover this week), and yours can be changed:
 * click a player, then where he goes, then Set in Sleeper. Players whose games have started stay put.
 */
export function OtherWeek({ head, week }: { head: ReactNode; week: number }) {
  const { context, hide, openPlayer, openGame, guest, showToast } = useApp()
  const live = useMyMatchup(week)
  const { lw, me, opp } = live
  const future = !!lw && lw.week > (lw.currentWeek ?? lw.week)
  // Still to play, at least in part: this week (when there is no sheet to set it from) or a later one.
  const open = !!lw && lw.week >= (lw.currentWeek ?? lw.week)
  const slots = lw?.slots ?? []
  const [lineup, setLineup] = useState<string[] | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [push, setPush] = useState<{ busy: boolean; error: string | null; note: string | null }>({ busy: false, error: null, note: null })
  useEffect(() => {
    setLineup(null)
    setSel(null)
    setPush({ busy: false, error: null, note: null })
  }, [week, context?.league.league_id])
  const players = useMemo(() => new Map([...(me?.starters ?? []), ...(me?.bench ?? [])].map(p => [p.id, p] as const)), [me])
  const read = useMemo(() => (me?.starters ?? []).map(p => p.id), [me])
  const now = lineup ?? read
  const changed = now.some((id, i) => id !== read[i])
  const canEdit = open && !guest && slots.length === read.length
  const rule = { slots, lineup: now, players }
  const selP = sel ? players.get(sel) : undefined
  const bench = [...players.values()].filter(p => !now.includes(p.id)).sort((a, b) => b.proj - a.proj)

  const tapSlot = (i: number) => {
    if (!canEdit) return
    if (selP && canPlace(rule, selP, i)) {
      setLineup(place(now, selP, i))
      return setSel(null)
    }
    setSel(now[i] !== '0' && now[i] !== sel ? now[i] : null)
  }
  const tapBench = (p: MatchPlayer) => {
    if (!canEdit) return openPlayer(p.id, p.name)
    const from = sel ? now.indexOf(sel) : -1
    // A starter is picked up: this bench player takes his slot, if it takes him.
    if (from >= 0 && canPlace(rule, p, from)) {
      setLineup(place(now, p, from))
      return setSel(null)
    }
    setSel(p.id === sel ? null : p.id)
  }
  const send = async () => {
    const leagueId = context?.league.league_id
    if (!leagueId || !me || push.busy) return
    setPush({ busy: true, error: null, note: null })
    const r = await window.monte.setLineup({ leagueId, rosterId: me.rosterId, week, expected: read, starters: now })
    if (!r.ok) return setPush({ busy: false, error: r.needsConnect ? 'Connect Sleeper in Settings to set a lineup from Monte.' : r.error, note: null })
    setPush({ busy: false, error: null, note: r.value.mismatch })
    showToast(`Week ${week} lineup set in Sleeper`)
    setLineup(null)
    live.load()
  }

  const started = !!me && !!opp && hasKickedOff([me, opp])
  const over = !!me && !!opp && isFinal([me, opp])
  const mineRec = context?.rosters.find(r => r.roster_id === me?.rosterId)
  const oppRec = context?.rosters.find(r => r.roster_id === opp?.rosterId)
  const rec = (r: typeof mineRec) => (r && !future && lw?.week === lw?.currentWeek ? `${r.wins}-${r.losses}` : undefined)
  const myProj = now.reduce((sum, id) => sum + (players.get(id)?.proj ?? 0), 0)
  const oppName = opp ? (hide ? teamLabel(opp.rosterId) : opp.team) : ''
  const board =
    me && opp
      ? {
          you: { name: guest ? (hide ? 'A friend' : guest.name) : 'You', record: rec(mineRec), score: (started ? me.points : myProj).toFixed(1), sub: over ? 'Final' : started ? '' : 'projected', win: started || changed ? null : me.winPct },
          them: { name: oppName, record: rec(oppRec), score: (started ? opp.points : opp.projected).toFixed(1), sub: over ? 'Final' : started ? '' : 'projected', win: started || changed ? null : opp.winPct },
        }
      : null
  const mineBlock = (p: MatchPlayer | undefined, badge: string, onClick: () => void, state: 'idle' | 'on' | 'cand' | 'dim', benchRow?: boolean) => {
    const empty = !p || p.state === 'empty'
    const game = gameLine(p?.team, live.games)
    const n = sideNumbers(p)
    return (
      <PlayerBlock
        id={empty ? null : p!.id}
        team={p?.team ?? null}
        badge={badge}
        height={benchRow ? 52 : 58}
        state={state}
        name={
          <span className="trunc" style={{ fontWeight: 700, color: empty ? 'var(--mute)' : benchRow ? 'var(--ink2)' : 'var(--ink)' }}>
            {empty ? 'Empty' : p!.name}
          </span>
        }
        line={empty ? (canEdit ? 'Click a bench player to fill it' : '') : p!.state === 'bye' ? 'Bye week' : p!.off ? `${game.text} · ${p!.off}` : game.text}
        live={game.live}
        onLine={!empty && game.game ? () => openGame(game.game!.id) : undefined}
        big={n.big}
        dimBig={n.dim}
        small={n.small}
        cue={state === 'cand' ? (benchRow ? 'Swap in' : 'Put here') : ''}
        onClick={empty && !canEdit ? undefined : !canEdit && p ? () => openPlayer(p.id, p.name) : onClick}
      />
    )
  }

  return (
    <div className="page stack" style={{ gap: 20 }}>
      {head}
      {live.res && !live.res.ok && <ErrorBox message={live.res.error} onRetry={live.load} />}
      {!live.res && <Loading label={`Reading week ${week}…`} />}
      {lw && !me && <div className="mute">You have no game in week {week}.</div>}
      {board && <Scoreboard you={board.you} them={board.them} />}
      {me && opp && (
        <>
          {open ? (
            <div className="card row" style={{ gap: 16, justifyContent: 'space-between', padding: '14px 18px', background: changed ? 'var(--ink)' : 'var(--surf)', color: changed ? 'var(--bg)' : 'var(--ink)' }}>
              <span style={{ fontWeight: 700, textWrap: 'pretty' }}>
                {changed
                  ? `Your week ${week} changes aren’t in Sleeper yet.`
                  : guest
                  ? `Week ${week} as the lineups are set now, on Sleeper’s projections.`
                  : canEdit
                  ? `Week ${week} as the lineups are set now, on Sleeper’s projections. Click a player, then where he should go.`
                  : `Week ${week} as the lineups are set now, on Sleeper’s projections.`}
              </span>
              <span className="row" style={{ gap: 12 }}>
                {changed && (
                  <Link
                    label="Reset"
                    onClick={() => {
                      setLineup(null)
                      setSel(null)
                    }}
                  />
                )}
                {changed && <Btn kind="primary" label={push.busy ? 'Setting…' : 'Set in Sleeper'} disabled={push.busy} onClick={send} />}
              </span>
            </div>
          ) : (
            <div className="small mute">Week {week}, as it was played. The sheet’s start and sit advice only covers the current week.</div>
          )}
          {push.error && <ErrorBox message={push.error} onRetry={send} />}
          {push.note && <Notice message={push.note} />}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', alignItems: 'start' }}>
            <div className="stack" style={{ gap: 8, paddingRight: 20 }}>
              <div className="row" style={{ gap: 10, minHeight: 40 }}>
                <TeamAvatar rid={me.rosterId} name="You" size={34} />
                <span className="title-l">{guest ? 'Lineup' : 'Your lineup'}</span>
                {sel && canEdit && <Link label="Cancel" onClick={() => setSel(null)} />}
              </div>
              {now.map((id, i) => {
                const p = players.get(id)
                const on = !!sel && id === sel
                const cand = !on && !!selP && canPlace(rule, selP, i)
                return <div key={`s${i}`}>{mineBlock(p, SLOT_SHORT[slots[i]] ?? slots[i] ?? p?.pos ?? '', () => tapSlot(i), on ? 'on' : cand ? 'cand' : sel ? 'dim' : 'idle')}</div>
              })}
              <span className="title-l" style={{ fontSize: 20, color: 'var(--mute)', padding: '14px 0 2px' }}>
                {guest ? 'Bench' : 'Your bench'}
              </span>
              {bench.map(p => {
                const on = p.id === sel
                const from = sel ? now.indexOf(sel) : -1
                const cand = !on && from >= 0 && canPlace(rule, p, from)
                return <div key={p.id}>{mineBlock(p, p.off === 'Taxi' ? 'TX' : p.off ?? p.pos, () => tapBench(p), on ? 'on' : cand ? 'cand' : sel ? 'dim' : 'idle', true)}</div>
              })}
            </div>
            <div className="stack" style={{ gap: 8, paddingLeft: 20, borderLeft: '2px solid var(--surf2)' }}>
              <div className="row" style={{ gap: 10, minHeight: 40, flexDirection: 'row-reverse' }}>
                <TeamAvatar rid={opp.rosterId} name={oppName} size={34} src={hide ? null : opp.avatar} />
                <span className="title-l trunc" style={{ textAlign: 'right' }}>
                  {oppName}
                </span>
                <span className="label" style={{ flex: 1 }}>
                  Opponent
                </span>
              </div>
              {opp.starters.map((p, i) => (
                <OpponentBlock key={`${p.id}|${i}`} p={p} games={live.games} onOpen={openPlayer} onGame={openGame} />
              ))}
              <span className="title-l" style={{ fontSize: 20, color: 'var(--mute)', padding: '14px 0 2px', textAlign: 'right' }}>
                Their bench
              </span>
              {(opp.bench ?? []).map(p => (
                <OpponentBlock key={p.id} p={p} games={live.games} onOpen={openPlayer} onGame={openGame} bench />
              ))}
            </div>
          </div>
          <AroundLeague others={live.others} hide={hide} />
        </>
      )}
    </div>
  )
}
