// League › Matchups › Playoffs: the bracket as Sleeper has it. A line on where you stand, the byes,
// then each round's games top to bottom (the title path first, placement games after), and the
// consolation bracket folded away under it. Before the playoffs start it is the bracket the
// standings would give today, and says so. Tap a team for its page.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { playoffLine, type BracketGame, type BracketSlot, type PlayoffRound, type Playoffs as PlayoffsData } from '@monte/core/playoffs'
import type { Result } from '@monte/core/types'
import { monte } from '@/lib/monte'
import { useRefreshable } from '@/lib/refresh'
import { useApp } from '@/lib/store'
import { ErrorBox, Fold, Hero, Loading, Row, Section, T, TeamAvatar } from '@/ui/kit'
import { R, ring, useTheme } from '@/ui/theme'

const cache = new Map<string, Result<PlayoffsData>>()

export function Playoffs({ teamName }: { teamName: (rid: number) => string }) {
  const { context, openTeam } = useApp()
  const leagueId = context?.league.league_id
  const me = context?.myRosterId ?? null
  const [tick, setTick] = useState(0)
  const [res, setRes] = useState<Result<PlayoffsData> | null>(() => (leagueId ? cache.get(leagueId) ?? null : null))
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!leagueId) return
    let live = true
    setBusy(true)
    // What was read last shows while the fresh bracket loads: scores move, the shape rarely does.
    setRes(cache.get(leagueId) ?? null)
    void monte.leaguePlayoffs(leagueId).then(r => {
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
  useRefreshable(async () => {
    if (!leagueId) return
    const r = await monte.leaguePlayoffs(leagueId)
    if (r.ok) cache.set(leagueId, r)
    setRes(r)
  })

  if (res && !res.ok) return <ErrorBox message={res.error} onRetry={load} />
  if (!res) return <Loading label="Reading the bracket…" />
  const p = res.value
  if (!p.rounds.length)
    return (
      <T c="mute" size={14}>
        This league has no playoff bracket on Sleeper.
      </T>
    )
  const rounds = (list: PlayoffRound[]) =>
    list.map(r => (
      <View key={r.round} style={{ gap: 8 }}>
        <Section
          title={r.title}
          right={
            <T v="small" c="mute">
              Week {r.weeks.join(' and ')}
            </T>
          }
        />
        {/* The games that lead to the title first, then the ones that only settle a place. */}
        {[...r.games.filter(g => !g.title || g.title === 'Championship'), ...r.games.filter(g => g.title && g.title !== 'Championship')].map(g => (
          <GameCard key={g.id} g={g} p={p} me={me} teamName={teamName} onTeam={openTeam} />
        ))}
      </View>
    ))
  return (
    <View style={{ gap: 18 }}>
      <Hero>
        <Row style={{ justifyContent: 'space-between' }}>
          <T v="small" c="mute">
            {p.state === 'ahead' ? 'If the season ended today' : p.state === 'on' ? 'Playoffs' : 'Final'}
          </T>
          <T v="smallSemi" c="acc" onPress={busy ? undefined : load}>
            {busy ? 'Refreshing…' : 'Refresh'}
          </T>
        </Row>
        <T v="head" size={22}>
          {playoffLine(p, me, teamName)}
        </T>
        {p.byes.length > 0 && (
          <T c="ink2">
            {p.state === 'ahead' ? 'First-round byes as it stands' : 'First-round byes'}: {p.byes.map(rid => `#${p.seeds[rid]} ${teamName(rid)}`).join(', ')}.
          </T>
        )}
      </Hero>
      {rounds(p.rounds)}
      {p.consolation.length > 0 && (
        <Fold title="Consolation bracket" count={p.consolation.reduce((n, r) => n + r.games.length, 0)}>
          <View style={{ gap: 18 }}>{rounds(p.consolation)}</View>
        </Fold>
      )}
      {p.state === 'ahead' && (
        <T v="small" c="mute">
          Sleeper fills the bracket from the standings as they are, so seeds and pairings can still change until week {p.startWeek - 1} is final.
        </T>
      )}
    </View>
  )
}

function GameCard({ g, p, me, teamName, onTeam }: { g: BracketGame; p: PlayoffsData; me: number | null; teamName: (rid: number) => string; onTeam: (rid: number) => void }) {
  const t = useTheme()
  const mine = me != null && g.sides.some(s => s.rosterId === me)
  return (
    <View style={[{ borderRadius: R.card, backgroundColor: t.surf, paddingVertical: 6 }, mine && ring(t, true)]}>
      <Row gap={8} style={{ paddingHorizontal: 14, paddingTop: 4 }}>
        <T v="label">Game {g.id}</T>
        {!!g.title && (
          <T v="label" c={g.title === 'Championship' ? 'acc' : 'mute'}>
            · {g.title}
          </T>
        )}
      </Row>
      {g.sides.map((s, i) => (
        <SlotRow key={i} s={s} g={g} seed={s.rosterId != null ? p.seeds[s.rosterId] : undefined} name={s.rosterId != null ? teamName(s.rosterId) : ''} onTeam={onTeam} />
      ))}
    </View>
  )
}

function SlotRow({ s, g, seed, name, onTeam }: { s: BracketSlot; g: BracketGame; seed: number | undefined; name: string; onTeam: (rid: number) => void }) {
  const rid = s.rosterId
  if (rid == null)
    return (
      <View style={{ minHeight: 46, paddingHorizontal: 14, justifyContent: 'center' }}>
        <T c="mute" size={14}>
          {s.from ? `${s.from.winner ? 'Winner' : 'Loser'} of game ${s.from.game}` : 'To be decided'}
        </T>
      </View>
    )
  const won = g.winner === rid
  const lost = g.winner != null && !won
  return (
    <Pressable onPress={() => onTeam(rid)} accessibilityLabel={name} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingHorizontal: 14, opacity: pressed ? 0.8 : lost ? 0.55 : 1 })}>
      <T v="bold" c="mute" size={13} num style={{ width: 22 }}>
        {seed ? `#${seed}` : ''}
      </T>
      <TeamAvatar rid={rid} name={name} size={30} />
      <T v="bold" lines={1} style={{ flex: 1, minWidth: 0 }}>
        {name}
      </T>
      {won && (
        <T v="smallSemi" c="pos">
          Won
        </T>
      )}
      {s.points != null && (
        <T v="bold" num c={lost ? 'mute' : 'ink'}>
          {s.points.toFixed(2)}
        </T>
      )}
    </Pressable>
  )
}
