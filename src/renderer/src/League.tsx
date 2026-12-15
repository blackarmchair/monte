// League, six tabs. Playoffs: the bracket (see Playoffs.tsx). This week: what needs you. Standings: where you stand, then the table; click a team for its page (Team).
// Matchups: this week's pairs, yours first and open, with Monte's win chance. Trades: your open
// offers (Sleeper connected) and the league's completed trades. Rules: the league's settings.
import { managerOf, sheetName } from '@shared/names'
import { useMemo, useState } from 'react'
import { Rules, ThisWeek, Trades } from './LeagueTabs'
import { Schedule } from './Schedule'
import { Playoffs } from './Playoffs'
import { useApp } from './store'
import { ErrorBox, GradCard, HeatChip, kfmt, Loading, NeedsSheet, RING_SOFT, Seg, Stack2, TeamAvatar, teamColor, useHeat } from './ui'
import { record, thinnest, useOverview } from './overviewLogic'
import { roomLine, scoutTag } from '@shared/scout/view'
import { STARTERS_NOTE } from '@monte/core/starterQuality'

type Sort = 'overall' | 'starter' | 'record'
const SORTS: Array<{ value: Sort; label: string }> = [
  { value: 'overall', label: 'Value' },
  { value: 'starter', label: 'Starters' },
  { value: 'record', label: 'Record' },
]

type Tab = 'week' | 'standings' | 'matchups' | 'playoffs' | 'trades' | 'rules'

// The tab last shown, so Back from a team (or a trip to another section) lands where you left.
let lastTab: Tab = 'week'

export default function League() {
  const [tab, setTabState] = useState<Tab>(lastTab)
  const setTab = (t: Tab) => setTabState((lastTab = t))
  return (
    <div className="page stack" style={{ gap: 20 }}>
      <Seg
        lg
        value={tab}
        onChange={setTab}
        options={[
          { value: 'week', label: 'This week' },
          { value: 'standings', label: 'Standings' },
          { value: 'matchups', label: 'Matchups' },
          { value: 'playoffs', label: 'Playoffs' },
          { value: 'trades', label: 'Trades' },
          { value: 'rules', label: 'Rules' },
        ]}
      />
      {tab === 'week' ? <ThisWeek onTrades={() => setTab('trades')} /> : tab === 'standings' ? <Standings /> : tab === 'matchups' ? <Schedule /> : tab === 'playoffs' ? <Playoffs /> : tab === 'trades' ? <Trades /> : <Rules />}
    </div>
  )
}

function Standings() {
  const { context, sheet, openTeam, hide, scouts, guest } = useApp()
  // How each manager trades, once scouting has read them (never your own).
  const scoutOf = (rid: number) => {
    const owner = rid === context?.myRosterId ? null : context?.rosters.find(x => x.roster_id === rid)?.owner_id
    return owner ? scouts[owner] : undefined
  }
  const room = roomLine((context?.rosters ?? []).flatMap(x => scoutOf(x.roster_id) ?? []))
  const { res, data, rows, n, load, simBusy, simError, runBB } = useOverview()
  const { rank } = useHeat()
  const [sort, setSort] = useState<Sort>('overall')
  const ordered = useMemo(() => [...rows].sort((a, b) => (a.ranks[sort] ?? 99) - (b.ranks[sort] ?? 99)), [rows, sort])

  if (!sheet) return <NeedsSheet />

  const me = context?.myRosterId ?? null
  const myRow = rows.find(r => r.team.roster_id === me)
  const need = myRow && thinnest(myRow)

  return (
    <div className="stack" style={{ gap: 20, maxWidth: 860 }}>
      {myRow && need && (
        <div className="hero" style={{ padding: 24 }}>
          <div className="small mute">
            {[context && context.week > 0 ? `Week ${context.week}` : null, record(myRow.team), myRow.tier?.name].filter(Boolean).join(' · ')}
          </div>
          <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.15, letterSpacing: '-.01em', textWrap: 'pretty' }}>
            {guest ? `${hide ? 'This team' : guest.name} is` : "You're"} #{myRow.ranks.overall} in value and {myRow.ranks.starter ? `#${myRow.ranks.starter}` : '…'} in starters.
          </div>
          <div className="sub" style={{ fontSize: 15 }}>
            {need} is {guest ? 'their' : 'your'} thinnest spot, #{myRow.pos[need].rank} of {n}.{simBusy ? ' Simulating pick values…' : ''}
          </div>
        </div>
      )}
      {res && !res.ok && <ErrorBox message={res.error} onRetry={load} />}
      {simError && <ErrorBox message={`Pick values need the sim, which failed: ${simError}`} onRetry={() => runBB()} />}
      {!data && !(res && !res.ok) && <Loading label="Reading your rankings file…" />}

      {data && (
        <div className="stack" style={{ gap: 8 }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: 10, paddingBottom: 2 }}>
            <span className="title-l">Standings</span>
            <Seg value={sort} onChange={setSort} options={SORTS} />
          </div>
          {room && <span className="small mute">{room}</span>}
          {sort === 'starter' && <span className="small mute">{STARTERS_NOTE}</span>}
          {ordered.map((r, i) => {
            const rid = r.team.roster_id
            const rk = r.ranks[sort]
            const metric = sort === 'overall' ? kfmt(r.value) : sort === 'starter' ? (r.starterPPG != null ? `${r.starterPPG.toFixed(0)}/wk` : '…') : record(r.team)
            const sub =
              sort === 'overall'
                ? `${record(r.team)} · Starters ${r.ranks.starter ? `#${r.ranks.starter}` : '…'}`
                : sort === 'starter'
                ? `${record(r.team)} · Value #${r.ranks.overall}`
                : `${r.tier?.name ?? 'Tier pending'} · Value #${r.ranks.overall}`
            const tag = scoutTag(scoutOf(rid))
            return (
              <GradCard
                key={rid}
                color={teamColor(rid)}
                minHeight={68}
                ring={rid === me ? RING_SOFT : undefined}
                onClick={() => openTeam(rid, r.team.team_name)}
                style={{ gap: 14 }}
              >
                <span className="num mute" style={{ width: 18, fontSize: 14, fontWeight: 600 }}>
                  {i + 1}
                </span>
                <TeamAvatar rid={rid} name={r.team.team_name} />
                <Stack2 title={r.team.team_name} sub={[managerOf(r.team, hide), sub, tag].filter(Boolean).join(' · ')} size={16} />
                <HeatChip label={metric} colors={rank(rk, n)} />
              </GradCard>
            )
          })}
          <div className="small mute" style={{ paddingTop: 4 }}>
            {sheetName(data.sheet.name, hide)} · {data.sheet.ranked} players matched
            {data.sheet.unmatched.length ? ` · ${data.sheet.unmatched.length} sheet names didn't match Sleeper` : ''}
          </div>
        </div>
      )}
    </div>
  )
}
