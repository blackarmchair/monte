// Me: what is yours across every league, not just the open one. Portfolio is how many of your
// leagues you hold each player in (core portfolio.ts); Notes is every private note you've written;
// Scouting is the dossier your league-mates can read about you. In guest mode it is the friend's
// portfolio and dossier, and no notes.
import { useEffect, useState } from 'react'
import type { Result } from '@shared/types'
import { allNotes, setLeagueNote, setPlayerNote } from '@monte/core/notes'
import { hasRedraft, isHeavy, PORTFOLIO_POS, portfolioView, shareLine, spotWord, type Portfolio, type PortfolioRow } from '@monte/core/portfolio'
import { NoteBox } from './Notes'
import Scouting from './Scouting'
import { useApp, type MeTab } from './store'
import { ErrorBox, GradCard, Headshot, Link, Loading, nflColor, num, Pills, Seg, Stack2, StatTile, Tag } from './ui'

export default function Me() {
  const { settings, guest, hide, meTab, setMeTab } = useApp()
  const tabs: Array<{ value: MeTab; label: string }> = [{ value: 'portfolio', label: 'Portfolio' }, ...(guest ? [] : [{ value: 'notes' as const, label: 'Notes' }]), { value: 'scouting', label: 'Scouting' }]
  const tab = guest && meTab === 'notes' ? 'portfolio' : meTab
  return (
    <div className="page stack" style={{ gap: 20 }}>
      <Seg lg value={tab} onChange={setMeTab} options={tabs} />
      {tab === 'portfolio' && <PortfolioTab key={settings.userId} />}
      {tab === 'notes' && (hide ? <div className="mute">Your notes are hidden while Hide names is on.</div> : <NotesTab />)}
      {tab === 'scouting' && settings.userId && <Scouting userId={settings.userId} self={!guest} />}
    </div>
  )
}

/** A league's name as the rest of Monte shows it (numbered when names are hidden). */
function useLeagueName() {
  const { allLeagues, hide } = useApp()
  const names = new Map(allLeagues.map(l => [l.league_id, l.name]))
  return (id: string, fallback?: string) => names.get(id) ?? (hide || !fallback ? 'A league not listed' : fallback)
}

function PortfolioTab() {
  const { settings, guest, openPlayer } = useApp()
  const leagueName = useLeagueName()
  const [res, setRes] = useState<Result<Portfolio> | null>(null)
  const [busy, setBusy] = useState(false)
  const [pos, setPos] = useState('All')
  const [scope, setScope] = useState<'dynasty' | 'all'>('dynasty')
  const load = () => {
    if (!settings.userId) return
    setBusy(true)
    void window.monte.portfolio(settings.userId).then(r => {
      setRes(r)
      setBusy(false)
    })
  }
  // Hidden leagues are left out, so showing or hiding one reads again.
  useEffect(load, [settings.userId, (settings.hiddenLeagues ?? []).join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!res) return <Loading label="Reading your rosters in every league…" />
  if (!res.ok) return <ErrorBox message={res.error} onRetry={load} />
  const p = res.value
  const mixed = hasRedraft(p)
  const v = portfolioView(p, { dynastyOnly: mixed && scope === 'dynasty', pos: pos === 'All' ? undefined : pos })
  const heavy = portfolioView(p, { dynastyOnly: mixed && scope === 'dynasty' }).rows.filter(isHeavy)
  const your = guest ? 'their' : 'your'
  if (!p.leagues.length) return <div className="mute">{p.failed ? 'None of the leagues could be read. Try again in a moment.' : `No teams in ${your} leagues this season.`}</div>

  return (
    <div className="stack" style={{ gap: 20, maxWidth: 980 }}>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <span className="small mute" style={{ flex: 1 }}>
          How many of {your} {v.of} {mixed && scope === 'dynasty' ? 'dynasty ' : ''}league{v.of === 1 ? '' : 's'} hold each player. Hidden leagues are left out.
          {p.failed ? ` ${p.failed} league${p.failed === 1 ? '' : 's'} couldn’t be read and ${p.failed === 1 ? 'isn’t' : 'aren’t'} counted.` : ''}
        </span>
        {mixed && <Seg value={scope} onChange={setScope} options={[{ value: 'dynasty', label: 'Dynasty' }, { value: 'all', label: 'All leagues' }]} />}
        <Link label={busy ? 'Reading…' : 'Refresh'} disabled={busy} onClick={load} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 8 }}>
        {v.byPos.map(b => (
          <StatTile key={b.pos} k={b.pos} v={`${Math.round(b.pct * 100)}%`} sub={`${b.shares} roster spot${b.shares === 1 ? '' : 's'}`} size={26} />
        ))}
      </div>

      {heavy.length > 0 && (
        <div className="stack" style={{ gap: 8, padding: '14px 18px', borderRadius: 6, background: 'var(--acc-tint)' }}>
          <span style={{ fontWeight: 700 }}>
            {guest ? 'They are' : 'You’re'} heavy on {heavy.length} player{heavy.length === 1 ? '' : 's'}
          </span>
          <span className="small mute">Held in at least three leagues and at least half of them.</span>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {heavy.map(r => (
              <button key={r.id} onClick={() => openPlayer(r.id, r.name)} style={{ padding: '4px 10px', borderRadius: 4, background: 'var(--surf)', fontWeight: 600, fontSize: 13 }}>
                {r.name} · {r.held} of {r.of}
              </button>
            ))}
          </div>
        </div>
      )}

      <Pills value={pos} onChange={setPos} options={['All', ...PORTFOLIO_POS].map(x => ({ value: x, label: x }))} />
      <div className="stack" style={{ gap: 6 }}>
        {v.rows.length === 0 && <div className="mute">No {pos === 'All' ? 'players' : `${pos}s`} held.</div>}
        {v.rows.map(r => (
          <ShareRow key={r.id} r={r} leagueName={id => leagueName(id, p.leagues.find(l => l.leagueId === id)?.name)} onOpen={() => openPlayer(r.id, r.name)} />
        ))}
      </div>
      <span className="small mute">
        Market value is FantasyCalc’s for a 12-team superflex league, so it is the same yardstick in every league. Opening a player shows him in the league that’s open now.
      </span>
    </div>
  )
}

function ShareRow({ r, leagueName, onOpen }: { r: PortfolioRow; leagueName: (id: string) => string; onOpen: () => void }) {
  const where = r.where.map(w => `${leagueName(w.leagueId)}${w.spot === 'bench' ? '' : ` (${spotWord(w.spot)})`}`).join(' · ')
  return (
    <GradCard color={nflColor(r.team)} minHeight={64} onClick={onOpen} title={where}>
      <Headshot id={r.id} name={r.name} size={40} />
      <span className="stack" style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <Stack2 title={r.name} sub={[r.pos, r.team, r.age].filter(x => x != null && x !== '').join(' · ')} right={isHeavy(r) ? <Tag label="Heavy" tone="acc" /> : undefined} />
        <span className="small mute trunc">{where}</span>
      </span>
      <span className="stack" style={{ width: 190, gap: 5, flex: 'none' }}>
        <span className="num" style={{ fontWeight: 700, fontSize: 14, textAlign: 'right' }}>
          {shareLine(r)}
        </span>
        <span style={{ height: 6, borderRadius: 3, background: 'var(--surf2)', overflow: 'hidden' }}>
          <span style={{ display: 'block', height: '100%', width: `${Math.round(r.share * 100)}%`, background: isHeavy(r) ? 'var(--acc)' : 'var(--ink2)' }} />
        </span>
      </span>
      <span className="stack" style={{ width: 96, flex: 'none', alignItems: 'flex-end' }}>
        <span className="num" style={{ fontWeight: 700, fontSize: 14 }}>
          {r.market != null ? num(r.market) : '—'}
        </span>
        <span className="small mute">{r.rank != null ? `sheet #${r.rank}` : 'not on sheet'}</span>
      </span>
    </GradCard>
  )
}

function NotesTab() {
  const { settings, setSettings, selected, selectLeague, openPlayer, allLeagues } = useApp()
  const leagueName = useLeagueName()
  const all = allNotes(settings)
  if (!all.length)
    return (
      <div className="stack" style={{ gap: 6, maxWidth: 720 }}>
        <span style={{ fontWeight: 700 }}>No notes yet</span>
        <span className="mute">Write one on any player’s page, or on a league’s This week tab. A player’s note belongs to the league that’s open when you write it, so “stash” in one league doesn’t follow him to the next. Notes stay on this computer and nobody else sees them.</span>
      </div>
    )
  const open = (leagueId: string, id: string, name: string) => {
    if (leagueId !== selected) selectLeague(leagueId)
    openPlayer(id, name)
  }
  return (
    <div className="stack" style={{ gap: 28, maxWidth: 820 }}>
      <span className="small mute">Every note you’ve written, newest league first. They stay on this computer; nobody else sees them.</span>
      {all.map(l => {
        const listed = allLeagues.some(x => x.league_id === l.leagueId)
        return (
          <section key={l.leagueId} className="stack" style={{ gap: 10 }}>
            <span className="row" style={{ gap: 12 }}>
              <span className="label" style={{ flex: 1 }}>
                {leagueName(l.leagueId)}
              </span>
              {listed && l.leagueId !== selected && <Link label="Open league" onClick={() => selectLeague(l.leagueId)} />}
            </span>
            {l.league && <NoteBox note={l.league} add="Add a league note" placeholder="A note on this league" onSave={text => void setSettings({ leagueNotes: setLeagueNote(settings, l.leagueId, text) })} />}
            {l.players.map(n => (
              <div key={n.id} className="stack" style={{ gap: 6 }}>
                <span className="row" style={{ gap: 10 }}>
                  <Headshot id={n.id} name={n.name} size={28} />
                  <span style={{ fontWeight: 700 }}>{n.name}</span>
                  <span className="small mute" style={{ flex: 1 }}>
                    {[n.pos, n.team].filter(Boolean).join(' · ')}
                  </span>
                  {listed && <Link label="Open player" onClick={() => open(l.leagueId, n.id, n.name)} />}
                </span>
                <NoteBox note={n} add="Add a note" placeholder={`A note on ${n.name}`} onSave={text => void setSettings({ playerNotes: setPlayerNote(settings, l.leagueId, n, text) })} />
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
