// Games: the NFL week (every game's score, quarter and clock, and how many of your players are in
// it), and a game's page: the scoreboard, a field in perspective that plays back the play you pick
// (the latest by default: runs as arrows on the turf, passes and kicks as arcs, the ball-carrier's
// headshot where it ended), the last 20 plays with the
// fantasy points each was worth in this league, and every player's score in the game. A live game
// is read again every ten seconds.
import { memo, useEffect, useMemo, useState } from 'react'
import { FIELD_W, fieldArt, fieldCamera, playDuration, playFrame, playLegs } from '@shared/fieldView'
import { downText, kickoffText, spotText, type NflGameView, type NflPlay, type NflScore, type NflWeekView } from '@shared/nflLive'
import type { Result } from '@shared/types'
import { useApp } from './store'
import { useTrade } from './tradeModel'
import { ErrorBox, Headshot, headshotUrl, Link, Loading, nflColor, Pills, RING_SOFT, Tag, useDark } from './ui'

const LIVE_MS = 10_000
const LIST_LIVE_MS = 20_000
const IDLE_MS = 60_000
const pts = (x: number) => x.toFixed(1)
const signed = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}`

/** Calls `load` now and then on an interval; `ms` null stops it. */
function usePoll(load: () => void, ms: number | null, key: string) {
  useEffect(() => {
    load()
    if (ms == null) return
    const t = window.setInterval(load, ms)
    return () => window.clearInterval(t)
  }, [key, ms]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Who has each player in this league. */
function useOwners() {
  const { context } = useApp()
  const { teamName } = useTrade()
  const me = context?.myRosterId ?? null
  const owner = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of context?.rosters ?? []) for (const id of r.players) m.set(id, r.roster_id)
    return m
  }, [context])
  return { me, owner, mine: (id: string) => me != null && owner.get(id) === me, label: (id: string) => (owner.get(id) == null ? '' : owner.get(id) === me ? 'You' : teamName(owner.get(id))) }
}

export default function Games() {
  // Which game is open lives in the store, so a player's game line elsewhere can open one.
  const { gameId, setGameId } = useApp()
  const [week, setWeek] = useState<number | null>(null)
  return gameId ? <Game key={gameId} id={gameId} onBack={() => setGameId(null)} /> : <Week week={week} setWeek={setWeek} open={setGameId} />
}

function Week({ week, setWeek, open }: { week: number | null; setWeek: (w: number | null) => void; open: (id: string) => void }) {
  const { context } = useApp()
  const { byId } = useTrade()
  const me = context?.myRosterId ?? null
  const [res, setRes] = useState<Result<NflWeekView> | null>(null)
  const v = res?.ok ? res.value : null
  const anyLive = !!v?.games.some(g => g.state === 'live')
  const soon = !!v?.games.some(g => g.state === 'pre' && g.kickoff - Date.now() < 15 * 60 * 1000)
  usePoll(() => void window.monte.nflWeek(week ?? undefined).then(setRes), anyLive ? LIST_LIVE_MS : soon ? IDLE_MS : null, `${week}`)
  // Your players by NFL team, for "3 of yours" on a game.
  const mineByTeam = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of byId.values()) if (a.kind !== 'pick' && a.owner === me && a.team) m.set(a.team, (m.get(a.team) ?? 0) + 1)
    return m
  }, [byId, me])

  if (res && !res.ok && !v) return <ErrorBox message={res.error} onRetry={() => void window.monte.nflWeek(week ?? undefined).then(setRes)} />
  if (!v || (week != null && v.week !== week)) return <Loading label="Reading the scores…" />
  const step = (d: number) => setWeek(Math.max(1, Math.min(18, v.week + d)))
  const arrow = (label: string, d: number, title: string) => (
    <button onClick={() => step(d)} title={title} aria-label={title} disabled={v.week + d < 1 || v.week + d > 18} style={{ width: 40, height: 40, borderRadius: 6, background: 'var(--surf)', fontSize: 18, textAlign: 'center' }}>
      {label}
    </button>
  )
  return (
    <div className="page stack" style={{ gap: 20 }}>
      <div className="row" style={{ gap: 12 }}>
        {arrow('‹', -1, 'Earlier week')}
        <span className="title-l num" style={{ minWidth: 84, textAlign: 'center' }}>
          Week {v.week}
        </span>
        {arrow('›', 1, 'Later week')}
        {v.week !== v.currentWeek && <Link label="This week" onClick={() => setWeek(null)} />}
        <span style={{ flex: 1 }} />
        <span className="small mute">{anyLive ? 'Live scores, updating as they play' : v.season}</span>
      </div>
      {v.games.length === 0 && <div className="mute">No games this week.</div>}
      {/* One game a row: the room goes to where it's played, the line and what's happening. */}
      <div className="stack" style={{ gap: 8, maxWidth: 1100 }}>
        {v.games.map(g => (
          <GameCard key={g.id} g={g} mine={(mineByTeam.get(g.home) ?? 0) + (mineByTeam.get(g.away) ?? 0)} onClick={() => open(g.id)} />
        ))}
      </div>
    </div>
  )
}

/** "Q3 4:12" while it's on, "Final", or the kickoff. */
const statusText = (g: NflScore) => (g.state === 'pre' ? kickoffText(g.kickoff) : [g.period, g.clock].filter(Boolean).join(' '))

/** An NFL team's logo from Sleeper's CDN; the old colour badge only if it doesn't load. */
function TeamLogo({ team, size }: { team: string; size: number }) {
  const [bad, setBad] = useState(false)
  if (bad)
    return (
      <span style={{ width: size, padding: '3px 0', borderRadius: 4, background: nflColor(team), color: '#fff', fontWeight: 700, fontSize: Math.max(11, size * 0.3), textAlign: 'center', flex: 'none' }}>{team}</span>
    )
  return <img src={`https://sleepercdn.com/images/team_logos/nfl/${team.toLowerCase()}.png`} alt={team} width={size} height={size} draggable={false} onError={() => setBad(true)} style={{ flex: 'none', objectFit: 'contain' }} />
}

/** Timeouts left this half: three circles, filled for each one still in hand. */
function Timeouts({ left, right }: { left: number; right?: boolean }) {
  return (
    <span className="row" style={{ gap: 4, justifyContent: right ? 'flex-end' : 'flex-start' }} role="img" aria-label={`${left} timeout${left === 1 ? '' : 's'} left`} title={`${left} timeout${left === 1 ? '' : 's'} left`}>
      {[0, 1, 2].map(i => (
        <span key={i} style={{ width: 8, height: 8, borderRadius: '50%', boxSizing: 'border-box', border: '1.5px solid var(--ink2)', background: i < left ? 'var(--ink2)' : 'transparent' }} />
      ))}
    </span>
  )
}

function GameCard({ g, mine, onClick }: { g: NflScore; mine: number; onClick: () => void }) {
  const lead = g.state === 'pre' ? '' : g.homeScore > g.awayScore ? g.home : g.awayScore > g.homeScore ? g.away : ''
  const live = g.state === 'live'
  const side = (team: string, score: number, record: string, where: 'home' | 'away') => {
    const behind = g.state !== 'pre' && !!lead && lead !== team
    return (
      <span className="row" style={{ gap: 12, minHeight: 40 }}>
        <TeamLogo team={team} size={36} />
        <span className="cap" style={{ fontSize: 20, width: 46, color: behind ? 'var(--mute)' : 'var(--ink)' }}>
          {team}
        </span>
        <span className="small mute num" style={{ flex: 1 }}>
          {record}
          {g.possession === team && (
            <span title="Has the ball" style={{ marginLeft: 8, color: 'var(--acc)', fontWeight: 700 }}>
              ● ball
            </span>
          )}
        </span>
        {live && g.timeouts && <Timeouts left={g.timeouts[where]} right />}
        {g.state !== 'pre' && (
          <span className="numx" style={{ width: 54, textAlign: 'right', fontSize: behind ? 24 : 32, color: behind ? 'var(--mute)' : 'var(--ink)' }}>
            {score}
          </span>
        )}
      </span>
    )
  }
  const detail = (k: string, v: string) =>
    v ? (
      <span className="row small" style={{ gap: 8, minWidth: 0 }}>
        <span className="label" style={{ width: 58, flex: 'none' }}>
          {k}
        </span>
        <span className="trunc" style={{ color: 'var(--ink2)' }}>
          {v}
        </span>
      </span>
    ) : null
  return (
    <button className="pblock" onClick={onClick} style={{ minHeight: 104, boxShadow: live ? RING_SOFT : undefined }}>
      <span className="stack" style={{ flex: 'none', width: 132, justifyContent: 'center', gap: 4, padding: '0 16px', background: live ? 'var(--acc)' : 'var(--surf2)', color: live ? 'var(--acc-ink)' : 'var(--ink)' }}>
        {live && (
          <span className="cap" style={{ fontSize: 13 }}>
            Live
          </span>
        )}
        <span className="cap num" style={{ fontSize: g.state === 'pre' ? 17 : 22, lineHeight: 1.1 }}>
          {statusText(g)}
        </span>
        <span className="small" style={{ fontWeight: 600, opacity: 0.8 }}>
          {g.channel}
        </span>
      </span>
      <span className="stack" style={{ flex: '1 1 360px', minWidth: 0, justifyContent: 'center', gap: 4, padding: '10px 18px' }}>
        {side(g.away, g.awayScore, g.awayRecord, 'away')}
        {side(g.home, g.homeScore, g.homeRecord, 'home')}
      </span>
      <span className="stack" style={{ flex: '1 1 300px', minWidth: 0, justifyContent: 'center', gap: 4, padding: '10px 18px', borderLeft: '2px solid var(--bg)' }}>
        {live && detail('Now', [g.situation, g.redZone ? 'red zone' : ''].filter(Boolean).join(' · '))}
        {detail('Where', g.venue)}
        {detail('Weather', g.weather)}
        {detail('Line', g.line)}
        {mine > 0 && (
          <span className="cap" style={{ fontSize: 15, color: 'var(--acc)' }}>
            {mine} of yours playing
          </span>
        )}
      </span>
    </button>
  )
}

function Game({ id, onBack }: { id: string; onBack: () => void }) {
  const { context, openPlayer } = useApp()
  const leagueId = context?.league.league_id ?? ''
  const own = useOwners()
  const [res, setRes] = useState<Result<NflGameView> | null>(null)
  const [last, setLast] = useState<NflGameView | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [who, setWho] = useState<'all' | 'mine' | 'rostered'>('all')
  const load = () =>
    void window.monte.nflGame(leagueId, id).then(r => {
      setRes(r)
      if (r.ok) setLast(r.value)
    })
  const state = last?.game.state
  usePoll(load, state === 'done' ? null : state === 'live' ? LIVE_MS : IDLE_MS, `${leagueId}|${id}`)

  const back = <Link label="‹ All games" onClick={onBack} style={{ alignSelf: 'flex-start' }} />
  if (!last)
    return (
      <div className="page stack" style={{ gap: 16 }}>
        {back}
        {res && !res.ok ? <ErrorBox message={res.error} onRetry={load} /> : <Loading label="Reading the game…" />}
      </div>
    )
  const { game: g, plays, players } = last
  // The field follows the latest play with a spot until one is picked from the list.
  const shown = plays.find(p => p.id === picked) ?? plays.find(p => p.from != null) ?? null
  const list = players.filter(p => (who === 'mine' ? own.mine(p.id) : who === 'rostered' ? own.owner.has(p.id) : true))
  return (
    <div className="page stack" style={{ gap: 20 }}>
      {back}
      <Scoreboard g={g} />
      {g.state === 'pre' ? (
        <div className="mute">Kicks off {kickoffText(g.kickoff)}. The plays and scores show here once it starts.</div>
      ) : (
        <>
          <Field g={g} play={shown} following={!picked} onFollow={() => setPicked(null)} />
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(320px, 2fr)', gap: 24, alignItems: 'start' }}>
            <section className="stack" style={{ gap: 10, minWidth: 0 }}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span className="title-l">{g.state === 'live' ? 'Latest plays' : 'Last plays'}</span>
                <span className="small mute">Newest first · points in this league's scoring</span>
              </div>
              {plays.length === 0 && <div className="mute">No plays yet.</div>}
              {plays.map(p => (
                <PlayRow key={p.id} p={p} g={g} on={shown?.id === p.id} mine={own.mine} onPick={p.from != null ? () => setPicked(p.id) : undefined} />
              ))}
            </section>
            <section className="stack" style={{ gap: 10, minWidth: 0 }}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span className="title-l">Fantasy scores</span>
                <Pills
                  value={who}
                  onChange={setWho}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'mine', label: 'Yours' },
                    { value: 'rostered', label: 'Rostered' },
                  ]}
                />
              </div>
              {list.length === 0 && <div className="mute">{who === 'mine' ? 'None of yours in this game.' : who === 'rostered' ? 'Nobody rostered has played yet.' : 'No stats yet.'}</div>}
              {list.map(p => (
                <button
                  key={p.id}
                  className="gcard"
                  onClick={() => openPlayer(p.id, p.name)}
                  style={{ minHeight: 56, padding: '8px 14px', borderRadius: 6, gap: 12, textAlign: 'left', boxShadow: own.mine(p.id) ? RING_SOFT : undefined }}
                >
                  <Headshot id={p.id} name={p.name} size={36} />
                  <span className="stack" style={{ flex: 1, minWidth: 0, gap: 1 }}>
                    <span className="row" style={{ gap: 6, minWidth: 0 }}>
                      <span className="trunc" style={{ fontWeight: 700 }}>
                        {p.name}
                      </span>
                      <span className="small mute" style={{ flex: 'none' }}>
                        {p.pos} · {p.team}
                      </span>
                    </span>
                    <span className="small mute trunc">{[own.label(p.id), p.line].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="num" style={{ fontSize: 18, fontWeight: 700 }}>
                    {pts(p.points)}
                  </span>
                </button>
              ))}
            </section>
          </div>
        </>
      )}
      {res && !res.ok && <div className="small" style={{ color: 'var(--neg)' }}>Couldn't refresh just now: {res.error}</div>}
    </div>
  )
}

function Scoreboard({ g }: { g: NflScore }) {
  const side = (team: string, score: number, record: string, right: boolean) => (
    <div className="row" style={{ gap: 16, flex: 1, flexDirection: right ? 'row-reverse' : 'row', minWidth: 0 }}>
      <div className="stack" style={{ gap: 4, alignItems: right ? 'flex-end' : 'flex-start' }}>
        <span className="row" style={{ gap: 10, flexDirection: right ? 'row-reverse' : 'row' }}>
          <TeamLogo team={team} size={52} />
          <span className="cap" style={{ fontSize: 26 }}>
            {team}
          </span>
        </span>
        <span className="small mute num">
          {record}
          {g.possession === team && <span style={{ color: 'var(--acc)', marginLeft: 6 }}>● ball</span>}
        </span>
      </div>
      <span className="stack" style={{ gap: 6, alignItems: right ? 'flex-start' : 'flex-end' }}>
        <span className="numx" style={{ fontSize: 60 }}>
          {g.state === 'pre' ? '–' : score}
        </span>
        {g.timeouts && <Timeouts left={g.timeouts[right ? 'home' : 'away']} right={!right} />}
      </span>
    </div>
  )
  const qs = Math.max(g.quarters.home.length, g.quarters.away.length)
  return (
    <div className="stack" style={{ gap: 14, padding: '22px 26px', borderRadius: 6, background: 'var(--card)' }}>
      <div className="row" style={{ gap: 20 }}>
        {side(g.away, g.awayScore, g.awayRecord, false)}
        <div className="stack" style={{ gap: 2, alignItems: 'center', flex: 'none', minWidth: 160 }}>
          <span className="num" style={{ fontSize: 18, fontWeight: 700, color: g.state === 'live' ? 'var(--pos)' : 'var(--ink)' }}>{statusText(g)}</span>
          {g.situation && <span className="small">{g.situation}</span>}
          {g.redZone && <Tag label="Red zone" tone="bad" />}
          <span className="small mute">{[g.channel, g.line].filter(Boolean).join(' · ')}</span>
        </div>
        {side(g.home, g.homeScore, g.homeRecord, true)}
      </div>
      {qs > 0 && (
        <div className="num small" style={{ display: 'grid', gridTemplateColumns: `48px repeat(${qs}, 34px)`, gap: '2px 4px', justifyContent: 'center', textAlign: 'center', color: 'var(--ink2)' }}>
          <span />
          {Array.from({ length: qs }, (_, i) => (
            <span key={i} className="mute">
              {i < 4 ? `Q${i + 1}` : 'OT'}
            </span>
          ))}
          {(['away', 'home'] as const).flatMap(k => [
            <span key={k} style={{ fontWeight: 700, textAlign: 'left' }}>
              {g[k]}
            </span>,
            ...g.quarters[k].map((x, i) => <span key={`${k}${i}`}>{x}</span>),
          ])}
        </div>
      )}
    </div>
  )
}

/** What the play was, for its colour: a score, a gain, a loss or turnover, or neither. */
function playTone(p: NflPlay, home: string): string {
  if (p.scoring) return 'var(--acc)'
  if (/intercept|fumble|sack/.test(p.type)) return 'var(--neg)'
  if (/incomplete/.test(p.type)) return 'var(--mute)'
  if (p.from == null || p.to == null || p.from === p.to || /kick|punt|field_goal|extra_point/.test(p.type)) return 'var(--ink)'
  return (p.to - p.from) * (p.team === home ? -1 : 1) > 0 ? 'var(--pos)' : 'var(--neg)'
}

const CAM = fieldCamera(1200)
const ART = fieldArt(CAM)
const TURF = {
  dark: { a: '#1d3a29', b: '#234430', line: 'rgba(255,255,255,.3)', minor: 'rgba(255,255,255,.13)', num: 'rgba(255,255,255,.3)' },
  light: { a: '#4c8a57', b: '#55955f', line: 'rgba(255,255,255,.75)', minor: 'rgba(255,255,255,.4)', num: 'rgba(255,255,255,.7)' },
}

/** 0 to 1 over `ms` from the moment `key` changes: the clock a play is drawn against. */
/** 0 to 1 over `ms`, restarting when `key` changes. With the system's animations off a play just
 *  appears finished, unless `force` (the Replay button: the user asked to watch it). */
function useProgress(key: string, ms: number, force = false): number {
  const [t, setT] = useState(1)
  useEffect(() => {
    if (!ms || (!force && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return setT(1)
    let raf = 0
    const t0 = performance.now()
    setT(0)
    const tick = (now: number) => {
      const x = Math.min(1, (now - t0) / ms)
      setT(x)
      if (x < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [key, ms, force])
  return t
}

/** The turf, drawn once per matchup: bands, yard lines, numbers, the end zones in team colours and the posts. */
const Turf = memo(function Turf({ home, away, dark }: { home: string; away: string; dark: boolean }) {
  const c = dark ? TURF.dark : TURF.light
  return (
    <>
      {ART.bands.map((b, i) => (
        <polygon key={i} points={b.points} fill={b.kind === 'a' ? c.a : b.kind === 'b' ? c.b : nflColor(b.kind === 'home' ? home : away)} />
      ))}
      {ART.lines.map((l, i) => (
        <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={l.major ? c.line : c.minor} strokeWidth={l.major ? 2.5 : 1.5} />
      ))}
      {ART.numbers.map((n, i) => (
        <g key={i} transform={n.matrix}>
          <text transform="scale(.1)" fontSize={46} fontWeight={700} fill={c.num} textAnchor="middle">
            {n.text}
          </text>
        </g>
      ))}
      {ART.zones.map(z => (
        <g key={z.side} transform={z.matrix}>
          <text transform={`scale(.1) rotate(${z.side === 'away' ? -90 : 90})`} fontSize={70} fontWeight={700} letterSpacing={8} fill="rgba(255,255,255,.92)" textAnchor="middle" dominantBaseline="central">
            {z.side === 'home' ? home : away}
          </text>
        </g>
      ))}
      {/* the floodlights fall off towards the far sideline */}
      <polygon points={ART.outline} fill="url(#turf-light)" />
      {ART.posts.map((l, i) => (
        <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="#f0cf4a" strokeWidth={3.5} strokeLinecap="round" />
      ))}
    </>
  )
})

/** A player standing on the field: his headshot in a ring on a short pin, with a shadow at his feet. */
function Marker({ at, who, tone, size = 1, dim }: { at: { x: number; y: number; scale: number }; who: { id: string; name: string }; tone: string; size?: number; dim?: boolean }) {
  const r = Math.max(17, Math.min(34, at.scale * 3.3)) * size
  const cy = at.y - r * 1.55
  const clip = `face-${who.id}-${Math.round(size * 100)}`
  // Initials only when there is no picture: under a cut-out portrait they showed around the head.
  const [bad, setBad] = useState(false)
  const initials = who.name
    .split(/\s+/)
    .map(w => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  return (
    <g opacity={dim ? 0.55 : 1}>
      <ellipse cx={at.x} cy={at.y} rx={r * 0.62} ry={r * 0.2} fill="rgba(0,0,0,.4)" />
      <line x1={at.x} y1={at.y} x2={at.x} y2={cy + r} stroke={tone} strokeWidth={3} />
      <clipPath id={clip}>
        <circle cx={at.x} cy={cy} r={r} />
      </clipPath>
      <circle cx={at.x} cy={cy} r={r} fill="var(--surf2)" />
      {bad ? (
        <text x={at.x} y={cy} fontSize={r * 0.7} fontWeight={700} fill="var(--ink2)" textAnchor="middle" dominantBaseline="central">
          {initials}
        </text>
      ) : (
        <image href={headshotUrl(who.id)} x={at.x - r} y={cy - r} width={r * 2} height={r * 2} preserveAspectRatio="xMidYMin slice" clipPath={`url(#${clip})`} onError={() => setBad(true)} />
      )}
      <circle cx={at.x} cy={cy} r={r} fill="none" stroke={tone} strokeWidth={3.5} />
    </g>
  )
}

/** The field as a broadcast camera sees it, away end zone on the left, with the shown play drawn as
 *  it happened: the line of scrimmage and the line to gain, a run as an arrow on the turf, a pass or
 *  kick as an arc with the ball in flight, and whoever ended up with the ball standing where it ended. */
function Field({ g, play, following, onFollow }: { g: NflScore; play: NflPlay | null; following: boolean; onFollow: () => void }) {
  const dark = useDark()
  const legs = useMemo(() => (play ? playLegs(play, g.home) : []), [play?.id, g.home]) // eslint-disable-line react-hooks/exhaustive-deps
  // Which play Replay was pressed on, and how many times: only that play is forced to animate.
  const [replay, setReplay] = useState<{ id: string; n: number }>({ id: '', n: 0 })
  // Asked for by name, a replay plays even where the system has animations turned off.
  const asked = !!play && replay.id === play.id
  const raw = useProgress(`${play?.id ?? ''}|${asked ? replay.n : 0}`, playDuration(legs), asked)
  // eased, so a run slows into the tackle
  const t = 1 - (1 - raw) * (1 - raw)
  const tone = play ? playTone(play, g.home) : 'var(--ink2)'
  const from = play?.from ?? null
  // The offence drives away from its own goal line: the away team towards 100.
  const dir = play?.team === g.home ? -1 : 1
  const gain = from != null && play?.down && play.distance != null ? from + dir * play.distance : null
  const frame = from != null ? playFrame(CAM, legs, t, [from, FIELD_W / 2, 0]) : null
  const across = (x: number) => ({ x1: CAM.pt(x, 0)[0], y1: CAM.pt(x, 0)[1], x2: CAM.pt(x, FIELD_W)[0], y2: CAM.pt(x, FIELD_W)[1] })
  const cap = play ? [play.period, play.clock, downText(play), from != null ? `at ${spotText(from, g.home, g.away)}` : ''].filter(Boolean).join(' · ') : ''
  return (
    <section className="stack" style={{ gap: 10, minWidth: 0 }}>
      <svg viewBox={`0 0 ${CAM.width} ${CAM.height}`} style={{ width: '100%', height: 'auto', borderRadius: 6, background: 'var(--card)', display: 'block' }} role="img" aria-label={play ? play.text : 'The field'}>
        <defs>
          <linearGradient id="turf-light" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#000" stopOpacity={dark ? 0.38 : 0.22} />
            <stop offset="0.55" stopColor="#000" stopOpacity={0} />
            <stop offset="1" stopColor="#fff" stopOpacity={0.06} />
          </linearGradient>
        </defs>
        <Turf home={g.home} away={g.away} dark={dark} />
        {play && frame && from != null && (
          <g>
            {gain != null && gain > 0 && gain < 100 && <line {...across(gain)} stroke="#ffd23f" strokeWidth={4} opacity={0.95} />}
            <line {...across(from)} stroke="#5aa9ff" strokeWidth={4} opacity={0.95} />
            {frame.ribbons.map((pts, i) => (
              <polygon key={`r${i}`} points={pts} fill={tone} fillOpacity={0.9} stroke="rgba(0,0,0,.45)" strokeWidth={1.5} strokeLinejoin="round" />
            ))}
            {frame.arcs.map((a, i) => (
              <g key={`a${i}`} fill="none" strokeLinecap="round">
                <path d={a.shadow} stroke="rgba(0,0,0,.4)" strokeWidth={4} strokeDasharray="2 9" />
                <path d={a.d} stroke={tone} strokeWidth={7} opacity={0.35} />
                <path d={a.d} stroke={tone} strokeWidth={3.5} />
              </g>
            ))}
            {play.passer && <Marker at={frame.origin} who={play.passer} tone="var(--ink2)" size={0.72} />}
            {play.actor && <Marker at={frame.tip} who={play.actor} tone={tone} dim={!frame.held} />}
            {frame.ball && (
              <>
                <ellipse cx={frame.ball.shadowX} cy={frame.ball.shadowY} rx={frame.ball.r * 1.2} ry={frame.ball.r * 0.45} fill="rgba(0,0,0,.4)" />
                <ellipse cx={frame.ball.x} cy={frame.ball.y} rx={frame.ball.r * 1.5} ry={frame.ball.r} fill="#8b4a22" stroke="#fff" strokeWidth={1.5} />
              </>
            )}
          </g>
        )}
      </svg>
      <div className="row" style={{ gap: 12, alignItems: 'baseline' }}>
        <div className="stack" style={{ gap: 2, flex: 1, minWidth: 0 }}>
          {play ? (
            <>
              <span className="small mute num">{cap}</span>
              <span style={{ fontWeight: 600, textWrap: 'pretty' }}>{play.short || play.text}</span>
            </>
          ) : (
            <span className="mute">No play to draw yet.</span>
          )}
        </div>
        {play && <Link label="Replay" onClick={() => setReplay(x => ({ id: play.id, n: x.id === play.id ? x.n + 1 : 1 }))} />}
        {!following && <Link label={g.state === 'live' ? 'Follow live' : 'Latest play'} onClick={onFollow} />}
      </div>
    </section>
  )
}

function PlayRow({ p, g, on, mine, onPick }: { p: NflPlay; g: NflScore; on: boolean; mine: (id: string) => boolean; onPick?: () => void }) {
  const where = [downText(p), p.from != null ? spotText(p.from, g.home, g.away) : ''].filter(Boolean).join(' at ')
  const body = (
    <>
      <span className="row small num" style={{ gap: 8, alignSelf: 'stretch' }}>
        <span className="mute" style={{ width: 70, flex: 'none' }}>
          {p.period} {p.clock}
        </span>
        {p.team && <span style={{ padding: '1px 8px', borderRadius: 4, background: nflColor(p.team), color: '#fff', fontWeight: 700, fontSize: 11 }}>{p.team}</span>}
        <span className="mute trunc" style={{ flex: 1 }}>
          {where}
        </span>
        {p.scoring && p.awayScore != null && p.homeScore != null && (
          <span style={{ fontWeight: 700, color: 'var(--acc)', flex: 'none' }}>
            {g.away} {p.awayScore} · {g.home} {p.homeScore}
          </span>
        )}
      </span>
      <span style={{ textAlign: 'left', lineHeight: 1.4, fontWeight: p.scoring ? 700 : 400, color: p.team ? 'var(--ink)' : 'var(--ink2)' }}>{p.text}</span>
      {p.players.length > 0 && (
        <span className="row small num" style={{ gap: 6, flexWrap: 'wrap' }}>
          {p.players.map(x => (
            <span key={x.id} style={{ padding: '2px 8px', borderRadius: 4, background: mine(x.id) ? 'var(--acc-tint)' : 'var(--surf2)', color: mine(x.id) ? 'var(--acc)' : 'var(--ink2)', fontWeight: 600 }}>
              {x.name} {signed(x.points)}
            </span>
          ))}
        </span>
      )}
    </>
  )
  const style = { flexDirection: 'column' as const, alignItems: 'flex-start' as const, gap: 6, padding: '10px 14px', borderRadius: 6, minHeight: 0, boxShadow: on ? RING_SOFT : undefined }
  return onPick ? (
    <button className="gcard" onClick={onPick} title="Show this play on the field" style={style}>
      {body}
    </button>
  ) : (
    <div className="stack" style={{ ...style, background: 'transparent', paddingTop: 4, paddingBottom: 4 }}>
      {body}
    </div>
  )
}
