// The desktop shell (hybrid 2b): a 248px sidebar with the wordmark, the league switcher, the seven
// sections (My team is your own team's page, this week's lineup first), Me (your portfolio, notes and
// scouting across every league) and Settings; a 72px top bar with the page title and a search that filters Players
// live; the page; a centred league modal and the toast. Player, Team and Settings push over a section.
import { useEffect, useState } from 'react'
import CrashGuard from './CrashGuard'
import Welcome from './Welcome'
import type { LeagueSummary, RosterInfo, Settings } from '@shared/types'
import { parseGuestInput, type Guest } from '@monte/core/guest'
import Onboarding from './Onboarding'
import { AppProvider, useApp, type Section } from './store'
import { TradeProvider, useTrade } from './tradeModel'
import { Btn, Check, ErrorBox, GradCard, Icon, LeagueAvatar, Link, Loading, Stack2, TeamAvatar, teamInitials, type IconName } from './ui'
import logoDark from './assets/logo-dark.png'
import League from './League'
import Trade from './Trade'
import Players from './Players'
import Picks from './Picks'
import Draft from './Draft'
import Games from './Games'
import Player from './Player'
import Team, { MyTeam } from './Team'
import { managerOf, teamLabel } from './names'
import SettingsPage from './Settings'
import Me from './Me'
import Chat from './Chat'
import { UpdateCard } from './Update'

const SECTIONS: Array<{ id: Section; label: string; icon: IconName }> = [
  { id: 'team', label: 'My team', icon: 'lineup' },
  { id: 'league', label: 'League', icon: 'league' },
  { id: 'trade', label: 'Trade', icon: 'trade' },
  { id: 'players', label: 'Players', icon: 'players' },
  { id: 'picks', label: 'Picks', icon: 'picks' },
  { id: 'draft', label: 'Draft', icon: 'draft' },
  { id: 'games', label: 'Games', icon: 'games' },
]

export function formatLabel(l: LeagueSummary): string {
  const parts = [`${l.total_rosters}-team`, l.superflex ? 'SF' : '1QB']
  if (l.tePremium > 0) parts.push(`${l.tePremium} TEP`)
  return parts.join(' · ')
}

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null)
  useEffect(() => void window.monte.getSettings().then(setSettings), [])
  if (!settings) return null
  if (!settings.userId)
    return (
      <Onboarding
        onDone={async user => setSettings(await window.monte.setSettings({ username: user.display_name, userId: user.user_id, displayName: user.display_name }))}
      />
    )
  return (
    <AppProvider settings={settings} setSettingsState={setSettings}>
      <TradeProvider>
        <Shell />
      </TradeProvider>
    </AppProvider>
  )
}

function Shell() {
  const app = useApp()
  const { count } = useTrade()
  const { leagues, selected, context, contextError, loadContext, section, page, go, playersUi, setPlayersUi, toast, hideToast } = app
  const [leaguesOpen, setLeaguesOpen] = useState(false)
  const league = leagues.find(l => l.league_id === selected)
  // In guest mode the team on show is the friend's: nothing on screen should call it "my" or "you".
  const guestName = app.guest ? (app.hide ? 'A friend' : app.guest.name) : null
  const me = context?.rosters.find(r => r.roster_id === context.myRosterId)
  const kicker = [context && context.week > 0 ? `wk ${context.week}` : null, me ? `${me.wins}-${me.losses}` : null, league ? formatLabel(league) : null]
    .filter(Boolean)
    .join(' · ')
    // no-break spaces except beside a "·", so a wrap falls between parts ("0.5 TEP" stays whole)
    .replace(/(?<!·) (?!·)/g, '\u00a0')
  const title = page
    ? page.kind === 'player'
      ? page.name
      : page.kind === 'team'
      ? app.hide
        ? teamLabel(page.rid)
        : page.name
      : page.kind === 'chat'
      ? 'Messages'
      : page.kind === 'me'
      ? guestName ?? 'Me'
      : 'Settings'
    : section === 'team' && guestName
    ? `${guestName}’s team`
    : SECTIONS.find(s => s.id === section)!.label

  let body: React.ReactNode
  if (page?.kind === 'settings') body = <SettingsPage />
  else if (page?.kind === 'chat') body = <Chat />
  else if (page?.kind === 'me') body = <Me />
  else if (contextError) body = <ErrorBox message={`Could not load league: ${contextError}`} onRetry={loadContext} />
  else if (!context) body = <Loading label={selected ? 'Loading league…' : 'Loading your leagues…'} />
  else if (page?.kind === 'player') body = <Player key={page.id} id={page.id} fallbackName={page.name} />
  else if (page?.kind === 'team') body = <Team key={page.rid} rid={page.rid} />
  else
    body = {
      league: <League key={context.league.league_id} />,
      team: <MyTeam key={context.league.league_id} />,
      trade: <Trade key={context.league.league_id} />,
      players: <Players key={context.league.league_id} />,
      picks: <Picks key={context.league.league_id} />,
      draft: <Draft key={context.league.league_id} />,
      games: <Games key={context.league.league_id} />,
    }[section]

  return (
    <div className="app">
      <aside className="side">
        <div className="wordmark">
          <img src={logoDark} alt="" width={30} height={30} />
          Monte
        </div>
        <button className="lg-switch" onClick={() => setLeaguesOpen(true)} title="Switch league">
          <span className="stack" style={{ flex: 1, minWidth: 0 }}>
            <span className="trunc" style={{ fontWeight: 700, fontSize: 14 }}>
              {league?.name ?? 'Choose a league'}
            </span>
            {/* wraps to a second line rather than cutting off the format (the TE premium is last) */}
            <span style={{ fontSize: 12, color: 'var(--ink2)', lineHeight: 1.35, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {kicker}
            </span>
            {app.guest && (
              <span className="trunc" style={{ fontSize: 12, fontWeight: 700, color: 'var(--acc)' }}>
                Guest: {app.hide ? 'a friend' : app.guest.name}
              </span>
            )}
          </span>
          <Icon name="chevronDown" size={14} stroke={2.4} style={{ color: 'var(--mute)' }} />
        </button>
        {SECTIONS.map(s => (
          <button key={s.id} className={`nav-item${!page && section === s.id ? ' on' : ''}`} onClick={() => go(s.id)}>
            <Icon name={s.icon} />
            <span style={{ flex: 1 }}>{s.id === 'team' && guestName ? 'Their team' : s.label}</span>
            {s.id === 'trade' && count > 0 && (
              <span className="nav-badge quiet" title={`${count} in the trade you’re building`}>
                {count}
              </span>
            )}
          </button>
        ))}
        <button className={`nav-item${page?.kind === 'chat' ? ' on' : ''}`} onClick={() => app.openChat()}>
          <Icon name="chat" />
          <span style={{ flex: 1 }}>Messages</span>
          {app.chat.unread > 0 && <span className="nav-badge">{app.chat.unread}</span>}
        </button>
        <div style={{ flex: 1 }} />
        <UpdateCard />
        {/* Me: the one part of Monte that isn't about the open league. */}
        <button className={`nav-item${page?.kind === 'me' ? ' on' : ''}`} onClick={() => app.openMe()} aria-label="Me" title="Your portfolio, notes and scouting across every league">
          <span className="face" style={{ width: 22, height: 22, fontSize: 10, flex: 'none', color: 'var(--ink)' }} aria-hidden>
            {me?.avatar ? <img src={me.avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : teamInitials(guestName ?? (app.hide ? 'Me' : app.settings.displayName ?? app.settings.username ?? 'Me'))}
          </span>
          <span className="trunc" style={{ flex: 1 }}>{guestName ?? 'Me'}</span>
        </button>
        <button className={`nav-item quiet${page?.kind === 'settings' ? ' on' : ''}`} onClick={app.openSettings}>
          <Icon name="gear" stroke={1.7} />
          <span>Settings</span>
        </button>
      </aside>

      <main className="main">
        <header className="topbar">
          {page && (
            <button onClick={app.back} aria-label="Back" style={{ width: 40, height: 40, borderRadius: 6, background: 'var(--surf)', display: 'grid', placeItems: 'center' }}>
              <Icon name="back" stroke={2} />
            </button>
          )}
          <h1 className="trunc">{title}</h1>
          <label className="search-pill">
            <Icon name="search" size={18} stroke={2} style={{ color: 'var(--mute)' }} />
            <input
              placeholder="Search players"
              value={playersUi.q}
              onChange={e => {
                const q = e.target.value
                setPlayersUi(u => ({ ...u, q }))
                if (page || section !== 'players') go('players')
              }}
            />
          </label>
        </header>
        {app.guest && (
          <div className="row" style={{ gap: 12, padding: '10px 18px', margin: '0 32px 8px', borderRadius: 6, background: 'var(--acc-tint)', alignItems: 'center' }}>
            <span style={{ flex: 1, fontSize: 14 }}>
              <b>Guest mode.</b> Monte is reading {app.hide ? 'a friend' : app.guest.name}’s leagues as theirs. Nothing is sent to Sleeper and none of it is saved to your leagues.
            </span>
            <Btn size="sm" label="Back to my leagues" onClick={app.exitGuest} />
          </div>
        )}
        <div className="scroll" ref={app.scrollRef}>
          {/* Keyed so moving to another screen recovers from a crash on this one. */}
          <CrashGuard key={`${selected}|${section}|${page ? JSON.stringify(page) : ''}`}>{body}</CrashGuard>
        </div>
      </main>

      {leaguesOpen && <LeaguesModal onClose={() => setLeaguesOpen(false)} />}
      {!app.settings.welcomed && !app.guest && <Welcome />}
      {toast && (
        <div className="toast" role="status">
          <span className="msg">{toast.msg}</span>
          {toast.action && (
            <button
              className="btn sm primary"
              onClick={() => {
                const a = toast.action!
                hideToast()
                a.onClick()
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function LeaguesModal({ onClose }: { onClose: () => void }) {
  const { leagues, allLeagues, toggleLeagueHidden, selected, selectLeague, leagueError, loadLeagues, guest, exitGuest, hide } = useApp()
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Leagues">
        <div className="modal-title row" style={{ paddingBottom: 4, justifyContent: 'space-between', alignItems: 'center' }}>
          {guest ? `${hide ? 'A friend' : guest.name}’s leagues` : 'Leagues'}
          {allLeagues.length > 1 && <Link label={editing ? 'Done' : 'Edit'} onClick={() => setEditing(e => !e)} />}
        </div>
        {leagueError && <ErrorBox message={leagueError} onRetry={loadLeagues} />}
        {editing && (
          <span className="small mute" style={{ paddingBottom: 4 }}>
            Untick a league to hide it. Hidden leagues stay out of Monte’s screens and send no alerts.
          </span>
        )}
        {editing &&
          [...allLeagues].sort((a, b) => Number(!!a.hidden) - Number(!!b.hidden)).map(l => (
            <GradCard key={l.league_id} color={null} minHeight={60} style={{ opacity: l.hidden ? 0.6 : 1 }} title={l.hidden ? `Show ${l.name}` : `Hide ${l.name}`} onClick={() => toggleLeagueHidden(l.league_id)}>
              <LeagueAvatar name={l.name} src={l.avatar} />
              <Stack2 title={l.name} sub={l.hidden ? 'Hidden' : l.league_id === selected ? `Open now · ${formatLabel(l)}` : formatLabel(l)} />
              <Check on={!l.hidden} size={28} />
            </GradCard>
          ))}
        {!editing && leagues.map(l => (
          <GradCard
            key={l.league_id}
            color={null}
            minHeight={60}
            onClick={() => {
              selectLeague(l.league_id)
              onClose()
            }}
          >
            <LeagueAvatar name={l.name} src={l.avatar} />
            <Stack2 title={l.name} sub={formatLabel(l)} />
            <Check on={l.league_id === selected} off="transparent" size={28} />
          </GradCard>
        ))}
        {!editing && guest && (
          <Btn
            label="Back to my leagues"
            onClick={() => {
              exitGuest()
              onClose()
            }}
          />
        )}
        {!editing && <GuestPicker onDone={onClose} />}
      </div>
    </div>
  )
}

/** Guest mode's way in: a friend's Sleeper username, or a league (id or link) and then their team. */
function GuestPicker({ onDone }: { onDone: () => void }) {
  const { settings, openGuest, hide } = useApp()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [teams, setTeams] = useState<{ leagueId: string; name: string; rosters: RosterInfo[] } | null>(null)
  const recent = settings.recentGuests ?? []
  const open = (g: Guest) => {
    openGuest(g)
    onDone()
  }
  const look = async () => {
    const input = parseGuestInput(text)
    if (!input || busy) return
    setBusy(true)
    setError(null)
    setTeams(null)
    if (input.kind === 'user') {
      const r = await window.monte.findUser(input.name)
      const ls = r.ok ? await window.monte.listLeagues(r.value.user_id) : null
      setBusy(false)
      if (!r.ok) return setError(r.error)
      if (ls && !ls.ok) return setError(ls.error)
      if (ls && !ls.value.length) return setError(`${r.value.display_name} has no Sleeper leagues this season. A league link works for an older one.`)
      return open({ userId: r.value.user_id, name: r.value.display_name })
    }
    const r = await window.monte.leagueContext(input.id, '')
    setBusy(false)
    if (!r.ok) return setError(`No Sleeper league with that id: ${r.error}`)
    setTeams({ leagueId: input.id, name: r.value.league.name, rosters: r.value.rosters.filter(x => x.owner_id) })
  }
  return (
    <div className="stack" style={{ gap: 8, paddingTop: 12, borderTop: '1px solid var(--surf2)', marginTop: 4 }}>
      <span style={{ fontWeight: 700 }}>Look at a friend’s team</span>
      <span className="small mute">Their Sleeper username, or a league link. Monte reads their leagues as theirs for a one-off look; nothing is added to yours or sent to Sleeper.</span>
      <div className="row" style={{ gap: 8 }}>
        <label className="field" style={{ flex: 1 }}>
          <input placeholder="Username or league link" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && void look()} />
        </label>
        <Btn label={busy ? 'Looking…' : 'Look'} disabled={busy || !text.trim()} onClick={() => void look()} />
      </div>
      {error && <ErrorBox message={error} />}
      {teams && (
        <>
          <span className="small mute">Whose team in {hide ? 'that league' : teams.name}?</span>
          {teams.rosters.map(r => (
            <GradCard key={r.roster_id} color={null} minHeight={52} onClick={() => open({ userId: r.owner_id!, name: r.display_name, leagueId: teams.leagueId })}>
              <TeamAvatar rid={r.roster_id} name={r.team_name} src={r.avatar} size={34} />
              <Stack2 title={hide ? teamLabel(r.roster_id) : r.team_name} sub={[managerOf(r, hide), `${r.wins}-${r.losses}`].filter(Boolean).join(' · ')} />
            </GradCard>
          ))}
        </>
      )}
      {!teams && recent.length > 0 && (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {recent.map(g => (
            <Btn key={g.userId} size="sm" label={hide ? 'A friend' : g.name} onClick={() => open(g)} />
          ))}
        </div>
      )}
    </div>
  )
}
