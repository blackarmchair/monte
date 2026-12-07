// My team's live parts on desktop, the same as the phone's: your game as two slabs whose widths are
// the win chance (the favourite's in the accent), the player block (his portrait flush on a panel
// of his NFL team's colour), the opponent's starters and the league's other games. Scores come from
// the league's matchups, and each player's game line from the NFL week's scores.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { hasKickedOff, matchupPollMs, type LeagueWeek, type MatchPlayer, type MatchSide } from '@shared/leagueWeek'
import { teamLabel } from '@shared/names'
import { gameLine, gamesByTeam, type NflScore } from '@shared/nflLive'
import type { Result } from '@shared/types'
import { useApp } from './store'
import { headshotUrl, nflColor, RING, RING_THIN, TeamAvatar } from './ui'

/** Your game this week, re-read while it is live: both sides, and every NFL game by team. */
export function useMyMatchup() {
  const { context } = useApp()
  const leagueId = context?.league.league_id
  const rid = context?.myRosterId ?? null
  const [res, setRes] = useState<Result<LeagueWeek> | null>(null)
  const [games, setGames] = useState<Record<string, NflScore>>({})
  const load = useCallback(() => {
    if (!leagueId) return
    void window.monte.leagueWeek(leagueId).then(setRes)
    void window.monte.nflWeek().then(r => r.ok && setGames(gamesByTeam(r.value.games)))
  }, [leagueId])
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
  return { lw, me, opp, others, games, load }
}

export type BoardSide = { name: string; record?: string; score: string; sub: string; win: number | null }

/** Two slabs side by side, as wide as each side's chance to win (kept between 30% and 70%). */
export function Scoreboard({ you, them }: { you: BoardSide; them: BoardSide | null }) {
  const win = you.win
  const share = them && win != null ? Math.max(0.3, Math.min(0.7, win)) : them ? 0.5 : 1
  const youLead = win == null || win >= 0.5
  const slab = (s: BoardSide, lead: boolean, flex: number, right: boolean) => (
    <div className={`slab${lead ? ' lead' : ''}${right ? ' right' : ''}`} style={{ flex }}>
      <span className="cap trunc" style={{ fontSize: 16, maxWidth: '100%' }}>
        {[s.name, s.record].filter(Boolean).join(' · ')}
      </span>
      <span className="numx" style={{ fontSize: 84 }}>
        {s.score}
      </span>
      <span className="slab-sub">{[s.win != null ? `${Math.round(s.win * 100)}% to win` : null, s.sub].filter(Boolean).join(' · ')}</span>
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

/** One of the other side's starters, as the same block: points, or his projection before his game. */
export function OpponentBlock({ p, games, onOpen, onGame, bench }: { p: MatchPlayer; games: Record<string, NflScore>; onOpen: (id: string, name: string) => void; onGame: (id: string) => void; bench?: boolean }) {
  const empty = p.state === 'empty'
  const pre = p.state === 'pre' || p.state === 'bye' || empty
  const game = gameLine(p.team, games)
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
      big={empty ? '—' : pre ? p.proj.toFixed(1) : p.points.toFixed(1)}
      dimBig={pre}
      small={pre ? (empty ? '' : 'proj') : `proj ${p.proj.toFixed(1)}`}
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
