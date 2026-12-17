// My team's live parts, shared by Lineup and Matchup: your game as two slabs whose widths are the
// win chance (the favourite's in the accent), the player block (his portrait flush on a panel of his
// NFL team's colour), and My team's Matchup tab: the league's other games in a strip, then your starters against
// theirs slot by slot, and bench against bench. Scores come from the league's matchups (public, so no sheet and no
// Sleeper session are needed), and each player's game line from the NFL week's scores. Edit lineup
// sets yours for any week still to play: this week off the sheet (see Lineup), the rest off Sleeper.
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AppState, Pressable, ScrollView, Text, View } from 'react-native'
import { Image } from 'expo-image'
import { canPlace, hasKickedOff, isFinal, matchupPollMs, place, winLabel, type LeagueWeek, type MatchPlayer, type MatchSide } from '@monte/core/leagueWeek'
import { teamLabel } from '@monte/core/names'
import { gameLine, gameShort, gamesByTeam, type NflScore } from '@monte/core/nflLive'

export { gameLine }

/** Open an NFL game's own page (its score, field and plays). */
export const openGame = (game: { id: string; title: string }) => router.navigate({ pathname: '/game', params: { id: game.id, title: game.title } })
import type { Result } from '@monte/core/types'
import { monte } from '@/lib/monte'
import { usePull, useRefreshable } from '@/lib/refresh'
import { useApp } from '@/lib/store'
import { Btn, ErrorBox, headshotUrl, Loading, Notice, Section, T, useTopOnFocus } from '@/ui/kit'
import Lineup from './Lineup'
import { Icon } from '@/ui/icons'
import { useOverlay } from '@/ui/overlay'
import { font, nflColor, R, ring, useTheme } from '@/ui/theme'

/** Your game in a week (this week unless `week` says another), re-read while it is live: both sides, and every NFL game by team. */
export function useMyMatchup(week?: number) {
  const { context } = useApp()
  const leagueId = context?.league.league_id
  const rid = context?.myRosterId ?? null
  const [res, setRes] = useState<Result<LeagueWeek> | null>(null)
  const [games, setGames] = useState<Record<string, NflScore>>({})
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    if (!leagueId) return
    setBusy(true)
    await Promise.all([
      monte.leagueWeek(leagueId, week).then(r => {
        setRes(r)
        setBusy(false)
      }),
      monte.nflWeek(week).then(r => {
        if (r.ok) setGames(gamesByTeam(r.value.games))
      }),
    ])
  }, [leagueId, week])
  useEffect(() => {
    setRes(null)
    void load()
  }, [load])
  useRefreshable(load)
  const lw = res?.ok ? res.value : null
  const pollMs = matchupPollMs(lw)
  // Only while the screen is showing and the app is in front.
  useFocusEffect(
    useCallback(() => {
      if (!pollMs) return
      const timer = setInterval(() => AppState.currentState === 'active' && void load(), pollMs)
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
  // With no win chance to go by (a week already played), whoever has more points leads.
  const youLead = win != null ? win >= 0.5 : !them || Number(you.score) >= Number(them.score)
  const slab = (s: BoardSide, lead: boolean, flex: number, right: boolean) => (
    <View style={{ flex, minWidth: 0, backgroundColor: lead ? t.acc : t.surf, paddingVertical: 12, paddingHorizontal: 12, gap: 1, alignItems: right ? 'flex-end' : 'flex-start' }}>
      <Text numberOfLines={1} style={{ fontFamily: font.cond, fontSize: 15, letterSpacing: 0.4, textTransform: 'uppercase', color: lead ? t.accInk : t.mute }}>
        {[s.name, s.record].filter(Boolean).join(' · ')}
      </Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.num, fontSize: big, lineHeight: Math.round(big * 0.95), color: lead ? t.accInk : t.ink }}>
        {s.score}
      </Text>
      <Text numberOfLines={1} style={{ fontFamily: font.sansBold, fontSize: 13, color: lead ? t.accInk : t.mute }}>
        {[s.win != null ? `${winLabel(s.win)} to win` : null, s.sub].filter(Boolean).join(' · ')}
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
  // Every starter on both sides is done: a result, with no odds or projection left to show.
  const over = isFinal([me, opp])
  const side = (s: MatchSide, name: string, record: string | undefined, win: number): BoardSide => ({
    name,
    record,
    score: (started ? s.points : s.projected).toFixed(1),
    sub: over ? 'Final' : started ? `on pace ${s.projected.toFixed(1)}` : 'proj',
    win: over ? null : win,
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

/** The number on half a matchup row: points once his game has started, his projection (grey) before
 *  it, and a quiet dash when there is nothing to show (a bye, an empty slot, or a finished game he
 *  had no part in): never a 0.0 that reads as a score. */
function halfNumber(p: MatchPlayer | undefined): { text: string; dim: boolean } {
  if (!p || p.state === 'empty' || p.state === 'bye') return { text: '–', dim: true }
  if (p.state === 'pre') return { text: p.proj.toFixed(1), dim: true }
  if (p.points === 0 && p.proj === 0) return { text: '–', dim: true }
  return { text: p.points.toFixed(1), dim: false }
}

/** Half a matchup row: name over the game's state, and the points beside it (outermost: the portrait).
 *  A bench row (`bench`) also says his position and whether he is on IR or the taxi squad. */
function Half({ p, right, games, bench }: { p: MatchPlayer | undefined; right?: boolean; games: Record<string, NflScore>; bench?: boolean }) {
  const t = useTheme()
  const { openPlayer } = useApp()
  const empty = !p || p.state === 'empty'
  const n = halfNumber(p)
  const game = p && !empty ? gameLine(p.team, games).game : null
  const face = <Portrait id={empty ? null : p!.id} team={p?.team} w={36} h={56} />
  const words = (
    <View style={{ flex: 1, minWidth: 0, justifyContent: 'center', gap: 2, paddingHorizontal: 6, alignItems: right ? 'flex-end' : 'flex-start' }}>
      {/* two lines for a long surname rather than cutting it short */}
      <Text numberOfLines={2} style={{ fontFamily: font.sansBold, fontSize: 14, lineHeight: 16, color: empty ? t.mute : t.ink, textAlign: right ? 'right' : 'left' }}>
        {empty ? 'Empty' : shortName(p!.name)}
      </Text>
      {/* His game in a few characters; a tap on it opens the game. */}
      <Pressable onPress={() => game && openGame(game)} disabled={!game} hitSlop={{ top: 4, bottom: 10, left: 6, right: 6 }} accessibilityRole="link" accessibilityHint="Opens the game">
        <T size={11} color={p?.state === 'live' ? t.acc : t.mute} lines={1} v="smallSemi">
          {p && !empty ? [bench ? p.pos : '', gameShort(p.team, p.state, games)].filter(Boolean).join(' · ') : ''}
        </T>
      </Pressable>
    </View>
  )
  const pts = (
    <View style={{ width: 46, justifyContent: 'center', alignItems: right ? 'flex-start' : 'flex-end', paddingLeft: right ? 6 : 0, paddingRight: right ? 0 : 6 }}>
      <T v="num" size={22} color={n.dim ? t.mute : t.ink}>
        {n.text}
      </T>
    </View>
  )
  return (
    <Pressable disabled={empty} onPress={() => p && openPlayer(p.id, p.name)} style={{ flex: 1, minWidth: 0, flexDirection: 'row' }} accessibilityLabel={p && !empty ? p.name : 'Empty slot'}>
      {right ? [<View key="p" style={{ flexDirection: 'row' }}>{pts}</View>, <View key="w" style={{ flex: 1, minWidth: 0, flexDirection: 'row' }}>{words}</View>, <View key="f">{face}</View>] : [<View key="f">{face}</View>, <View key="w" style={{ flex: 1, minWidth: 0, flexDirection: 'row' }}>{words}</View>, <View key="p" style={{ flexDirection: 'row' }}>{pts}</View>]}
    </Pressable>
  )
}

/** Where a player who isn't starting sits (`off` on the matchup read): the bench has none. */
const BENCH_SECTIONS: Array<{ title: string; off: MatchPlayer['off'] }> = [
  { title: 'Bench', off: undefined },
  { title: 'IR', off: 'IR' },
  { title: 'Taxi', off: 'Taxi' },
]

/** My team › Matchup: the league's games, yours as the board, then starter against starter. */
const SLOT_SHORT: Record<string, string> = { SUPER_FLEX: 'SF', FLEX: 'FLX', REC_FLEX: 'FLX', WRRB_FLEX: 'FLX', IDP_FLEX: 'IDP' }

/** "‹ Week 13 ›": step Matchup through the season. `week` null is the current one. */
function WeekNav({ week, current, last = 18, onChange }: { week: number | null; current: number; last?: number; onChange: (w: number | null) => void }) {
  const t = useTheme()
  const shown = week ?? current
  const go = (d: number) => {
    const next = Math.max(1, Math.min(last, shown + d))
    onChange(next === current ? null : next)
  }
  const arrow = (d: number, label: string) => {
    const off = shown + d < 1 || shown + d > last
    return (
      <Pressable onPress={() => go(d)} disabled={off} accessibilityLabel={label} style={{ width: 44, height: 44, borderRadius: R.card, backgroundColor: t.surf, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.4 : 1 }}>
        <View style={d < 0 ? undefined : { transform: [{ rotate: '180deg' }] }}>
          <Icon name="back" size={18} color={t.ink} stroke={2.2} />
        </View>
      </Pressable>
    )
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
      {arrow(-1, 'Earlier week')}
      <T v="title" size={22} style={{ minWidth: 96, textAlign: 'center' }}>
        Week {shown}
      </T>
      {arrow(1, 'Later week')}
      <View style={{ flex: 1 }} />
      {week != null && (
        <T v="smallSemi" c="acc" onPress={() => onChange(null)}>
          This week
        </T>
      )}
    </View>
  )
}

/**
 * A week being set straight off Sleeper (one to come, or this one when there is no sheet): your
 * starters in their slots and your bench, as blocks. Tap a player, then where he goes; Set in Sleeper
 * sends that week's lineup. On Sleeper's projections: the sheet's boards only cover the current week.
 */
function FutureLineup({ lw, me, games, week, onDone }: { lw: LeagueWeek; me: MatchSide; games: Record<string, NflScore>; week: number; onDone: (sent: boolean) => void }) {
  const { context } = useApp()
  const { showToast } = useOverlay()
  const slots = lw.slots ?? []
  const players = useMemo(() => new Map([...me.starters, ...(me.bench ?? [])].map(p => [p.id, p] as const)), [me])
  const read = useMemo(() => me.starters.map(p => p.id), [me])
  const [lineup, setLineup] = useState<string[]>(read)
  const [sel, setSel] = useState<string | null>(null)
  const [push, setPush] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const changed = lineup.some((id, i) => id !== read[i])
  const rule = { slots, lineup, players }
  const selP = sel ? players.get(sel) : undefined
  const from = sel ? lineup.indexOf(sel) : -1
  const bench = [...players.values()].filter(p => !lineup.includes(p.id)).sort((a, b) => b.proj - a.proj)
  const tapSlot = (i: number) => {
    if (selP && canPlace(rule, selP, i)) {
      setLineup(place(lineup, selP, i))
      return setSel(null)
    }
    setSel(lineup[i] !== '0' && lineup[i] !== sel ? lineup[i] : null)
  }
  const tapBench = (p: MatchPlayer) => {
    if (from >= 0 && canPlace(rule, p, from)) {
      setLineup(place(lineup, p, from))
      return setSel(null)
    }
    setSel(p.id === sel ? null : p.id)
  }
  const send = async () => {
    const leagueId = context?.league.league_id
    if (!leagueId || push.busy) return
    setPush({ busy: true, error: null })
    const r = await monte.setLineup({ leagueId, rosterId: me.rosterId, week, expected: read, starters: lineup })
    if (!r.ok) return setPush({ busy: false, error: r.needsConnect ? 'Connect Sleeper in Settings to set a lineup from Monte.' : r.error })
    showToast(r.value.mismatch ?? `Week ${week} lineup set in Sleeper`)
    onDone(true)
  }
  const block = (p: MatchPlayer | undefined, badge: string, onPress: () => void, state: 'idle' | 'on' | 'cand' | 'dim', benchRow?: boolean) => {
    const empty = !p || p.state === 'empty'
    const game = gameLine(p?.team, games)
    return (
      <PlayerBlock
        id={empty ? null : p!.id}
        team={p?.team ?? null}
        badge={badge}
        height={benchRow ? 60 : 66}
        state={state}
        onPress={onPress}
        accessibilityLabel={empty ? `Empty ${badge}` : p!.name}
        name={
          <T v="bold" size={16} c={empty ? 'mute' : benchRow ? 'ink2' : 'ink'} lines={1} style={{ flexShrink: 1 }}>
            {empty ? 'Empty' : p!.name}
          </T>
        }
        line={empty ? 'Tap a bench player to fill it' : p!.state === 'bye' ? 'Bye week' : [game.text, p!.off].filter(Boolean).join(' · ')}
        big={empty ? '—' : p!.proj.toFixed(1)}
        dimBig
        small={empty ? '' : 'proj'}
        cue={state === 'cand' ? (benchRow ? 'Swap in' : 'Put here') : ''}
      />
    )
  }
  return (
    <View style={{ paddingHorizontal: 16, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
        <T v="title" size={22} style={{ flex: 1 }}>
          Week {week} lineup
        </T>
        <Btn size="sm" label={changed ? 'Discard' : 'Done'} onPress={() => onDone(false)} />
        {changed && <Btn size="sm" kind="primary" label={push.busy ? 'Setting…' : 'Set in Sleeper'} disabled={push.busy} onPress={send} />}
      </View>
      <T v="small" c={sel ? 'acc' : 'mute'}>
        {sel ? `Moving ${selP?.name ?? 'him'}. Tap a highlighted ${from >= 0 ? 'player' : 'slot'}.` : 'Tap a player, then where he should go. Projections are Sleeper’s.'}
      </T>
      {push.error && <ErrorBox message={push.error} onRetry={send} />}
      {lineup.map((id, i) => {
        const p = players.get(id)
        const on = !!sel && id === sel
        const cand = !on && !!selP && canPlace(rule, selP, i)
        return <View key={`s${i}`}>{block(p, SLOT_SHORT[slots[i]] ?? slots[i] ?? p?.pos ?? '', () => tapSlot(i), on ? 'on' : cand ? 'cand' : sel ? 'dim' : 'idle')}</View>
      })}
      {BENCH_SECTIONS.map(({ title, off }) => {
        const group = bench.filter(p => p.off === off)
        if (!group.length) return null
        return [
          <Section key={title} title={title} style={{ paddingTop: 10, paddingBottom: 2 }} />,
          ...group.map(p => {
            const on = p.id === sel
            const cand = !on && from >= 0 && canPlace(rule, p, from)
            return <View key={p.id}>{block(p, p.off === 'Taxi' ? 'TX' : p.off ?? p.pos, () => tapBench(p), on ? 'on' : cand ? 'cand' : sel ? 'dim' : 'idle', true)}</View>
          }),
        ]
      })}
    </View>
  )
}

export default function MatchupView() {
  const t = useTheme()
  const { context, hide, guest, sheet, myTeamTab, setMyTeamTab } = useApp()
  // null is this week; any other week is read off Sleeper as it was played or as it is set now.
  const [week, setWeek] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  // My team's 'lineup' tab is this screen with this week's lineup open for editing.
  const asked = myTeamTab === 'lineup'
  const stopEditing = () => {
    setEditing(false)
    if (asked) setMyTeamTab('matchup')
  }
  useEffect(() => {
    setWeek(null)
    setEditing(false)
  }, [context?.league.league_id])
  useEffect(() => {
    if (!asked) return
    setWeek(null)
    // Without a sheet this week is set like any other, off Sleeper's read.
    if (!sheet) {
      setEditing(true)
      setMyTeamTab('matchup')
    }
  }, [asked, sheet]) // eslint-disable-line react-hooks/exhaustive-deps
  const { res, lw, me, opp, games, busy, load, rid } = useMyMatchup(week ?? undefined)
  const future = !!lw && lw.week > (lw.currentWeek ?? lw.week)
  const past = !!lw && lw.week < (lw.currentWeek ?? lw.week)
  // This week off the sheet's boards: Monte's read of who to start, in the same place.
  const sheetEdit = asked && week == null && !!sheet
  const canSheetEdit = week == null && !!sheet && !!me
  const canEdit = !!lw && !past && !guest && !!me && (lw.slots?.length ?? 0) === me.starters.length
  const scroll = useTopOnFocus<ScrollView>()
  const pull = usePull()
  const label = useCallback((s: MatchSide) => (hide ? teamLabel(s.rosterId) : s.team), [hide])
  const record = (r: number) => {
    const x = context?.rosters.find(q => q.roster_id === r)
    return x ? `${x.wins}-${x.losses}` : undefined
  }
  const over = !!me && !!opp && isFinal([me, opp])
  const board = me && opp ? boardSides(me, opp, { me: guest ? (hide ? 'A friend' : guest.name) : 'You', opp: label(opp) }, week == null ? { me: record(me.rosterId), opp: record(opp.rosterId) } : {}) : null
  // A week already played has no chance left to show: the scores say it.
  if (board && lw && lw.week < (lw.currentWeek ?? lw.week)) board.you.win = board.them.win = null
  if (board && lw && lw.week < (lw.currentWeek ?? lw.week)) board.you.sub = board.them.sub = ''
  const others = useMemo(() => (lw?.matchups ?? []).filter(m => !m.sides.some(s => s.rosterId === rid)), [lw, rid])
  // The matchup read carries players, not slots: the row is tagged with who is in it.
  // The league's slot when the read has it (FLX, SF), else the position of whoever is in the row.
  const slotLabel = (i: number) => {
    const slot = lw?.slots?.[i]
    return slot ? SLOT_SHORT[slot] ?? slot : me?.starters[i]?.pos || opp?.starters[i]?.pos || ''
  }
  const rows = Math.max(me?.starters.length ?? 0, opp?.starters.length ?? 0)

  return (
    <ScrollView
      ref={scroll}
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ paddingTop: 4, paddingBottom: 28, gap: 12 }}
      refreshControl={pull.control}
    >
      {context && (
        <WeekNav
          week={week}
          current={context.week}
          onChange={w => {
            setWeek(w)
            stopEditing()
          }}
        />
      )}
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
      {sheetEdit && (
        <View style={{ paddingHorizontal: 16, gap: 12 }}>
          <Lineup
            embedded
            onDone={() => {
              stopEditing()
              load()
            }}
          />
        </View>
      )}
      {!sheetEdit && editing && canEdit && lw && me && (
        <FutureLineup
          key={`${lw.week}|${lw.builtAt}`}
          lw={lw}
          me={me}
          games={games}
          week={lw.week}
          onDone={sent => {
            setEditing(false)
            if (sent) load()
          }}
        />
      )}
      {me && opp && !sheetEdit && !(editing && canEdit) && (
        <View style={{ paddingHorizontal: 16, gap: 6 }}>
          {week != null && (
            <Notice
              tone="mute"
              message={future ? `Week ${lw?.week} as the lineups are set now, on Sleeper’s projections.` : `Week ${lw?.week}, as it was played.`}
            />
          )}
          <Section title="Starters" style={{ paddingBottom: 2 }} right={(canSheetEdit || canEdit) && !over && !guest ? <Btn size="sm" label="Edit lineup" bg={t.surf} onPress={() => (canSheetEdit ? setMyTeamTab('lineup') : setEditing(true))} /> : undefined} />
          {Array.from({ length: rows }, (_, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'stretch', height: 56, borderRadius: R.card, backgroundColor: t.surf, overflow: 'hidden' }}>
              <Half p={me.starters[i]} games={games} />
              <View style={{ width: 30, alignSelf: 'center', alignItems: 'center', backgroundColor: t.bg, borderRadius: 3, paddingVertical: 3, marginHorizontal: 2 }}>
                <Text style={{ fontFamily: font.cond, fontSize: 12, textTransform: 'uppercase', color: t.mute }}>{slotLabel(i) || i + 1}</Text>
              </View>
              <Half p={opp.starters[i]} right games={games} />
            </View>
          ))}
          {/* Everyone not starting, in the three places Sleeper keeps them: the bench, IR and the taxi squad. */}
          {BENCH_SECTIONS.map(({ title, off }) => {
            const mine = (me.bench ?? []).filter(p => p.off === off)
            const theirs = (opp.bench ?? []).filter(p => p.off === off)
            const n = Math.max(mine.length, theirs.length)
            if (!n) return null
            return [
              <Section key={title} title={title} style={{ paddingTop: 10, paddingBottom: 2 }} />,
              ...Array.from({ length: n }, (_, i) => (
                <View key={`${title}${i}`} style={{ flexDirection: 'row', alignItems: 'stretch', height: 56, borderRadius: R.card, backgroundColor: t.surf, overflow: 'hidden' }}>
                  {mine[i] ? <Half p={mine[i]} games={games} bench /> : <View style={{ flex: 1 }} />}
                  <View style={{ width: 2, backgroundColor: t.bg }} />
                  {theirs[i] ? <Half p={theirs[i]} right games={games} bench /> : <View style={{ flex: 1 }} />}
                </View>
              )),
            ]
          })}
          <T v="small" c="mute" style={{ paddingTop: 6 }}>
            Points are Sleeper’s, read every minute while a game is on. A grey number is a projection for a game not yet played; a dash is a bye, or a player who didn’t take part.
          </T>
        </View>
      )}
    </ScrollView>
  )
}
