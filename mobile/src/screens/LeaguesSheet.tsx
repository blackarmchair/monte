// Leagues sheet (from the header): switch league; a check marks the current one. Edit shows or hides leagues.
// Below them, guest mode's way in: a friend's username or a league link, for a one-off look at their team.
import { useState } from 'react'
import { View } from 'react-native'
import type { RosterInfo } from '@monte/core/types'
import { parseGuestInput, type Guest } from '@monte/core/guest'
import { managerOf, teamLabel } from '@monte/core/names'
import { monte } from '@/lib/monte'
import { useApp } from '@/lib/store'
import { formatLabel, leagueAbbr } from '@/ui/league'
import { Btn, Check, ErrorBox, Field, GradCard, LeagueAvatar, Row, Stack2, T, TeamAvatar } from '@/ui/kit'
import { useOverlay } from '@/ui/overlay'

export default function LeaguesSheet() {
  const { leagues, allLeagues, toggleLeagueHidden, selected, selectLeague, leagueError, loadLeagues, guest, exitGuest, hide } = useApp()
  const { closeSheet } = useOverlay()
  const [editing, setEditing] = useState(false)
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 4 }}>
        <T v="bold" size={20}>
          {guest ? `${hide ? 'A friend' : guest.name}’s leagues` : 'Leagues'}
        </T>
        {allLeagues.length > 1 && <Btn kind="link" label={editing ? 'Done' : 'Edit'} onPress={() => setEditing(e => !e)} />}
      </View>
      {leagueError && <ErrorBox message={leagueError} onRetry={loadLeagues} />}
      {editing && (
        <T v="small" c="mute">
          Untick a league to hide it. Hidden leagues stay out of Monte and send no alerts.
        </T>
      )}
      {editing &&
        allLeagues.map(l => (
          <GradCard key={l.league_id} color={null} minHeight={62} dim={l.hidden} accessibilityLabel={l.hidden ? `Show ${l.name}` : `Hide ${l.name}`} onPress={() => toggleLeagueHidden(l.league_id)}>
            <LeagueAvatar label={leagueAbbr(l.name)} src={l.avatar} />
            <Stack2 title={l.name} sub={l.hidden ? 'Hidden' : formatLabel(l)} />
            <Check on={!l.hidden} />
          </GradCard>
        ))}
      {!editing && leagues.map(l => (
        <GradCard
          key={l.league_id}
          color={null}
          minHeight={62}
          onPress={() => {
            selectLeague(l.league_id)
            closeSheet()
          }}
        >
          <LeagueAvatar label={leagueAbbr(l.name)} src={l.avatar} />
          <Stack2 title={l.name} sub={formatLabel(l)} />
          <Check on={l.league_id === selected} />
        </GradCard>
      ))}
      {!editing && guest && (
        <Btn
          label="Back to my leagues"
          onPress={() => {
            exitGuest()
            closeSheet()
          }}
        />
      )}
      {!editing && <GuestPicker onDone={closeSheet} />}
    </View>
  )
}

/** Guest mode's way in: a friend's Sleeper username, or a league (id or link) and then their team. */
function GuestPicker({ onDone }: { onDone: () => void }) {
  const { settings, openGuest, hide } = useApp()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [teams, setTeams] = useState<{ leagueId: string; name: string; rosters: RosterInfo[] } | null>(null)
  const recent = settings?.recentGuests ?? []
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
      const r = await monte.findUser(input.name)
      const ls = r.ok ? await monte.listLeagues(r.value.user_id) : null
      setBusy(false)
      if (!r.ok) return setError(r.error)
      if (ls && !ls.ok) return setError(ls.error)
      if (ls && !ls.value.length) return setError(`${r.value.display_name} has no Sleeper leagues this season. A league link works for an older one.`)
      return open({ userId: r.value.user_id, name: r.value.display_name })
    }
    const r = await monte.leagueContext(input.id, '')
    setBusy(false)
    if (!r.ok) return setError(`No Sleeper league with that id: ${r.error}`)
    setTeams({ leagueId: input.id, name: r.value.league.name, rosters: r.value.rosters.filter(x => x.owner_id) })
  }
  return (
    <View style={{ gap: 8, paddingTop: 16 }}>
      <T v="bold" size={17}>
        Look at a friend’s team
      </T>
      <T v="small" c="mute">
        Their Sleeper username, or a league link. Monte reads their leagues as theirs for a one-off look; nothing is added to yours or sent to Sleeper.
      </T>
      <Row gap={8}>
        <View style={{ flex: 1 }}>
          <Field value={text} onChangeText={setText} onSubmitEditing={() => void look()} placeholder="Username or league link" autoCapitalize="none" autoCorrect={false} returnKeyType="go" />
        </View>
        <Btn label={busy ? 'Looking…' : 'Look'} disabled={busy || !text.trim()} onPress={() => void look()} />
      </Row>
      {error && <ErrorBox message={error} />}
      {teams && (
        <>
          <T v="small" c="mute">
            Whose team in {hide ? 'that league' : teams.name}?
          </T>
          {teams.rosters.map(r => (
            <GradCard key={r.roster_id} color={null} minHeight={56} onPress={() => open({ userId: r.owner_id!, name: r.display_name, leagueId: teams.leagueId })}>
              <TeamAvatar rid={r.roster_id} name={r.team_name} src={r.avatar} size={36} />
              <Stack2 title={hide ? teamLabel(r.roster_id) : r.team_name} sub={[managerOf(r, hide), `${r.wins}-${r.losses}`].filter(Boolean).join(' · ')} />
            </GradCard>
          ))}
        </>
      )}
      {!teams && recent.length > 0 && (
        <Row gap={6} wrap>
          {recent.map(g => (
            <Btn key={g.userId} size="sm" label={hide ? 'A friend' : g.name} onPress={() => open(g)} />
          ))}
        </Row>
      )}
    </View>
  )
}
