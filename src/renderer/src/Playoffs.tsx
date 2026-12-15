// League › Playoffs: the bracket as Sleeper has it. A line on where you stand and the byes, then
// the rounds side by side, left to right (in each, the games on the title path first, placement
// games after), and the consolation bracket under it. Before the playoffs start it is the bracket
// the standings would give today, and says so. Click a team for its page.
import { useEffect, useState } from 'react'
import { playoffLine, type BracketGame, type BracketSlot, type PlayoffRound, type Playoffs as PlayoffsData } from '@monte/core/playoffs'
import type { Result } from '@shared/types'
import { teamLabel } from './names'
import { useApp } from './store'
import { ErrorBox, Link, Loading, RING_SOFT, TeamAvatar } from './ui'

const cache = new Map<string, Result<PlayoffsData>>()

export function Playoffs() {
  const { context, openTeam } = useApp()
  const leagueId = context?.league.league_id
  const me = context?.myRosterId ?? null
  // The context's names are already "Team #n" when names are hidden.
  const teamName = (rid: number) => context?.rosters.find(r => r.roster_id === rid)?.team_name ?? teamLabel(rid)
  const [tick, setTick] = useState(0)
  const [res, setRes] = useState<Result<PlayoffsData> | null>(() => (leagueId ? cache.get(leagueId) ?? null : null))
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!leagueId) return
    let live = true
    setBusy(true)
    // What was read last shows while the fresh bracket loads: scores move, the shape rarely does.
    setRes(cache.get(leagueId) ?? null)
    void window.monte.leaguePlayoffs(leagueId).then(r => {
      if (r.ok) cache.set(leagueId, r)
      if (!live) return
      setRes(r)
      setBusy(false)
    })
    return () => {
      live = false
    }
  }, [leagueId, tick])
  const load = () => setTick(x => x + 1)

  if (res && !res.ok) return <ErrorBox message={res.error} onRetry={load} />
  if (!res) return <Loading label="Reading the bracket…" />
  const p = res.value
  if (!p.rounds.length) return <div className="mute">This league has no playoff bracket on Sleeper.</div>
  const rounds = (list: PlayoffRound[]) => (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${list.length}, minmax(260px, 1fr))`, gap: 20, alignItems: 'start', overflowX: 'auto' }}>
      {list.map(r => (
        <div key={r.round} className="stack" style={{ gap: 8, minWidth: 0 }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
            <span className="title-l" style={{ fontSize: 20 }}>
              {r.title}
            </span>
            <span className="small mute">Week {r.weeks.join(' and ')}</span>
          </div>
          {/* The games that lead to the title first, then the ones that only settle a place. */}
          {[...r.games.filter(g => !g.title || g.title === 'Championship'), ...r.games.filter(g => g.title && g.title !== 'Championship')].map(g => (
            <GameCard key={g.id} g={g} p={p} me={me} teamName={teamName} onTeam={rid => openTeam(rid, teamName(rid))} />
          ))}
        </div>
      ))}
    </div>
  )
  return (
    <div className="stack" style={{ gap: 24, maxWidth: 1520 }}>
      <div className="hero" style={{ padding: 24 }}>
        <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}>
          <span className="small mute">{p.state === 'ahead' ? 'If the season ended today' : p.state === 'on' ? 'Playoffs' : 'Final'}</span>
          <Link label={busy ? 'Refreshing…' : 'Refresh'} disabled={busy} onClick={load} />
        </div>
        <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2, letterSpacing: '-.01em', textWrap: 'pretty' }}>{playoffLine(p, me, teamName)}</div>
        {p.byes.length > 0 && (
          <div className="sub" style={{ fontSize: 15 }}>
            {p.state === 'ahead' ? 'First-round byes as it stands' : 'First-round byes'}: {p.byes.map(rid => `#${p.seeds[rid]} ${teamName(rid)}`).join(', ')}.
          </div>
        )}
      </div>
      {rounds(p.rounds)}
      {p.consolation.length > 0 && (
        <section className="stack" style={{ gap: 12 }}>
          <span className="label">Consolation bracket</span>
          {rounds(p.consolation)}
        </section>
      )}
      {p.state === 'ahead' && (
        <span className="small mute">
          Sleeper fills the bracket from the standings as they are, so seeds and pairings can still change until week {p.startWeek - 1} is final.
        </span>
      )}
    </div>
  )
}

function GameCard({ g, p, me, teamName, onTeam }: { g: BracketGame; p: PlayoffsData; me: number | null; teamName: (rid: number) => string; onTeam: (rid: number) => void }) {
  const mine = me != null && g.sides.some(s => s.rosterId === me)
  return (
    <div className="stack" style={{ borderRadius: 6, background: 'var(--surf)', padding: '8px 0 6px', boxShadow: mine ? RING_SOFT : undefined }}>
      <span className="label" style={{ padding: '0 16px 2px' }}>
        Game {g.id}
        {!!g.title && <span style={{ color: g.title === 'Championship' ? 'var(--acc)' : undefined }}> · {g.title}</span>}
      </span>
      {g.sides.map((s, i) => (
        <SlotRow key={i} s={s} g={g} seed={s.rosterId != null ? p.seeds[s.rosterId] : undefined} name={s.rosterId != null ? teamName(s.rosterId) : ''} onTeam={onTeam} />
      ))}
    </div>
  )
}

function SlotRow({ s, g, seed, name, onTeam }: { s: BracketSlot; g: BracketGame; seed: number | undefined; name: string; onTeam: (rid: number) => void }) {
  const rid = s.rosterId
  if (rid == null)
    return (
      <div className="mute" style={{ minHeight: 46, padding: '0 16px', display: 'flex', alignItems: 'center', fontSize: 14 }}>
        {s.from ? `${s.from.winner ? 'Winner' : 'Loser'} of game ${s.from.game}` : 'To be decided'}
      </div>
    )
  const won = g.winner === rid
  const lost = g.winner != null && !won
  return (
    <button className="row" onClick={() => onTeam(rid)} title={name} style={{ gap: 10, minHeight: 46, padding: '0 16px', textAlign: 'left', opacity: lost ? 0.55 : 1 }}>
      <span className="num mute" style={{ width: 24, fontSize: 13, fontWeight: 700, flex: 'none' }}>
        {seed ? `#${seed}` : ''}
      </span>
      <TeamAvatar rid={rid} name={name} size={30} />
      <span className="trunc" style={{ flex: 1, minWidth: 0, fontWeight: 700 }}>
        {name}
      </span>
      {won && <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--pos)' }}>Won</span>}
      {s.points != null && (
        <span className="num" style={{ fontWeight: 700, color: lost ? 'var(--mute)' : undefined }}>
          {s.points.toFixed(2)}
        </span>
      )}
    </button>
  )
}
