// Me (from the header's avatar): what is yours across every league, not just the open one.
// Portfolio is how many of your leagues you hold each player in (core portfolio.ts); Notes is every
// private note you've written; Scouting is the dossier your league-mates can read about you. The
// gear in its header opens Settings. In guest mode it is the friend's portfolio and dossier, and no notes.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import type { Result } from '@monte/core/types'
import { allNotes, setLeagueNote, setPlayerNote } from '@monte/core/notes'
import { hasRedraft, isHeavy, PORTFOLIO_POS, portfolioView, shareLine, spotWord, type Portfolio, type PortfolioRow } from '@monte/core/portfolio'
import { monte } from '@/lib/monte'
import { useRefreshable } from '@/lib/refresh'
import { useApp, type MeTab } from '@/lib/store'
import AppHeader from '@/ui/AppHeader'
import { Icon } from '@/ui/icons'
import { Btn, Card, ErrorBox, Headshot, Loading, Pills, Row, Screen, Section, Seg, Stack2, StatTile, T, Tabs, Tag, num } from '@/ui/kit'
import { nflColor, R, useTheme } from '@/ui/theme'
import { NoteBox } from './Notes'
import Scouting from './Scouting'

export default function Me() {
  const t = useTheme()
  const { settings, guest, hide, meTab, setMeTab } = useApp()
  const tabs: Array<{ value: MeTab; label: string }> = [{ value: 'portfolio', label: 'Portfolio' }, ...(guest ? [] : [{ value: 'notes' as const, label: 'Notes' }]), { value: 'scouting', label: 'Scouting' }]
  const tab = guest && meTab === 'notes' ? 'portfolio' : meTab
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <AppHeader
        title={guest ? (hide ? 'A friend' : guest.name) : 'Me'}
        sub="Across every league"
        right={
          <Pressable onPress={() => router.navigate('/settings')} hitSlop={4} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Settings">
            <Icon name="gear" color={t.ink2} stroke={1.7} />
          </Pressable>
        }
      />
      <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
        <Tabs value={tab} onChange={setMeTab} options={tabs} />
      </View>
      <Screen gap={14}>
        {tab === 'portfolio' && <PortfolioTab key={settings?.userId} />}
        {tab === 'notes' && (hide ? <T c="mute">Your notes are hidden while Hide names is on.</T> : <NotesTab />)}
        {tab === 'scouting' && !!settings?.userId && <Scouting userId={settings.userId} self={!guest} />}
      </Screen>
    </View>
  )
}

/** A league's name as the rest of Monte shows it (numbered when names are hidden). */
function useLeagueName() {
  const { allLeagues, hide } = useApp()
  const names = new Map(allLeagues.map(l => [l.league_id, l.name]))
  return (id: string, fallback?: string) => names.get(id) ?? (hide || !fallback ? 'A league not listed' : fallback)
}

function PortfolioTab() {
  const t = useTheme()
  const { settings, guest, openPlayer } = useApp()
  const leagueName = useLeagueName()
  const [res, setRes] = useState<Result<Portfolio> | null>(null)
  const [busy, setBusy] = useState(false)
  const [pos, setPos] = useState('All')
  const [scope, setScope] = useState<'dynasty' | 'all'>('dynasty')
  const userId = settings?.userId
  const load = () => {
    if (!userId) return
    setBusy(true)
    void monte.portfolio(userId).then(r => {
      setRes(r)
      setBusy(false)
    })
  }
  // Hidden leagues are left out, so showing or hiding one reads again.
  useEffect(load, [userId, (settings?.hiddenLeagues ?? []).join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  useRefreshable(async () => {
    if (userId) setRes(await monte.portfolio(userId))
  })

  if (!res) return <Loading label="Reading your rosters in every league…" />
  if (!res.ok) return <ErrorBox message={res.error} onRetry={load} />
  const p = res.value
  const mixed = hasRedraft(p)
  const dynastyOnly = mixed && scope === 'dynasty'
  const v = portfolioView(p, { dynastyOnly, pos: pos === 'All' ? undefined : pos })
  const heavy = portfolioView(p, { dynastyOnly }).rows.filter(isHeavy)
  const your = guest ? 'their' : 'your'
  if (!p.leagues.length) return <T c="mute">{p.failed ? 'None of the leagues could be read. Try again in a moment.' : `No teams in ${your} leagues this season.`}</T>

  return (
    <View style={{ gap: 14 }}>
      <Row gap={12} align="flex-start">
        <T v="small" c="mute" style={{ flex: 1 }}>
          How many of {your} {v.of} {dynastyOnly ? 'dynasty ' : ''}league{v.of === 1 ? '' : 's'} hold each player. Hidden leagues are left out.
          {p.failed ? ` ${p.failed} couldn’t be read and ${p.failed === 1 ? 'isn’t' : 'aren’t'} counted.` : ''}
        </T>
        <Btn kind="link" label={busy ? 'Reading…' : 'Refresh'} disabled={busy} onPress={load} style={{ minHeight: 20 }} />
      </Row>
      {mixed && <Seg fill value={scope} onChange={setScope} options={[{ value: 'dynasty', label: 'Dynasty' }, { value: 'all', label: 'All leagues' }]} />}

      <Row gap={6} align="stretch">
        {v.byPos.map(b => (
          <StatTile key={b.pos} k={b.pos} v={`${Math.round(b.pct * 100)}%`} sub={`${b.shares} spot${b.shares === 1 ? '' : 's'}`} size={20} />
        ))}
      </Row>

      {heavy.length > 0 && (
        <View style={{ gap: 8, padding: 16, borderRadius: R.hero, backgroundColor: t.accTint }}>
          <T v="bold" size={16}>
            {guest ? 'They are' : 'You’re'} heavy on {heavy.length} player{heavy.length === 1 ? '' : 's'}
          </T>
          <T v="small" c="ink2">
            Held in at least three leagues and at least half of them.
          </T>
          <Row gap={6} wrap style={{ rowGap: 6 }}>
            {heavy.map(r => (
              <Pressable key={r.id} onPress={() => openPlayer(r.id, r.name)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: R.chip, backgroundColor: t.surf }}>
                <T v="smallSemi">
                  {r.name} · {r.held} of {r.of}
                </T>
              </Pressable>
            ))}
          </Row>
        </View>
      )}

      <Pills value={pos} onChange={setPos} options={['All', ...PORTFOLIO_POS].map(x => ({ value: x, label: x }))} />
      {v.rows.length === 0 && <T c="mute">No {pos === 'All' ? 'players' : `${pos}s`} held.</T>}
      {v.rows.map(r => (
        <ShareRow key={r.id} r={r} leagueName={id => leagueName(id, p.leagues.find(l => l.leagueId === id)?.name)} onOpen={() => openPlayer(r.id, r.name)} />
      ))}
      <T v="small" c="mute">
        Market value is FantasyCalc’s for a 12-team superflex league, so it is the same yardstick in every league. Opening a player shows him in the league that’s open now.
      </T>
    </View>
  )
}

function ShareRow({ r, leagueName, onOpen }: { r: PortfolioRow; leagueName: (id: string) => string; onOpen: () => void }) {
  const t = useTheme()
  const heavy = isHeavy(r)
  const where = r.where.map(w => `${leagueName(w.leagueId)}${w.spot === 'bench' ? '' : ` (${spotWord(w.spot)})`}`).join(' · ')
  return (
    <Card pad={12} gap={8} onPress={onOpen}>
      <Row gap={12}>
        <Headshot id={r.id} name={r.name} size={40} color={nflColor(t, r.team)} />
        <Stack2 title={r.name} sub={[r.pos, r.team, r.age, r.rank != null ? `sheet #${r.rank}` : null].filter(x => x != null && x !== '').join(' · ')} right={heavy ? <Tag label="Heavy" tone="acc" /> : undefined} />
        <View style={{ alignItems: 'flex-end' }}>
          <T v="bold" size={15} num>
            {r.held} of {r.of}
          </T>
          <T v="small" c="mute" num>
            {r.market != null ? num(r.market) : '—'}
          </T>
        </View>
      </Row>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: t.surf2, overflow: 'hidden' }} accessibilityLabel={shareLine(r)}>
        <View style={{ height: 6, width: `${Math.round(r.share * 100)}%`, backgroundColor: heavy ? t.acc : t.ink2 }} />
      </View>
      <T v="small" c="mute" lines={2}>
        {where}
      </T>
    </Card>
  )
}

function NotesTab() {
  const { settings, setSettings, selected, selectLeague, openPlayer, allLeagues } = useApp()
  const leagueName = useLeagueName()
  const all = allNotes(settings)
  if (!settings) return null
  if (!all.length)
    return (
      <View style={{ gap: 6 }}>
        <T v="bold" size={16}>
          No notes yet
        </T>
        <T c="mute">Write one on any player’s page, or on a league’s This week tab. A player’s note belongs to the league that’s open when you write it, so “stash” in one league doesn’t follow him to the next. Notes stay on this phone and nobody else sees them.</T>
      </View>
    )
  const open = (leagueId: string, id: string, name: string) => {
    if (leagueId !== selected) selectLeague(leagueId)
    openPlayer(id, name)
  }
  return (
    <View style={{ gap: 22 }}>
      <T v="small" c="mute">
        Every note you’ve written, newest league first. They stay on this phone; nobody else sees them.
      </T>
      {all.map(l => {
        const listed = allLeagues.some(x => x.league_id === l.leagueId)
        return (
          <View key={l.leagueId} style={{ gap: 10 }}>
            <Section title={leagueName(l.leagueId)} />
            {l.league && <NoteBox note={l.league} add="Add a league note" placeholder="A note on this league" onSave={text => void setSettings({ leagueNotes: setLeagueNote(settings, l.leagueId, text) })} />}
            {l.players.map(n => (
              <View key={n.id} style={{ gap: 6 }}>
                <Row gap={10}>
                  <Headshot id={n.id} name={n.name} size={28} />
                  <Stack2 title={n.name} sub={[n.pos, n.team].filter(Boolean).join(' · ')} size={15} />
                  {listed && <Btn kind="link" label="Open" onPress={() => open(l.leagueId, n.id, n.name)} />}
                </Row>
                <NoteBox note={n} add="Add a note" placeholder={`A note on ${n.name}`} onSave={text => void setSettings({ playerNotes: setPlayerNote(settings, l.leagueId, n, text) })} />
              </View>
            ))}
          </View>
        )
      })}
    </View>
  )
}
