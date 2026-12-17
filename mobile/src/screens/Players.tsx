// Players: search and the usage board in one tab. Value = the sheet's superflex board for this league,
// each player with a value-rank heat chip and his market read; Usage = PWOPR, heat on the usage
// gap, a sample-strength mark and a label framed by who holds him. Swipe a card left for its action, long-press to drop him straight into the trade, tap for
// his page. Under the board come the players the sheet leaves off: everyone rostered in this league
// who isn't on it, and, while searching, anyone else in Sleeper whose name matches.
import { sheetName } from '@monte/core/names'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Animated, FlatList, PanResponder, Pressable, ScrollView, Text, View } from 'react-native'
import { tepBoardFor, type PlayerHit, type RanksData, type Result } from '@monte/core/types'
import { offSheetRows, SEARCH_MIN } from '@monte/core/offSheet'
import { teamLabel } from '@monte/core/names'
import { value as rankValue } from '@monte/core/tradeMath'
import { injuryShort, moveOf, sampleDots, usageRead } from '@monte/core/usageRead'
import { monte } from '@/lib/monte'
import { usePull, useRefreshable } from '@/lib/refresh'
import { useApp, type PlayersUi } from '@/lib/store'
import { marketTag, mineOf, useAddToTrade, useTrade } from '@/lib/trade'
import { Icon } from '@/ui/icons'
import { About, ErrorBox, Field, Headshot, HeatChip, kfmt, Loading, NeedsSheet, Pills, Seg, Stack2, T, Tag, useTopOnFocus } from '@/ui/kit'
import { useOverlay } from '@/ui/overlay'
import { font, nflColor, R, ring, useTheme } from '@/ui/theme'

const ACTION_W = 112

type Line = {
  key: string
  id: string
  name: string
  pos: string
  team: string
  owner: number | null
  meta: string
  /** the board: "#12 · WR4", null when he isn't on it */
  rank: string | null
  v: string
  /** heat position, 0 … 1 */
  h: number
  tag: string
  tagColor: string
  /** Usage: sample strength under the tag, "●●○ 4g" */
  note?: string
  /** trade asset id, when he can be traded */
  assetId: string | null
  /** Sleeper injury status, '' when healthy */
  injury: string
  /** not on the sheet's board: listed under it, with no sheet value to colour */
  off?: boolean
}

export default function Players() {
  const t = useTheme()
  const { context, settings, sheet, hide, dataVersion, playersUi: ui, setPlayersUi, pw, runPW, openPlayer } = useApp()
  const { byId, me } = useTrade()
  const { showToast } = useOverlay()
  const add = useAddToTrade()
  const list = useTopOnFocus<FlatList<Line>>()
  const [res, setRes] = useState<Result<RanksData> | null>(null)
  const [swiped, setSwiped] = useState<string | null>(null)
  const leagueId = context?.league.league_id
  const set = (patch: Partial<PlayersUi>) => {
    setSwiped(null)
    setPlayersUi(u => ({ ...u, ...patch }))
  }

  useEffect(() => {
    if (!leagueId || !settings?.userId || !sheet) return
    let live = true
    setRes(null)
    void monte.ranks(leagueId, settings.userId).then(r => live && setRes(r))
    return () => {
      live = false
    }
  }, [leagueId, settings?.userId, dataVersion, !!sheet]) // eslint-disable-line react-hooks/exhaustive-deps
  // Pulled down: the board again (it stays up until the new one lands), and the usage run when that's showing.
  useRefreshable(async () => {
    if (!leagueId || !settings?.userId || !sheet) return
    if (ui.mode === 'usage' && !pw.busy) runPW()
    setRes(await monte.ranks(leagueId, settings.userId))
  })
  const pull = usePull()
  useEffect(() => {
    if (ui.mode === 'usage' && context && !pw.result && !pw.busy && !pw.error) runPW()
  }, [ui.mode, leagueId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sleeper's own matches for the search, for players the sheet doesn't list (see offSheet.ts).
  const [hits, setHits] = useState<PlayerHit[]>([])
  const query = ui.q.trim()
  useEffect(() => {
    if (query.length < SEARCH_MIN) return setHits([])
    let live = true
    const timer = setTimeout(() => void monte.searchPlayers(query).then(r => live && setHits(r.ok ? r.value : [])), 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query])

  const ranks = res?.ok ? res.value : null
  const ownerOf = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of context?.rosters ?? []) for (const p of r.players) m.set(p, r.roster_id)
    return m
  }, [context])
  const teamNames = useMemo(() => new Map(ranks?.teams.map(x => [x.roster_id, x.name])), [ranks])
  const ownerName = (rid: number | null | undefined) => (rid == null ? 'FA' : rid === me ? 'You' : hide ? teamLabel(rid) : teamNames.get(rid) ?? teamLabel(rid))

  const lines = useMemo((): Line[] => {
    const q = ui.q.trim().toLowerCase()
    // The board that matches the league (TE-premium leagues get the TE-prem block), unless Settings
    // picks one. Usage rows take their board rank from it too.
    const board = ranks ? ranks.boards[Math.max(0, ranks.boards.findIndex(b => b.tep === tepBoardFor(settings?.rankBoard, ranks.tePremium)))] : null
    const rankOf = new Map((board?.rows ?? []).filter(r => r.id).map(r => [r.id!, `#${r.rank} · ${r.pos}${r.posRank}`]))
    if (ui.mode === 'value') {
      if (!ranks) return []
      const bySheet = settings?.valueDisplay === 'sheet'
      const teAdj = 1 + 0.25 * (ranks.tePremium - 0.75)
      const rows = (board?.rows ?? []).filter(r => r.id)
      const last = Math.max(2, rows[rows.length - 1]?.rank ?? 2)
      const off = offSheetRows({ onBoard: new Set(rows.map(r => r.id!)), assets: [...byId.values()], hits, ownerOf, pos: ui.pos, who: ui.who ?? 'all', q }).map((r): Line => ({
        key: r.id,
        id: r.id,
        name: r.name,
        pos: r.pos,
        team: r.team,
        owner: r.owner,
        meta: [r.pos, r.team === 'FA' ? 'no NFL team' : r.team, ownerName(r.owner)].filter(Boolean).join(' · '),
        rank: null,
        // the market's number when he has one: the sheet has none
        v: r.asset?.market != null ? kfmt(r.asset.val) : '—',
        h: 0,
        // a note under the chip only where there is a number to explain; a bare dash stays centred
        tag: r.asset?.market != null ? 'Market' : '',
        tagColor: t.mute,
        assetId: r.asset ? r.asset.id : null,
        injury: r.injury,
        off: true,
      }))
      const on: Line[] = rows
        .filter(r => (ui.pos === 'All' || r.pos === ui.pos) && (ui.who !== 'fa' || r.owner == null) && (!q || r.name.toLowerCase().includes(q)))
        .map(r => {
          const a = byId.get(r.id!)
          const tag = a ? marketTag(a, a.owner === me) : null
          // Free agents aren't trade assets: the sheet's rank through the same value curve.
          const v = a ? mineOf(a) : rankValue(r.rank) * (r.pos === 'TE' ? teAdj : 1)
          return {
            key: r.id!,
            id: r.id!,
            name: r.name,
            pos: r.pos,
            team: r.team,
            owner: r.owner,
            meta: [r.team, ownerName(r.owner)].filter(Boolean).join(' · '),
            rank: bySheet ? `${r.pos}${r.posRank}` : rankOf.get(r.id!) ?? null,
            v: bySheet ? `#${r.rank}` : kfmt(v),
            h: 1 - (r.rank - 1) / (last - 1),
            // a free agent's ownership is already in his meta line
            tag: tag && tag.label !== 'No market' ? tag.label : '',
            tagColor: tag?.tone === 'acc' ? t.acc : tag?.tone === 'pos' ? t.pos : t.mute,
            assetId: a ? a.id : null,
            injury: r.injury || a?.injury || '',
          }
        })
      return [...on, ...off]
    }
    const rows = pw.result?.rows ?? []
    return rows
      .filter(r => r.delta != null && (ui.pos === 'All' || r.pos === ui.pos) && (ui.who !== 'fa' || !ownerOf.has(r.player_id)) && (!q || r.name.toLowerCase().includes(q)))
      .sort((a, b) => b.delta! - a.delta!)
      .map(r => {
        const owner = ownerOf.get(r.player_id) ?? null
        const d = r.delta!
        const read = usageRead(r, owner == null ? 'fa' : owner === me ? 'mine' : 'theirs')
        // Target and snap share over the last 3 games, ▲/▼ against the season.
        const same = !r.season || !r.recent || r.season.games <= r.recent.games
        const arrow = (rec: number | null | undefined, szn: number | null | undefined, step: number) => {
          const m = same ? null : moveOf(rec, szn, step)
          return m === 1 ? '▲' : m === -1 ? '▼' : ''
        }
        const share = r.recent
          ? [
              `Tgt ${Math.round(r.recent.tgtShare * 100)}%${arrow(r.recent.tgtShare, r.season?.tgtShare, 0.03)}`,
              r.recent.snapShare == null ? null : `Snap ${Math.round(r.recent.snapShare * 100)}%${arrow(r.recent.snapShare, r.season?.snapShare, 0.08)}`,
            ]
          : []
        return {
          key: r.player_id,
          id: r.player_id,
          name: r.name,
          pos: r.pos,
          team: r.team,
          owner,
          // "role 16.1, proj 8.2": the two figures named, since an arrow between them read as a change over time
          meta: [rankOf.has(r.player_id) ? null : r.pos, r.team, ownerName(owner), `role ${r.usagePPG?.toFixed(1) ?? '—'}, proj ${r.sleeperPPG?.toFixed(1) ?? '—'}`, ...share].filter(Boolean).join(' · '),
          rank: rankOf.get(r.player_id) ?? null,
          v: `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)}`,
          h: read.heat,
          tag: read.tag,
          tagColor: t[read.tone],
          note: `${sampleDots(read.sample)} ${r.games}g`,
          assetId: byId.has(r.player_id) ? r.player_id : null,
          injury: byId.get(r.player_id)?.injury ?? '',
        }
      })
  }, [ui, ranks, pw.result, byId, ownerOf, me, hide, teamNames, settings?.rankBoard, settings?.valueDisplay, t, hits]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!sheet) return <NeedsSheet />

  const act = (l: Line) => {
    setSwiped(null)
    if (l.owner == null) {
      openPlayer(l.id, l.name)
      return
    }
    if (!l.assetId) return showToast(`${l.name} isn't in the trade pool.`)
    add(l.assetId, l.owner, l.name)
  }
  const usage = ui.mode === 'usage'
  const note = usage
    ? pw.result
      ? `${lines.length} players · what his role is worth a game, against Sleeper's week ${pw.result.targetWeek} projection`
      : ''
    : ranks
    ? `${lines.filter(l => !l.off).length} players · values from ${sheetName(ranks.sheet.name, hide)}`
    : ''

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, gap: 10, backgroundColor: t.bg }}>
        <Field
          icon={<Icon name="search" size={18} color={t.mute} stroke={2} />}
          value={ui.q}
          onChangeText={q => set({ q })}
          placeholder="Search players"
          returnKeyType="search"
        />
        {/* Two rows, so nothing runs off the side: what to show and whose, then the position. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Seg
            value={ui.mode}
            onChange={mode => set({ mode, pos: mode === 'usage' && !['All', 'WR', 'TE'].includes(ui.pos) ? 'All' : ui.pos })}
            options={[
              { value: 'value', label: 'Value' },
              { value: 'usage', label: 'Usage' },
            ]}
          />
          <Seg
            value={ui.who ?? 'all'}
            onChange={who => set({ who })}
            options={[
              { value: 'all', label: 'Everyone' },
              { value: 'fa', label: 'FAs only' },
            ]}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {(usage ? ['All', 'WR', 'TE'] : ['All', 'QB', 'RB', 'WR', 'TE']).map(v => {
            const on = ui.pos === v
            return (
              <Pressable key={v} onPress={() => set({ pos: v as PlayersUi['pos'] })} accessibilityRole="button" accessibilityState={{ selected: on }} style={[{ flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 6, backgroundColor: on ? t.accTint : t.surf }, on && ring(t, true)]}>
                <Text style={{ fontFamily: font.sansSemi, fontSize: 14, color: on ? t.ink : t.ink2 }}>{v}</Text>
              </Pressable>
            )
          })}
        </View>
      </View>

      <FlatList
        ref={list}
        refreshControl={pull.control}
        data={lines}
        keyExtractor={l => l.key}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={14}
        windowSize={9}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={
          <View style={{ gap: 10 }}>
            {!usage && res && !res.ok && <ErrorBox message={res.error} />}
            {usage && pw.error && <ErrorBox message={`Usage board failed: ${pw.error}`} onRetry={runPW} />}
            {((!usage && !res) || (usage && !pw.result && pw.busy)) && <Loading label={usage ? 'Building the usage board…' : 'Reading the board…'} />}
            {!!note && (
              <T v="small" c="mute" style={{ paddingBottom: usage ? 0 : 8 }}>
                {note}
              </T>
            )}
            {usage && !!pw.result && (
              <View style={{ paddingBottom: 4 }}>
                <About title="Reading the Usage board" label="What these numbers mean">
                  Role is what his usage is worth per game: his target and air-yard share over every game this season (weeks {pw.result.usageWeeks[0]}–
                  {pw.result.usageWeeks[pw.result.usageWeeks.length - 1]}), weighted toward recent ones, turned into points. Proj is Sleeper’s projection for week{' '}
                  {pw.result.targetWeek} only. The chip is role minus projection: positive means his role says more than Sleeper does. Tgt and Snap are his shares over the last 3
                  games, with ▲ or ▼ when they have moved from his season. The dots are sample size: ●○○ under 3 games, ●●● 5 or more.
                </About>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          (usage ? pw.result : ranks) ? (
            <T c="mute" size={14}>
              No players match.
            </T>
          ) : null
        }
        ListFooterComponent={
          lines.length ? (
            <T v="small" c="mute" style={{ paddingTop: 18, textAlign: 'center' }}>
              Swipe left or long-press to add to a trade.
            </T>
          ) : null
        }
        renderItem={({ item: l, index }) => (
          <>
          {/* The sheet's board ends here: the rest are players it doesn't list. */}
          {l.off && !lines[index - 1]?.off && (
            <View style={{ gap: 2, paddingTop: index ? 14 : 0, paddingBottom: 10 }}>
              <T v="label">Not on your sheet</T>
              <T v="small" c="mute">
                {ui.q.trim().length >= SEARCH_MIN ? 'Rostered in this league, or found in Sleeper by name.' : 'Rostered in this league. Search by name to find anyone else in Sleeper.'} The sheet has no value for them, so trades count them at the market’s.
              </T>
            </View>
          )}
          <SwipeCard
            color={nflColor(t, l.team)}
            open={swiped === l.key}
            onOpen={() => setSwiped(l.key)}
            onClose={() => swiped === l.key && setSwiped(null)}
            action={l.owner == null ? 'Add' : l.owner === me ? 'Offer' : 'Trade for'}
            onAction={() => act(l)}
            onPress={() => (swiped ? setSwiped(null) : openPlayer(l.id, l.name))}
            onLongPress={() => act(l)}
          >
            <Headshot id={l.id} name={l.name} color={nflColor(t, l.team)} />
            <Stack2
              title={l.name}
              right={l.injury ? <Tag label={injuryShort(l.injury)} tone={/^(Out|IR|PUP|Sus)/i.test(l.injury) ? 'bad' : 'warn'} /> : undefined}
              sub={
                <>
                  {!!l.rank && <Text style={{ fontFamily: font.sansBold, color: t.ink }}>{l.rank} · </Text>}
                  {l.meta}
                </>
              }
            />
            <View style={{ alignItems: 'flex-end', gap: 3 }}>
              <HeatChip label={l.v} {...(l.off ? { colors: { bg: t.surf2, fg: t.mute } } : { v: l.h })} minWidth={52} height={28} size={14} />
              {!!l.tag && <Text style={{ fontFamily: font.sansSemi, fontSize: 12, color: l.tagColor }}>{l.tag}</Text>}
              {!!l.note && <Text style={{ fontFamily: font.sans, fontSize: 11, color: t.mute }}>{l.note}</Text>}
            </View>
          </SwipeCard>
          </>
        )}
      />
    </View>
  )
}

const Gap = () => <View style={{ height: 8 }} />

/**
 * A card that slides left to show one action on the accent behind it. Horizontal drags past 8px
 * belong to the card (the list keeps vertical ones); release past halfway snaps open. Taps and
 * long-presses go to the card.
 */
function SwipeCard(props: {
  color: string
  open: boolean
  onOpen: () => void
  onClose: () => void
  action: string
  onAction: () => void
  onPress: () => void
  onLongPress: () => void
  children: ReactNode
}) {
  const t = useTheme()
  const x = useRef(new Animated.Value(0)).current
  const base = useRef(0)
  const cb = useRef(props)
  cb.current = props

  useEffect(() => {
    base.current = props.open ? -ACTION_W : 0
    Animated.timing(x, { toValue: base.current, duration: 200, useNativeDriver: true }).start()
  }, [props.open]) // eslint-disable-line react-hooks/exhaustive-deps

  const pan = useRef(
    PanResponder.create({
      // A closed card only opens leftward; a rightward swipe on it is left for the tab swipe.
      onMoveShouldSetPanResponder: (_, g) => (g.dx < 0 || base.current < 0) && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => x.setValue(Math.max(-ACTION_W - 18, Math.min(0, base.current + g.dx))),
      onPanResponderRelease: (_, g) => {
        const end = base.current + g.dx
        const open = end < -ACTION_W / 2
        base.current = open ? -ACTION_W : 0
        Animated.timing(x, { toValue: base.current, duration: 200, useNativeDriver: true }).start()
        if (open) cb.current.onOpen()
        else cb.current.onClose()
      },
      onPanResponderTerminate: () => {
        Animated.timing(x, { toValue: base.current, duration: 200, useNativeDriver: true }).start()
      },
    }),
  ).current

  return (
    <View style={{ overflow: 'hidden', borderRadius: R.card, backgroundColor: t.acc }}>
      <Pressable
        onPress={props.onAction}
        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: ACTION_W, alignItems: 'center', justifyContent: 'center' }}
        accessibilityLabel={props.action}
      >
        <Text style={{ fontFamily: font.sansBold, fontSize: 14, color: t.accInk }}>{props.action}</Text>
      </Pressable>
      <Animated.View style={[{ transform: [{ translateX: x }], borderRadius: R.card, backgroundColor: t.bg }]} {...pan.panHandlers}>
        <Pressable
          onPress={props.onPress}
          onLongPress={props.onLongPress}
          delayLongPress={480}
          style={({ pressed }) => [
            // a plain card, like every other list: the team's colour is the portrait's tile
            { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 10, paddingHorizontal: 14, borderRadius: R.card, opacity: pressed ? 0.85 : 1, backgroundColor: t.surf },
          ]}
        >
          {props.children}
        </Pressable>
      </Animated.View>
    </View>
  )
}
