// My team's live parts, shared by Lineup and Matchup: your game as two slabs whose widths are the
// win chance (the favourite's in the accent), the player block (his portrait flush on a panel of his
// NFL team's colour), and My team's Matchup tab: the league's other games in a strip, then your starters against
// theirs slot by slot, and bench against bench. Scores come from the league's matchups (public, so no sheet and no
// Sleeper session are needed), and each player's game line from the NFL week's scores.
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AppState, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { Image } from 'expo-image'
import { hasKickedOff, matchupPollMs, type LeagueWeek, type MatchPlayer, type MatchSide } from '@monte/core/leagueWeek'
import { teamLabel } from '@monte/core/names'
import { gameLine, gameShort, gamesByTeam, type NflScore } from '@monte/core/nflLive'

export { gameLine }

/** Open an NFL game's own page (its score, field and plays). */
export const openGame = (game: { id: string; title: string }) => router.navigate({ pathname: '/game', params: { id: game.id, title: game.title } })
import type { Result } from '@monte/core/types'
import { monte } from '@/lib/monte'
import { useApp } from '@/lib/store'
import { ErrorBox, headshotUrl, Loading, Section, T, useTopOnFocus } from '@/ui/kit'
import { font, nflColor, R, ring, useTheme } from '@/ui/theme'

/** Your game this week, re-read while it is live: both sides, and every NFL game by team. */
export function useMyMatchup() {
  const { context } = useApp()
  const leagueId = context?.league.league_id
  const rid = context?.myRosterId ?? null
  const [res, setRes] = useState<Result<LeagueWeek> | null>(null)
  const [games, setGames] = useState<Record<string, NflScore>>({})
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    if (!leagueId) return
    setBusy(true)
    void monte.leagueWeek(leagueId).then(r => {
      setRes(r)
      setBusy(false)
    })
    void monte.nflWeek().then(r => {
      if (r.ok) setGames(gamesByTeam(r.value.games))
    })
  }, [leagueId])
  useEffect(() => {
    setRes(null)
    load()
  }, [load])
  const lw = res?.ok ? res.value : null
  const pollMs = matchupPollMs(lw)
  // Only while the screen is showing and the app is in front.
  useFocusEffect(
    useCallback(() => {
      if (!pollMs) return
      const timer = setInterval(() => AppState.currentState === 'active' && load(), pollMs)
      return () => clearInterval(timer)
    }, [pollMs, load]),
  )
  const mine = lw?.matchups.find(m => m.sides.some(s => s.rosterId === rid))
  const me = mine?.sides.find(s => s.rosterId === rid) ?? null
  const opp = mine?.sides.find(s => s.rosterId !== rid) ?? null
  return { res, lw, me, opp, games, busy, load, rid }
}

export type BoardSide = { name: string; record?: string; score: string; sub: string; win: number | null }

/**
 * Your game: two slabs side by side, as wide as each side's chance to win (kept between 38% and
 * 62% so both scores fit). The favourite's is the accent; level, yours is.
 */
export function Scoreboard({ you, them, big = 58 }: { you: BoardSide; them: BoardSide | null; big?: number }) {
  const t = useTheme()
  const win = you.win
  const share = them && win != null ? Math.max(0.38, Math.min(0.62, win)) : them ? 0.5 : 1
  const youLead = win == null || win >= 0.5
  const slab = (s: BoardSide, lead: boolean, flex: number, right: boolean) => (
    <View style={{ flex, minWidth: 0, backgroundColor: lead ? t.acc : t.surf, paddingVertical: 12, paddingHorizontal: 12, gap: 1, alignItems: right ? 'flex-end' : 'flex-start' }}>
      <Text numberOfLines={1} style={{ fontFamily: font.cond, fontSize: 15, letterSpacing: 0.4, textTransform: 'uppercase', color: lead ? t.accInk : t.mute }}>
        {[s.name, s.record].filter(Boolean).join(' · ')}
      </Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.num, fontSize: big, lineHeight: Math.round(big * 0.95), color: lead ? t.accInk : t.ink }}>
        {s.score}
      </Text>
      <Text numberOfLines={1} style={{ fontFamily: font.sansBold, fontSize: 13, color: lead ? t.accInk : t.mute }}>
        {[s.win != null ? `${Math.round(s.win * 100)}% to win` : null, s.sub].filter(Boolean).join(' · ')}
      </Text>
    </View>
  )
  return (
    <View
      style={{ flexDirection: 'row', borderRadius: R.card, overflow: 'hidden' }}
      accessibilityLabel={`${you.name} ${you.score}${them ? `, ${them.name} ${them.score}` : ''}${win != null ? `, ${Math.round(win * 100)} percent to win` : ''}`}
    >
      {slab(you, youLead, share, false)}
      {them && slab(them, !youLead, 1 - share, true)}
    </View>
  )
}

/** A side of the board from the league's read: points once anyone has played, Monte's expected final until then. */
export function boardSides(me: MatchSide, opp: MatchSide, names: { me: string; opp: string }, records: { me?: string; opp?: string }): { you: BoardSide; them: BoardSide } {
  const started = hasKickedOff([me, opp])
  const side = (s: MatchSide, name: string, record: string | undefined, win: number): BoardSide => ({
    name,
    record,
    score: (started ? s.points : s.projected).toFixed(1),
    sub: started ? `proj ${s.projected.toFixed(1)}` : 'projected',
    win,
  })
  return { you: side(me, names.me, records.me, me.winPct), them: side(opp, names.opp, records.opp, opp.winPct) }
}

/** A portrait flush in a panel of the team's colour: the left end of a player block. */
export function Portrait({ id, team, w, h, badge, badgeOn }: { id: string | null | undefined; team: string | null | undefined; w: number; h: number; badge?: string; badgeOn?: boolean }) {
  const t = useTheme()
  const [failed, setFailed] = useState(false)
  return (
    <View style={{ width: w, height: h, backgroundColor: id ? nflColor(t, team) : t.surf2, overflow: 'hidden', alignItems: 'center', justifyContent: 'flex-end' }}>
      {!!id && !failed && <Image source={headshotUrl(id)} style={{ width: w + 22, height: h - 4 }} contentFit="cover" contentPosition="top" cachePolicy="disk" onError={() => setFailed(true)} />}
      {!!badge && (
        <View style={{ position: 'absolute', top: 0, left: 0, backgroundColor: badgeOn ? t.acc : t.bg, paddingHorizontal: 6, paddingVertical: 1, borderBottomRightRadius: R.card }}>
          <Text style={{ fontFamily: font.cond, fontSize: 12, letterSpacing: 0.3, textTransform: 'uppercase', color: badgeOn ? t.accInk : t.ink }}>{badge}</Text>
        </View>
      )}
    </View>
  )
}

/** The small accent tag on a player whose game is on. */
export const LiveTag = () => {
  const t = useTheme()
  return (
    <View style={{ backgroundColor: t.acc, borderRadius: 3, paddingHorizontal: 5 }}>
      <Text style={{ fontFamily: font.cond, fontSize: 11, letterSpacing: 0.3, textTransform: 'uppercase', color: t.accInk }}>Live</Text>
    </View>
  )
}

/**
 * A player as a block: portrait panel, name over his game line, then the number that matters (points
 * once his game has started, with the projection small under it; the projection alone before).
 */
export function PlayerBlock(props: {
  id: string | null
  team: string | null
  name: ReactNode
  badge: string
  line: string
  live?: boolean
  /** a tap on the game line (not the rest of the block): opens his game */
  onLine?: () => void
  /** the big number, and whether it is only a projection yet */
  big: string
  dimBig?: boolean
  small?: string
  cue?: string
  state?: 'idle' | 'on' | 'cand' | 'dim'
  height?: number
  onPress?: () => void
  accessibilityLabel?: string
}) {
  const t = useTheme()
  const h = props.height ?? 66
  const state = props.state ?? 'idle'
  return (
    <Pressable
      onPress={props.onPress}
      disabled={!props.onPress}
      accessibilityLabel={props.accessibilityLabel}
      style={({ pressed }) => [
        { flexDirection: 'row', alignItems: 'stretch', height: h, borderRadius: R.card, backgroundColor: t.surf, overflow: 'hidden', opacity: state === 'dim' ? 0.35 : pressed ? 0.8 : 1 },
        state === 'on' ? ring(t) : state === 'cand' ? ring(t, true) : null,
      ]}
    >
      <Portrait id={props.id} team={props.team} w={h + 6} h={h} badge={props.badge} badgeOn={state === 'on'} />
      <View style={{ flex: 1, minWidth: 0, justifyContent: 'center', gap: 3, paddingHorizontal: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 }}>{props.name}</View>
        <Pressable onPress={props.onLine} disabled={!props.onLine} hitSlop={{ top: 6, bottom: 10, left: 6, right: 6 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessibilityRole={props.onLine ? 'link' : undefined} accessibilityHint={props.onLine ? 'Opens the game' : undefined}>
          {props.live && <LiveTag />}
          <T size={12} color={props.live ? t.ink2 : t.mute} lines={1} style={{ flexShrink: 1 }}>
            {props.line}
          </T>
        </Pressable>
      </View>
      <View style={{ alignItems: 'flex-end', justifyContent: 'center', paddingRight: 12 }}>
        <T v="num" size={30} color={props.dimBig ? t.mute : t.ink}>
          {props.big}
        </T>
        {!!(props.cue || props.small) && (
          <T v={props.cue ? 'cap' : 'smallSemi'} size={props.cue ? 13 : 11} c={props.cue ? 'acc' : 'mute'}>
            {props.cue || props.small}
          </T>
        )}
      </View>
    </Pressable>
  )
}

/** "J. Love", "A. St. Brown": half a row has no room for a first name. */
const shortName = (n: string) => {
  const parts = n.trim().split(/\s+/)
  return parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : n
}

/** Half a matchup row: name over the game's state, and the points beside it (outermost: the portrait). */
function Half({ p, right, games }: { p: MatchPlayer | undefined; right?: boolean; games: Record<string, NflScore> }) {
  const t = useTheme()
  const { openPlayer } = useApp()
  const empty = !p || p.state === 'empty'
  const pre = !p || p.state === 'pre' || p.state === 'bye' || empty
  const game = p && !empty ? gameLine(p.team, games).game : null
  const face = <Portrait id={empty ? null : p!.id} team={p?.team} w={40} h={56} />
  const words = (
    <View style={{ flex: 1, minWidth: 0, justifyContent: 'center', gap: 2, paddingHorizontal: 6, alignItems: right ? 'flex-end' : 'flex-start' }}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontFamily: font.sansBold, fontSize: 14, lineHeight: 19, color: empty ? t.mute : t.ink }}>
        {empty ? 'Empty' : shortName(p!.name)}
      </Text>
      {/* His game in a few characters; a tap on it opens the game. */}
      <Pressable onPress={() => game && openGame(game)} disabled={!game} hitSlop={{ top: 4, bottom: 10, left: 6, right: 6 }} accessibilityRole="link" accessibilityHint="Opens the game">
        <T size={11} color={p?.state === 'live' ? t.acc : t.mute} lines={1} v="smallSemi">
          {p && !empty ? gameShort(p.team, p.state, games) : ''}
        </T>
      </Pressable>
    </View>
  )
  const pts = (
    <View style={{ width: 50, justifyContent: 'center', alignItems: right ? 'flex-start' : 'flex-end', paddingLeft: right ? 7 : 0, paddingRight: right ? 0 : 7 }}>
      <T v="num" size={22} color={pre ? t.mute : t.ink}>
        {empty ? '—' : pre ? p!.proj.toFixed(1) : p!.points.toFixed(1)}
      </T>
    </View>
  )
  return (
    <Pressable disabled={empty} onPress={() => p && openPlayer(p.id, p.name)} style={{ flex: 1, minWidth: 0, flexDirection: 'row' }} accessibilityLabel={p && !empty ? p.name : 'Empty slot'}>
      {right ? [<View key="p" style={{ flexDirection: 'row' }}>{pts}</View>, <View key="w" style={{ flex: 1, minWidth: 0, flexDirection: 'row' }}>{words}</View>, <View key="f">{face}</View>] : [<View key="f">{face}</View>, <View key="w" style={{ flex: 1, minWidth: 0, flexDirection: 'row' }}>{words}</View>, <View key="p" style={{ flexDirection: 'row' }}>{pts}</View>]}
    </Pressable>
  )
}

/** My team › Matchup: the league's games, yours as the board, then starter against starter. */
export default function MatchupView() {
  const t = useTheme()
  const { context, hide } = useApp()
  const { res, lw, me, opp, games, busy, load, rid } = useMyMatchup()
  const scroll = useTopOnFocus<ScrollView>()
  const label = useCallback((s: MatchSide) => (hide ? teamLabel(s.rosterId) : s.team), [hide])
  const record = (r: number) => {
    const x = context?.rosters.find(q => q.roster_id === r)
    return x ? `${x.wins}-${x.losses}` : undefined
  }
  const board = me && opp ? boardSides(me, opp, { me: 'You', opp: label(opp) }, { me: record(me.rosterId), opp: record(opp.rosterId) }) : null
  const others = useMemo(() => (lw?.matchups ?? []).filter(m => !m.sides.some(s => s.rosterId === rid)), [lw, rid])
  // The matchup read carries players, not slots: the row is tagged with who is in it.
  const slotLabel = (i: number) => me?.starters[i]?.pos || opp?.starters[i]?.pos || ''
  const rows = Math.max(me?.starters.length ?? 0, opp?.starters.length ?? 0)

  return (
    <ScrollView
      ref={scroll}
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ paddingTop: 4, paddingBottom: 28, gap: 12 }}
      refreshControl={<RefreshControl refreshing={busy && !!res} onRefresh={load} tintColor={t.mute} colors={[t.acc]} />}
    >
      {res && !res.ok && (
        <View style={{ paddingHorizontal: 16 }}>
          <ErrorBox message={res.error} onRetry={load} />
        </View>
      )}
      {!res && <Loading label="Reading this week’s matchups…" />}
      {lw && !me && (
        <T c="mute" style={{ paddingHorizontal: 16 }}>
          {lw.playoffs ? 'You have no game this week of the playoffs.' : 'You have no game this week.'}
        </T>
      )}
      {others.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 16 }}>
          {others.map(m => {
            const started = hasKickedOff(m.sides)
            return (
              <View key={m.id} style={{ width: 132, paddingVertical: 8, paddingHorizontal: 10, borderRadius: R.card, backgroundColor: t.surf, gap: 2 }}>
                {m.sides.map((s, i) => {
                  const ahead = (started ? s.points : s.projected) >= (started ? m.sides[1 - i].points : m.sides[1 - i].projected)
                  return (
                    <View key={s.rosterId} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <T v="smallSemi" size={12} c={ahead ? 'ink' : 'mute'} lines={1} style={{ flex: 1 }}>
                        {label(s)}
                      </T>
                      <T v="num" size={18} color={ahead ? t.ink : t.mute}>
                        {(started ? s.points : s.projected).toFixed(1)}
                      </T>
                    </View>
                  )
                })}
              </View>
            )
          })}
        </ScrollView>
      )}
      {board && (
        <View style={{ paddingHorizontal: 16 }}>
          <Scoreboard you={board.you} them={board.them} />
        </View>
      )}
      {me && opp && (
        <View style={{ paddingHorizontal: 16, gap: 6 }}>
          <Section title="Starters" style={{ paddingBottom: 2 }} />
          {Array.from({ length: rows }, (_, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'stretch', height: 56, borderRadius: R.card, backgroundColor: t.surf, overflow: 'hidden' }}>
              <Half p={me.starters[i]} games={games} />
              <View style={{ width: 34, alignSelf: 'center', alignItems: 'center', backgroundColor: t.bg, borderRadius: 3, paddingVertical: 3, marginHorizontal: 2 }}>
                <Text style={{ fontFamily: font.cond, fontSize: 12, textTransform: 'uppercase', color: t.mute }}>{slotLabel(i) || i + 1}</Text>
              </View>
              <Half p={opp.starters[i]} right games={games} />
            </View>
          ))}
          {Math.max(me.bench?.length ?? 0, opp.bench?.length ?? 0) > 0 && <Section title="Bench" style={{ paddingTop: 10, paddingBottom: 2 }} />}
          {Array.from({ length: Math.max(me.bench?.length ?? 0, opp.bench?.length ?? 0) }, (_, i) => (
            <View key={`b${i}`} style={{ flexDirection: 'row', alignItems: 'stretch', height: 56, borderRadius: R.card, backgroundColor: t.surf, overflow: 'hidden' }}>
              {me.bench?.[i] ? <Half p={me.bench[i]} games={games} /> : <View style={{ flex: 1 }} />}
              <View style={{ width: 2, backgroundColor: t.bg }} />
              {opp.bench?.[i] ? <Half p={opp.bench[i]} right games={games} /> : <View style={{ flex: 1 }} />}
            </View>
          ))}
          <T v="small" c="mute" style={{ paddingTop: 6 }}>
            Points are Sleeper’s, read every minute while a game is on. A grey number is a projection for a game not yet played.
          </T>
        </View>
      )}
    </ScrollView>
  )
}
