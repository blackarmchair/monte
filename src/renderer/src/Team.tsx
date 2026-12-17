// Team (pushed from Standings, like a player's page): the team-coloured hero with the verdict and
// the next move beside the four heat tiles and its position rooms, then the roster at full width:
// all of it or one position (a room row picks it too). Another team's roster opens as Sleeper draws
// it, starters in their slots then the bench, IR and taxi squad; Value / Position / Youngest sort it instead.
// Click a player for his page.
//
// My team (a section) is the same page for your own roster with the tabs on top and Matchup first:
// each week's lineup, set from there (see Lineup and OtherWeek), so its Roster has only the sorts.
// Your team anywhere else opens this section.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { lineupSections, OWN_ROSTER_VIEWS, ROSTER_SORT, ROSTER_VIEWS, rosterViewFor, type LineupRow, type RosterView } from '@shared/rosterSort'
import { ovFigure, type OvPlayer } from '@shared/types'
import { TeamSchedule } from './Schedule'
import Scouting from './Scouting'
import Lineup from './Lineup'
import { MyMoves } from './LeagueTabs'
import { OtherWeek, WeekNav } from './Scoreboard'
import { useApp } from './store'
import { Btn, ErrorBox, GradCard, Headshot, HeatChip, HeatTiles, Loading, NeedsSheet, nflColor, num, ORD, Pills, Seg, Stack2, Tag, TeamAvatar, grad, teamColor, useHeat } from './ui'
import { breakdownOptions, fmtPct, fmtTimes, radarPoint, shareRadar, type Breakdown } from '@shared/shareRadar'
import { headline, POS, record, statusTag, useOverview, verdict, type Pos, type TeamRow } from './overviewLogic'

type RosterTab = Pos | 'All' | 'Picks'
type TeamTab = 'roster' | 'schedule' | 'scouting'

export default function Team({ rid }: { rid: number }) {
  const { res, data, rows, n, load } = useOverview()
  const row = rows.find(r => r.team.roster_id === rid)
  if (res && !res.ok)
    return (
      <div className="page">
        <ErrorBox message={res.error} onRetry={load} />
      </div>
    )
  if (!row || !data)
    return (
      <div className="page">
        <Loading label="Reading your rankings file…" />
      </div>
    )
  return <TeamBody row={row} rows={rows} n={n} />
}

const TEAM_TABS: Array<{ value: TeamTab; label: string }> = [
  { value: 'roster', label: 'Roster' },
  { value: 'schedule', label: 'Schedule' },
  { value: 'scouting', label: 'Scouting' },
]

/** Your own scouting is on Me, with the rest of what spans your leagues. */
const MY_TABS = [
  { value: 'roster' as const, label: 'Roster' },
  { value: 'schedule' as const, label: 'Schedule' },
]

/** Your own team, as a section: the page's tabs on top, Lineup first. */
export function MyTeam() {
  const { context, sheet, myTeamTab: top, setMyTeamTab } = useApp()
  const { res, data, rows, n, load } = useOverview()
  const rid = context?.myRosterId
  const row = rows.find(r => r.team.roster_id === rid)
  // Matchup's week: null is this week (the sheet's lineup desk); any other is read off Sleeper.
  const [week, setWeek] = useState<number | null>(null)
  useEffect(() => setWeek(null), [context?.league.league_id])
  const tabs = <Seg lg value={top} onChange={setMyTeamTab} options={[{ value: 'lineup' as const, label: 'Matchup' }, ...MY_TABS]} />
  const head =
    top === 'lineup' && context ? (
      <div className="row" style={{ gap: 20, flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {tabs}
        <WeekNav week={week} current={context.week} onChange={setWeek} />
      </div>
    ) : (
      tabs
    )
  if (context && rid == null) return <div className="page mute">You don’t have a team in this league.</div>
  // This week is set off the sheet's boards; without a sheet, straight off Sleeper like any other week.
  if (top === 'lineup') return (week == null || week === context?.week) && (sheet || !context) ? <Lineup head={head} /> : <OtherWeek head={head} week={week ?? context!.week} />
  if (row && data && sheet) return <TeamBody row={row} rows={rows} n={n} tab={top} setTab={t => t !== 'scouting' && setMyTeamTab(t)} head={head} />
  return (
    <div className="page stack" style={{ gap: 20 }}>
      {head}
      {!sheet ? <NeedsSheet /> : res && !res.ok ? <ErrorBox message={res.error} onRetry={load} /> : <Loading label="Reading your rankings file…" />}
    </div>
  )
}

/** `tab` / `setTab` / `head`: My team's own tab row, drawn on top; without them the page keeps its tabs under the hero. */
function TeamBody({ row, rows, n, tab: fixed, setTab: setFixed, head }: { row: TeamRow; rows: TeamRow[]; n: number; tab?: TeamTab; setTab?: (t: TeamTab) => void; head?: ReactNode }) {
  const { context, tradeWith, hide, openPlayer, settings, setSettings, isWatched, toggleWatch, guest, onBlock } = useApp()
  const { rank } = useHeat()
  const team = row.team
  const mine = team.roster_id === context?.myRosterId
  // The page's own tabs. Roster has the position pills and the view under it; the other two stand alone.
  const [own, setOwn] = useState<TeamTab>('roster')
  const top = fixed ?? own
  const setTop = setFixed ?? setOwn
  const onRoster = top === 'roster'
  const [tab, setTab] = useState<RosterTab>('All')
  // Opens on the view last picked, on any team. Your own roster (as My team) has no lineup view: Matchup is that.
  const [view, setViewState] = useState<RosterView>(rosterViewFor(settings.rosterView, !!fixed))
  const setView = (v: RosterView) => {
    setViewState(v)
    void setSettings({ rosterView: v })
  }
  const notRoster = tab === 'Picks'
  const lineup = onRoster && !notRoster && view === 'lineup'
  const sections = lineup ? lineupSections(team, tab === 'All' ? undefined : tab) : []
  const players = !onRoster || notRoster || lineup ? [] : team.players.filter(x => tab === 'All' || x.pos === tab).sort(ROSTER_SORT[view as Exclude<RosterView, 'lineup'>])
  // The Position view of the whole roster: one group per position, a divider between each.
  const groups = onRoster && view === 'pos' && tab === 'All' ? byPosGroup(players) : null
  const room = notRoster || tab === 'All' ? null : row.pos[tab]
  const starters = (p: Pos) => team.players.filter(x => x.pos === p && x.starter).length

  const tiles = [
    { k: 'Value', v: `#${row.ranks.overall}`, colors: rank(row.ranks.overall, n) },
    { k: 'Starters', v: row.ranks.starter ? `#${row.ranks.starter}` : '…', colors: rank(row.ranks.starter, n) },
    { k: 'Age', v: row.avgAge?.toFixed(1) ?? '—', colors: rank(row.ranks.youngest, n) },
    { k: 'Picks', v: `#${row.ranks.picks}`, colors: rank(row.ranks.picks, n) },
  ]

  return (
    <div className="page stack" style={{ gap: onRoster ? 28 : 20 }}>
      {/* The tabs sit on top on every team's page, so they don't move when the summary under them changes size. */}
      {head ?? <Seg lg value={top} onChange={setTop} options={TEAM_TABS} />}
      {/* Schedule and Scouting get the summary as one strip; the full block is Roster's. */}
      {!onRoster && (
        <div className="row" style={{ gap: 16, padding: '14px 18px', borderRadius: 6, background: grad(teamColor(team.roster_id)) }}>
          <TeamAvatar rid={team.roster_id} name={team.team_name} size={48} />
          <div className="stack" style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <span className="trunc" style={{ fontWeight: 700, fontSize: 18 }}>
              {team.team_name} <span style={{ fontWeight: 500, fontSize: 14, color: 'var(--ink2)' }}>{[record(team), row.tier?.name].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="small" style={{ color: 'var(--ink2)', textWrap: 'pretty' }}>
              {headline(row, n)} {verdict(row)}
            </span>
          </div>
          <div style={{ width: 340, flex: 'none' }}>
            <HeatTiles size={17} items={tiles} />
          </div>
        </div>
      )}
      {onRoster && (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.35fr) minmax(0,1fr)', gap: 24, alignItems: 'stretch' }}>
        <div style={{ padding: 28, borderRadius: 6, background: grad(teamColor(team.roster_id)), display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="row" style={{ gap: 18 }}>
            <TeamAvatar rid={team.roster_id} name={team.team_name} size={76} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 32, fontWeight: 700, lineHeight: 1.05, letterSpacing: '-.02em', textWrap: 'balance' }}>{team.team_name}</div>
              <div className="sub" style={{ fontSize: 15, paddingTop: 4 }}>
                {[hide ? null : team.display_name, record(team), row.tier?.name].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
          <div className="stack" style={{ gap: 6 }}>
            <div style={{ fontSize: 18, lineHeight: 1.45, textWrap: 'pretty' }}>
              {headline(row, n)} {verdict(row)}
            </div>
          </div>
          <ValueRadar row={row} rows={rows} n={n} />
          {!mine && (
          <div className="row" style={{ marginTop: 'auto', gap: 10, flexWrap: 'wrap' }}>
            <Btn kind="primary" size="lg" label="Start a trade" onClick={() => tradeWith(team.roster_id)} />
            {!guest && (
              <Btn
                size="lg"
                label={isWatched(team.roster_id) ? 'Stop online alerts' : 'Alert me when online'}
                disabled={!settings.sleeperLink && !isWatched(team.roster_id)}
                title={
                  settings.sleeperLink
                    ? 'A notification when this manager reads a league chat or your DMs on Sleeper, at most every two hours. Monte checks every 5 minutes while it runs.'
                    : 'Connect Sleeper in Settings first: online alerts read Sleeper with your session.'
                }
                onClick={() => void toggleWatch(team.roster_id)}
              />
            )}
          </div>
          )}
        </div>

        <div className="stack" style={{ gap: 16 }}>
          <HeatTiles cols={2} items={tiles} />
          <div className="card stack" style={{ gap: 4, padding: '10px 8px' }}>
            {[...POS, 'Picks' as const].map(p => {
              const isPicks = p === 'Picks'
              const rk = isPicks ? row.ranks.picks : row.pos[p].rank
              const sub = isPicks
                ? `${row.picks.length} owned`
                : `${team.players.filter(x => x.pos === p).length} players · ${starters(p)} starting · avg age ${row.pos[p].age?.toFixed(1) ?? '—'}`
              return (
                <button
                  key={p}
                  className="row"
                  onClick={() => {
                    setTop('roster')
                    setTab(p)
                  }}
                  style={{ gap: 12, padding: '8px 10px', borderRadius: 6, textAlign: 'left', background: tab === p ? 'var(--surf2)' : 'transparent', boxShadow: tab === p ? 'inset 3px 0 0 var(--acc)' : undefined }}
                >
                  <span style={{ width: 44, fontWeight: 700 }}>{p}</span>
                  <Stack2 title={num(isPicks ? row.pickValue : row.pos[p].value)} sub={sub} size={14} />
                  <HeatChip label={`#${rk}`} colors={rank(rk, n)} height={30} size={14} />
                </button>
              )
            })}
          </div>
        </div>
      </div>
      )}

      <div className="stack" style={{ gap: 14 }}>
        {onRoster && (
        <div className="row" style={{ gap: 16, flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <Pills
            value={tab}
            onChange={setTab}
            options={[
              { value: 'All' as const, label: `All ${team.players.length}` },
              ...POS.map(p => ({ value: p as RosterTab, label: `${p} #${row.pos[p].rank}` })),
              { value: 'Picks' as const, label: `Picks #${row.ranks.picks}` },
            ]}
          />
          {!notRoster && (
            <div className="row" style={{ gap: 10 }}>
              <span className="small mute">View</span>
              <Seg value={view} onChange={setView} options={fixed ? OWN_ROSTER_VIEWS : ROSTER_VIEWS} />
            </div>
          )}
        </div>
        )}
        {sections.map(s => (
          <div key={s.title} className="stack" style={{ gap: 8 }}>
            <span className="title-l">
              {s.title} <span className="mute" style={{ fontWeight: 500, fontSize: 16 }}>{s.rows.length}</span>
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 8 }}>
              {s.rows.map(r => (
                <SlotCard key={r.key} row={r} starter={s.title === 'Starters'} block={!!r.player && onBlock(r.player.id)} onOpen={openPlayer} />
              ))}
            </div>
          </div>
        ))}
        {lineup && !sections.length && <div className="mute">No {tab === 'All' ? '' : `${tab}s `}on this roster.</div>}
        {groups?.map(([pos, ps], i) => (
          <div key={pos} className="stack" style={{ gap: 8, ...(i ? { borderTop: '1px solid var(--surf2)', paddingTop: 14 } : null) }}>
            <span className="title-l">
              {/* worded as a count: beside a "QB #4" rank chip a bare "QB 4" read as the same number */}
              {pos} <span className="mute" style={{ fontWeight: 500, fontSize: 16 }}>{ps.length} {ps.length === 1 ? 'player' : 'players'}</span>
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 8 }}>
              {ps.map(x => (
                <PlayerCard key={x.id} x={x} showPos={false} block={onBlock(x.id)} onOpen={openPlayer} />
              ))}
            </div>
          </div>
        ))}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 8 }}>
          {!groups && players.map(x => <PlayerCard key={x.id} x={x} showPos={tab === 'All'} block={onBlock(x.id)} onOpen={openPlayer} />)}
          {onRoster && tab === 'Picks' &&
            row.picks.map((p, i) => (
              <GradCard key={i} color={teamColor(p.orig)} minHeight={60}>
                <Stack2 title={`${p.season} ${ORD[p.round] ?? `R${p.round}`}`} sub={[p.slot ? `projected ${p.slot}` : null, p.via ? `via ${p.via}` : 'own'].filter(Boolean).join(' · ')} />
                <span className="num" style={{ fontWeight: 700, fontSize: 14 }}>
                  {num(p.value)}
                </span>
              </GradCard>
            ))}
        </div>
        {onRoster && mine && !guest && <MyMoves />}
        {top === 'schedule' && <TeamSchedule rid={team.roster_id} />}
        {top === 'scouting' && <Scouting rid={team.roster_id} />}
        {onRoster && (
          <div className="small mute">
            {room
              ? `${tab} room: ${num(room.value)} total value, avg age ${room.age?.toFixed(1) ?? '—'}.`
              : tab === 'Picks'
              ? row.picks.length
                ? `${row.picks.length} pick${row.picks.length === 1 ? '' : 's'}: ${num(row.pickValue)} total value.`
                : 'No picks owned.'
              : `${team.players.length} players. Values and ranks here are your sheet’s; a trade prices the other side on the market.`}
          </div>
        )}
      </div>
    </div>
  )
}

const playerSub = (x: OvPlayer, showPos: boolean, showStarter: boolean) =>
  [showPos ? x.pos : null, x.team, x.age, showStarter && x.starter ? 'Starter' : null].filter(v => v != null && v !== '').join(' · ')

/** Players already in position order, cut into [position, players] runs. */
const byPosGroup = (ps: OvPlayer[]) =>
  ps.reduce<Array<[string, OvPlayer[]]>>((gs, p) => {
    const last = gs[gs.length - 1]
    if (last && last[0] === p.pos) last[1].push(p)
    else gs.push([p.pos, [p]])
    return gs
  }, [])

/** A roster card's second line: team and age, then his tags. They sit here, not beside the name, so
 *  a tagged player's name keeps the card's full width instead of being cut to a few letters. */
function MetaLine({ text, block, tag }: { text: string; block: boolean; tag: { label: string; tone: 'bad' | 'warn' | 'mid' } | null }) {
  return (
    <span className="row" style={{ gap: 6, minWidth: 0 }}>
      <span className="trunc">{text}</span>
      {block && <Tag label="On the block" tone="acc" />}
      {tag && <Tag label={TAG_WORD[tag.label] ?? tag.label} tone={tag.tone} />}
    </span>
  )
}
/** One-letter injury tags, spelled out where there is room. */
const TAG_WORD: Record<string, string> = { Q: 'Questionable', D: 'Doubtful', Sus: 'Suspended' }

/** A roster card for the sorted views: headshot, name, status tag, then the value (or sheet rank). */
function PlayerCard({ x, showPos, block, onOpen }: { x: OvPlayer; showPos: boolean; /** on his team's trade block */ block: boolean; onOpen: (id: string, name: string) => void }) {
  const { settings } = useApp()
  const tag = statusTag(x)
  return (
    <GradCard color={nflColor(x.team)} minHeight={60} onClick={() => onOpen(x.id, x.name)} style={{ padding: '8px 14px' }}>
      <Headshot id={x.id} name={x.name} size={40} />
      <Stack2 title={x.name} sub={<MetaLine text={playerSub(x, showPos, true)} block={block} tag={tag} />} />
      <span className="num" style={{ fontWeight: 700, fontSize: 14 }}>
        {ovFigure(x, settings.valueDisplay, num)}
      </span>
    </GradCard>
  )
}

/** A lineup row: the slot badge (QB, FLEX, SF… or the bench position / IR / TX), then the player.
 * Starters wear their NFL colour; the bench, IR and taxi sit on plain cards, as in Lineup. */
function SlotCard({ row, starter, block, onOpen }: { row: LineupRow; starter: boolean; /** on his team's trade block */ block: boolean; onOpen: (id: string, name: string) => void }) {
  const { settings } = useApp()
  const x = row.player
  // The IR and taxi sections already say so; keep the injury tag only.
  const tag = x && statusTag(x)
  const shown = tag && !(row.badge === 'IR' && tag.label === 'IR') && !(row.badge === 'TX' && tag.label === 'Taxi') ? tag : null
  return (
    <GradCard
      color={starter && x ? nflColor(x.team) : null}
      minHeight={60}
      onClick={x ? () => onOpen(x.id, x.name) : undefined}
      style={{ padding: '8px 14px 8px 10px' }}
    >
      <span
        style={{
          width: 46,
          height: 28,
          flex: 'none',
          borderRadius: 4,
          display: 'grid',
          placeItems: 'center',
          background: 'var(--surf2)',
          color: starter ? 'var(--ink)' : 'var(--mute)',
          fontSize: 12,
          fontWeight: 700,
        }}
      >
        {row.badge}
      </span>
      {x ? (
        <>
          <Headshot id={x.id} name={x.name} size={40} />
          <Stack2 title={x.name} sub={<MetaLine text={playerSub(x, starter, false)} block={block} tag={shown} />} />
          <span className="num" style={{ fontWeight: 700, fontSize: 14 }}>
            {ovFigure(x, settings.valueDisplay, num)}
          </span>
        </>
      ) : (
        <>
          <span style={{ width: 40 }} />
          <Stack2 title={row.name ?? 'Empty'} sub={row.name ? row.pos : 'No one in this slot'} titleStyle={row.name ? undefined : { color: 'var(--mute)', fontWeight: 600 }} />
        </>
      )}
    </GradCard>
  )
}

/** The share radar (maths in core's shareRadar): value by position or role, or production. */
let lastBreakdown: Breakdown = 'pos'

function ValueRadar({ row, rows, n }: { row: TeamRow; rows: TeamRow[]; n: number }) {
  const [want, setWant] = useState<Breakdown>(lastBreakdown)
  const setMode = (m: Breakdown) => setWant((lastBreakdown = m))
  const [hover, setHover] = useState<string | null>(null)
  const r = useMemo(() => shareRadar(rows, row, n, want), [rows, row, n, want])
  const count = r.spokes.length

  const W = 300
  const H = 230
  const cx = W / 2
  const cy = H / 2 + 4
  const RAD = 78
  const pt = (i: number, f: number) => radarPoint(i, count, f, cx, cy, RAD)
  const poly = (fs: number[]) => fs.map((f, i) => pt(i, f).join(',')).join(' ')
  const color = teamColor(row.team.roster_id)
  const grid = 'color-mix(in oklab, var(--ink) 22%, transparent)'

  return (
    <div className="row" style={{ gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${r.title}: ${r.spokes.map(s => `${s.key} ${fmtPct(s.share)}`).join(', ')}`} style={{ flex: 'none', overflow: 'visible' }}>
        {[0.25, 0.75, 1].map(f => (
          <polygon key={f} points={poly(r.spokes.map(() => f))} fill="none" stroke={grid} strokeWidth={1} />
        ))}
        {r.spokes.map((_, i) => {
          const [x, y] = pt(i, 1)
          return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke={grid} strokeWidth={1} />
        })}
        <polygon points={poly(r.spokes.map(() => 0.5))} fill="none" stroke="var(--mute)" strokeWidth={1.5} strokeDasharray="4 4" />
        <polygon points={poly(r.spokes.map(s => s.rad))} fill={`color-mix(in oklab, ${color} 28%, transparent)`} stroke={color} strokeWidth={2} strokeLinejoin="round" />
        {r.spokes.map((s, i) => {
          const [x, y] = pt(i, s.rad)
          const [lx, ly] = pt(i, 1.24)
          const anchor = Math.abs(lx - cx) < 4 ? 'middle' : lx > cx ? 'start' : 'end'
          return (
            <g key={s.key} onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)}>
              <circle cx={x} cy={y} r={hover === s.key ? 6 : 4.5} fill={color} stroke="var(--card)" strokeWidth={2} />
              <text x={lx} y={ly - 2} textAnchor={anchor} fontSize={12} fontWeight={700} fill="var(--ink)">
                {s.key}
              </text>
              <text x={lx} y={ly + 12} textAnchor={anchor} fontSize={12} fill="var(--ink2)">
                {fmtTimes(s.times)}
              </text>
              <rect x={Math.min(lx, x) - 24} y={Math.min(ly, y) - 18} width={Math.abs(lx - x) + 48} height={Math.abs(ly - y) + 36} fill="transparent" />
            </g>
          )
        })}
      </svg>
      <div className="stack" style={{ gap: 8, minWidth: 170, flex: 1 }}>
        <Seg value={r.mode} onChange={setMode} options={breakdownOptions(rows)} />
        <div className="stack" style={{ gap: 2 }}>
          <span className="small" style={{ color: 'var(--ink2)' }}>{r.title}</span>
          <span className="num" style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.1 }}>
            {fmtPct(r.overall)}
          </span>
          <span className="small" style={{ color: 'var(--ink2)' }}>
            Each spoke is this team’s share against an even split ({fmtPct(r.even)}, the dashed ring). The outer ring is twice that.
          </span>
        </div>
        <div className="small" style={{ minHeight: 38, color: 'var(--ink2)', textWrap: 'pretty' }}>
          {hover ? r.describe(hover) : r.mix}
        </div>
      </div>
    </div>
  )
}
