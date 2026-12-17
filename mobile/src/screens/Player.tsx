// Player (a full page, pushed from anywhere a player shows): an NFL-colour hero with his headshot
// and a six-cell bio, then sticky tabs. Overview: sheet against market and usage, his latest
// headline, Trade (who has him, the one action, who pays, a deal Monte found) and Injury (the
// override that every model uses). Stats: his NFL team's schedule, then a season's games (this one,
// or an earlier one from the season pills), points and finish heat-coloured within each column.
// News: what the outlets Sleeper follows have written about him lately. History: every move that
// brought him to or from a team in this league.
import { useEffect, useMemo, useRef, useState } from 'react'
import Claim from './Claim'
import { PlayerNoteCard } from './Notes'
import { Linking, ScrollView, Text, View } from 'react-native'
import { Image } from 'expo-image'
import { useLocalSearchParams } from 'expo-router'
import { gameTable } from '@monte/core/gameLog'
import type { MarketTrade } from '@monte/core/marketTrades'
import { shortDate } from '@monte/core/nflSchedule'
import { newsAge, type NewsItem } from '@monte/core/playerNews'
import { eventDetail, eventTitle, type PlayerEvent } from '@monte/core/playerHistory'
import { lastName, teamLabel } from '@monte/core/names'
import { injuryLabel, isAvailableOverride, isCurrentInjury } from '@monte/core/injuries'
import { tepBoardFor, boardRankFor, boardRankLabel, type GameLog, type ManualInjury, type PlayerInfo, type Result } from '@monte/core/types'
import { monte } from '@/lib/monte'
import { usePull, useRefreshable } from '@/lib/refresh'
import { useApp } from '@/lib/store'
import { marketTag, mineOf, useAddToTrade, useTrade, verdictText } from '@/lib/trade'
import AppHeader from '@/ui/AppHeader'
import { Btn, Card, ErrorBox, Fold, headshotUrl, Loading, Pills, Row, StatTile, Stepper, T, Tabs, Tag, num } from '@/ui/kit'
import { useOverlay } from '@/ui/overlay'
import { font, heat, heroGrad, nflColor, R, ring, useTheme } from '@/ui/theme'

type Tab = 'overview' | 'stats' | 'news' | 'history'
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'overview', label: 'Overview' },
  { value: 'stats', label: 'Stats' },
  { value: 'news', label: 'News' },
  { value: 'history', label: 'History' },
]
/** A headline this recent is worth a line on Overview. */
const FRESH_NEWS_MS = 7 * 24 * 3600 * 1000
const n1 = (x: number | null | undefined) => (x == null ? '—' : x.toFixed(1))
const sgn1 = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}`

export default function Player() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>()
  // The hero names him in large type right under the header, so the header only carries his name
  // once the hero has scrolled away.
  const [past, setPast] = useState(false)
  return (
    <View style={{ flex: 1 }}>
      <AppHeader title={past ? name ?? '' : ''} />
      {!!id && <PlayerBody key={id} id={id} fallbackName={name ?? ''} onPast={setPast} />}
    </View>
  )
}

function PlayerBody({ id, fallbackName, onPast }: { id: string; fallbackName: string; onPast: (past: boolean) => void }) {
  const t = useTheme()
  const { context, pw, settings } = useApp()
  const { byId, me, teamName, d } = useTrade()
  const [info, setInfo] = useState<Result<PlayerInfo> | null>(null)
  const [news, setNews] = useState<Result<NewsItem[]> | null>(null)
  const [tab, setTab] = useState<Tab>('overview')
  useEffect(() => {
    let live = true
    void monte.playerInfo(id).then(r => live && setInfo(r))
    void monte.playerNews(id).then(r => live && setNews(r))
    return () => {
      live = false
    }
  }, [id])
  const refreshNews = () => {
    setNews(null)
    void monte.playerNews(id, true).then(setNews)
  }
  // Pulled down: him and his news again, with what's on screen staying put until they land.
  useRefreshable(() => Promise.all([monte.playerInfo(id).then(setInfo), monte.playerNews(id, true).then(setNews)]))
  const pull = usePull()

  const p = info?.ok ? info.value : null
  const asset = byId.get(id)
  const owner = asset?.owner ?? context?.rosters.find(r => r.players.includes(id))?.roster_id ?? null
  const name = p?.name ?? asset?.name ?? fallbackName
  const pos = p?.pos ?? asset?.pos ?? ''
  const nfl = p?.team ?? asset?.team ?? ''
  const bio: Array<[string, string]> = [
    ['Age', String(p?.age ?? asset?.age ?? '–')],
    ['Experience', p?.yearsExp == null ? '–' : p.yearsExp === 0 ? 'Rookie' : `${p.yearsExp} yr${p.yearsExp === 1 ? '' : 's'}`],
    ['Owner', owner == null ? 'Free agent' : owner === me ? 'You' : teamName(owner)],
  ]
  const build = [p?.height ? `${Math.floor(p.height / 12)}'${p.height % 12}"` : null, p?.weight ? `${p.weight} lb` : null, p?.college ?? null].filter(Boolean).join(' · ')
  const usage = pw.result?.rows.find(r => r.player_id === id)
  // The sheet's rank, on the board that matches the league (or the one Settings picks).
  const board = boardRankFor(p?.board, tepBoardFor(settings?.rankBoard, context?.league.tePremium ?? 0))
  const boardText = p?.board ? boardRankLabel(board, pos) ?? 'Not on the board' : null
  // What keeps him out, for the chip: your override first, else Sleeper's tag.
  const override = (settings?.injuries ?? []).find(i => i.id === id && isCurrentInjury(i, context?.league.season))
  const hurt = override ? (isAvailableOverride(override) ? '' : injuryLabel(override)) : p?.injury ?? ''
  const latest = news?.ok ? news.value[0] : undefined

  return (
    <ScrollView refreshControl={pull.control} style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ paddingBottom: 28 }} stickyHeaderIndices={[1]} keyboardShouldPersistTaps="handled" scrollEventThrottle={64} onScroll={e => onPast(e.nativeEvent.contentOffset.y > 110)}>
      <View style={[{ marginHorizontal: 16, borderRadius: R.heroLg, minHeight: 262, overflow: 'hidden' }, heroGrad(t, nflColor(t, nfl))]}>
        {/^\d+$/.test(id) && <HeroShot id={id} />}
        <View style={{ paddingTop: 22, paddingHorizontal: 20, maxWidth: '62%', gap: 10 }}>
          <T v="bold" size={32} style={{ lineHeight: 33, letterSpacing: -0.64 }}>
            {name}
          </T>
          <Row gap={8} wrap>
            {!!nfl && (
              <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 6, backgroundColor: nflColor(t, nfl) }}>
                <Text style={{ fontFamily: font.sansBold, fontSize: 13, color: '#fff' }}>{nfl}</Text>
              </View>
            )}
            <T v="bold">{pos}</T>
            {!!hurt && <Tag label={hurt} tone="warn" />}
          </Row>
          {!!boardText && (
            <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 6, backgroundColor: board ? t.acc : t.surf2 }}>
              <Text style={{ fontFamily: font.sansBold, fontSize: 15, color: board ? t.accInk : t.mute }}>{boardText}</Text>
            </View>
          )}
        </View>
        <View
          style={{
            marginTop: 'auto',
            paddingTop: 14,
            paddingHorizontal: 20,
            paddingBottom: 16,
            flexDirection: 'row',
            flexWrap: 'wrap',
            rowGap: 8,
            backgroundColor: t.card,
            borderTopLeftRadius: R.heroLg,
            borderTopRightRadius: R.heroLg,
          }}
        >
          {bio.map(([k, v]) => (
            <View key={k} style={{ width: '33.33%', minWidth: 0, paddingRight: 8, gap: 1 }}>
              <T v="label">{k}</T>
              <T v="bold" size={16} lines={1}>
                {v}
              </T>
            </View>
          ))}
          {!!build && (
            <T v="small" c="mute" lines={1} style={{ width: '100%' }}>
              {build}
            </T>
          )}
        </View>
      </View>

      {/* Sticky child: React Native moves this View's style onto its own wrapper and gives the
          child a plain fill, so the row direction has to live on an inner View or the tabs stack. */}
      <View style={{ backgroundColor: t.bg }}>
        <View style={{ paddingTop: 10, paddingHorizontal: 16 }}>
          <Tabs value={tab} onChange={setTab} options={TABS} />
        </View>
      </View>

      <View style={{ paddingTop: 18, paddingHorizontal: 16, gap: 14 }}>
        {tab === 'overview' && (
          <>
            <ValueTab id={id} usage={usage} ranks={d?.ranks[id]} />
            <PlayerNoteCard id={id} name={name} pos={pos} team={nfl} />
            <SectionLabel>Trade</SectionLabel>
            <TradeTab id={id} name={name} owner={owner} />
            {latest && Date.now() - latest.published < FRESH_NEWS_MS && (
              <Card gap={2} onPress={() => setTab('news')}>
                <T v="small" c="mute">
                  Latest news · {newsAge(latest.published)}
                </T>
                <T v="semi" size={15}>
                  {latest.title}
                </T>
              </Card>
            )}
            <SectionLabel>Injury</SectionLabel>
            <InjuryTab id={id} name={name} pos={pos} team={nfl} sleeperTag={p?.injury ?? ''} />
          </>
        )}
        {tab === 'stats' &&
          (info == null ? <Loading label="Reading his games…" /> : !info.ok ? <ErrorBox message={info.error} /> : (
            <>
              {info.value.schedule && <NflSchedule p={info.value} />}
              <StatsTab key={info.value.id} p={info.value} />
            </>
          ))}
        {tab === 'news' && <NewsTab news={news} name={name} onRefresh={refreshNews} />}
        {tab === 'history' && <HistoryTab id={id} name={name} />}
      </View>
    </ScrollView>
  )
}

const eventDay = (ms: number) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
const EVENT_KIND: Record<PlayerEvent['kind'], string> = { draft: 'Draft', trade: 'Trade', waiver: 'Waivers', free_agent: 'Free agency', commissioner: 'Commissioner' }

/** History: every draft pick, trade, claim, add and drop that moved him in this league, newest
 *  first, a season at a time. Read when the tab is first opened. */
function HistoryTab({ id, name }: { id: string; name: string }) {
  const { context, hide } = useApp()
  const leagueId = context?.league.league_id
  const [res, setRes] = useState<Result<PlayerEvent[]> | null>(null)
  const load = () => {
    if (!leagueId) return
    setRes(null)
    void monte.playerHistory(leagueId, id).then(setRes)
  }
  useEffect(load, [leagueId, id]) // eslint-disable-line react-hooks/exhaustive-deps
  useRefreshable(async () => {
    if (leagueId) setRes(await monte.playerHistory(leagueId, id))
  })
  if (!leagueId) return <T c="mute">Open a league to see his history in it.</T>
  if (!res) return <Loading label="Reading the league’s moves, season by season…" />
  if (!res.ok) return <ErrorBox message={res.error} onRetry={load} />
  const events = res.value
  if (!events.length)
    return (
      <Card>
        <T c="mute" size={14}>
          Nothing on record: {name} hasn’t been drafted, traded, added or dropped in this league in the seasons Sleeper keeps.
        </T>
      </Card>
    )
  // A slot can change hands between seasons, so each event names the team as it was then.
  const teamName = (x: { rosterId: number; name: string }) => (hide ? teamLabel(x.rosterId) : x.name)
  const seasons = [...new Set(events.map(e => e.season))]
  return (
    <View style={{ gap: 8 }}>
      {seasons.map(season => [
        <SectionLabel key={season}>{`${season} season`}</SectionLabel>,
        ...events
          .filter(e => e.season === season)
          .map(e => {
            const detail = eventDetail(e, teamName)
            return (
              <Card key={`${season}${e.id}`} gap={2} pad={14}>
                <T v="small" c="mute">
                  {[e.at ? eventDay(e.at) : null, EVENT_KIND[e.kind]].filter(Boolean).join(' · ')}
                </T>
                <T v="bold" size={16}>
                  {eventTitle(e, teamName)}
                </T>
                {!!detail && (
                  <T v="small" c="ink2">
                    {detail}
                  </T>
                )}
              </Card>
            )
          }),
      ])}
    </View>
  )
}

/** A heading between Overview's blocks. */
function SectionLabel({ children }: { children: string }) {
  return (
    <T v="label" c="mute" style={{ marginTop: 10 }}>
      {children}
    </T>
  )
}

/** His feed, newest first: who wrote it and when, the headline, what happened, and the outlet's read. */
function NewsTab({ news, name, onRefresh }: { news: Result<NewsItem[]> | null; name: string; onRefresh: () => void }) {
  const t = useTheme()
  if (news == null) return <Loading label="Reading his news…" />
  if (!news.ok) return <ErrorBox message={news.error} onRetry={onRefresh} />
  return (
    <>
      <Row style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <T v="small" c="mute">
          From Sleeper's news feed, newest first.
        </T>
        <T v="smallSemi" c="acc" onPress={onRefresh}>
          Refresh
        </T>
      </Row>
      {news.value.length === 0 && (
        <T c="mute" size={14}>
          Nothing in Sleeper's feed about {name} lately.
        </T>
      )}
      {news.value.map(n => (
        <Card key={n.id} gap={8}>
          <T v="small" c="mute">
            {[n.source, newsAge(n.published)].filter(Boolean).join(' · ')}
          </T>
          <T v="bold" size={17} style={{ lineHeight: 22 }}>
            {n.title}
          </T>
          {!!n.body && (
            <T size={15} style={{ lineHeight: 21 }}>
              {n.body}
            </T>
          )}
          {!!n.analysis && (
            <View style={{ paddingLeft: 12, borderLeftWidth: 2, borderColor: t.surf2 }}>
              <T size={14} c="ink2" style={{ lineHeight: 20 }}>
                {n.analysis}
              </T>
            </View>
          )}
          {!!n.url && (
            <T v="smallSemi" c="acc" onPress={() => void Linking.openURL(n.url!)}>
              Read at {n.source || 'the source'} ↗
            </T>
          )}
        </Card>
      ))}
    </>
  )
}

/** The full cut-out headshot, top right of the hero; hidden when Sleeper has none. */
function HeroShot({ id }: { id: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return (
    <Image
      source={headshotUrl(id, true)}
      style={{ position: 'absolute', right: -24, top: 8, width: 210, height: 180 }}
      contentFit="contain"
      contentPosition="right"
      cachePolicy="disk"
      onError={() => setFailed(true)}
    />
  )
}

function ValueTab({ id, usage, ranks }: { id: string; usage: { usagePPG: number | null; sleeperPPG: number | null; delta: number | null } | undefined; ranks?: { sheetRank: number | null; marketRank: number | null } }) {
  const t = useTheme()
  const { byId, me } = useTrade()
  const a = byId.get(id)
  if (!a)
    return (
      <>
        <T v="bold" size={19}>
          Not in the trade pool: he isn't on a roster in this league, or not on the sheet.
        </T>
        {usage && <UsageCard usage={usage} />}
      </>
    )
  const tag = marketTag(a)
  const mine = mineOf(a)
  const gap = mine > 0 ? Math.round(Math.abs(a.val / mine - 1) * 100) : 0
  const line =
    tag.label === 'Sell high'
      ? `${a.owner === me ? 'Sell high' : 'Overpriced'}. The market pays ${gap}% more than the sheet.`
      : tag.label === 'Undervalued'
      ? `Undervalued. The market is ${gap}% below the sheet.`
      : tag.label === 'No market'
      ? "No market price: the market source doesn't list him."
      : 'Fairly priced. Market and sheet are within 10%.'
  return (
    <>
      <T v="bold" size={19} style={{ lineHeight: 25 }}>
        {line}
      </T>
      <Row gap={8}>
        <StatTile k="Sheet value" v={num(mine)} sub={ranks?.sheetRank ? `#${ranks.sheetRank} overall` : undefined} />
        <StatTile
          k="Market"
          v={a.market == null ? '—' : num(a.val)}
          color={tag.tone === 'acc' ? t.acc : tag.tone === 'pos' ? t.pos : undefined}
          sub={ranks?.marketRank ? `#${Math.round(ranks.marketRank)} overall` : undefined}
        />
      </Row>
      {usage && <UsageCard usage={usage} />}
    </>
  )
}

function UsageCard({ usage }: { usage: { usagePPG: number | null; sleeperPPG: number | null; delta: number | null } }) {
  const t = useTheme()
  const gap = usage.delta
  return (
    <Card gap={4}>
      <T v="small" c="mute">
        Usage vs projection
      </T>
      <Row style={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
        <T v="bold" size={19} num>
          {n1(usage.usagePPG)} → {n1(usage.sleeperPPG)} PPG
        </T>
        {gap != null && (
          <T v="bold" num color={gap > 0 ? t.pos : t.neg}>
            {sgn1(gap)}
          </T>
        )}
      </Row>
      {gap != null && (
        <T size={14} c="ink2">
          {gap > 0 ? 'His role earns more than Sleeper projects: room to grow.' : "He's scoring past his role: running hot."}
        </T>
      )}
    </Card>
  )
}

/** His team's regular season, a chip a week, scrolling sideways from the next game: played weeks
 *  show his PPR points, the rest the date. */
function NflSchedule({ p }: { p: PlayerInfo }) {
  const t = useTheme()
  const s = p.schedule!
  const pts = new Map(p.season === s.season ? p.games.map(g => [g.week, g.stats.pts_ppr ?? 0]) : [])
  const next = s.weeks.find(w => w.state === 'pre' || w.state === 'live')?.week
  const CW = 84
  const ref = useRef<ScrollView>(null)
  return (
    <View style={{ gap: 8 }}>
      <T v="bold" size={17}>
        {s.season} schedule: {p.team}
      </T>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -16 }}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}
        ref={ref}
        onContentSizeChange={() => ref.current?.scrollTo({ x: Math.max(0, ((next ?? 1) - 2) * (CW + 6)), animated: false })}
      >
        {s.weeks.map(w => {
          const bye = w.state === 'bye'
          const played = pts.get(w.week)
          const sub = bye ? '' : w.state === 'live' ? 'Live' : w.state === 'done' ? (played == null ? 'DNP' : `${played.toFixed(1)} pts`) : shortDate(w.date)
          return (
            <View
              key={w.week}
              style={[
                { width: CW, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 6, gap: 1 },
                bye ? { borderWidth: 1, borderColor: t.surf2 } : { backgroundColor: w.week === next ? t.surf2 : t.surf },
                w.week === next ? ring(t, true) : null,
              ]}
            >
              <T v="label" c="mute">
                W{w.week}
              </T>
              <T v="bold" c={bye ? 'mute' : 'ink'}>
                {bye ? 'BYE' : `${w.away ? '@' : 'vs'} ${w.opp}`}
              </T>
              <T v="small" num c={w.state === 'live' ? 'pos' : 'mute'}>
                {sub || ' '}
              </T>
            </View>
          )
        })}
      </ScrollView>
    </View>
  )
}

function StatsTab({ p }: { p: PlayerInfo }) {
  const t = useTheme()
  // The season playerInfo sent comes with its games; any other is fetched when its pill is picked.
  const [season, setSeason] = useState(p.season)
  const [logs, setLogs] = useState<Record<string, Result<GameLog[]>>>({ [p.season]: { ok: true, value: p.games } })
  useRefreshable(async () => {
    const r = await monte.playerGames(p.id, season)
    setLogs(m => ({ ...m, [season]: r }))
  })
  useEffect(() => {
    if (logs[season]) return
    let live = true
    void monte.playerGames(p.id, season).then(r => live && setLogs(m => ({ ...m, [season]: r })))
    return () => {
      live = false
    }
  }, [p.id, season]) // eslint-disable-line react-hooks/exhaustive-deps
  const log = logs[season]
  const tb = gameTable(p.pos, log?.ok ? log.value : [])
  const cell = { height: 36, borderRadius: 4, alignItems: 'center' as const, justifyContent: 'center' as const }
  const CW = 46 // each stat column; the block scrolls sideways past the screen edge
  const gap = 5
  const label = { textAlign: 'center' as const, fontFamily: font.sansSemi, fontSize: 11, letterSpacing: 0.66, color: t.mute }
  const headH = 16
  return (
    <>
      <Row style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <T v="bold" size={17}>
          {season} by week
        </T>
        <T v="small" c="mute">
          {p.pos} · PPR
        </T>
      </Row>
      {p.seasons.length > 1 && <Pills small value={season} onChange={setSeason} options={p.seasons.map(s => ({ value: s, label: s }))} />}
      {log == null ? (
        <Loading label={`Reading his ${season} games…`} />
      ) : !log.ok ? (
        <ErrorBox message={log.error} onRetry={() => setLogs(({ [season]: _, ...m }) => m)} />
      ) : tb.rows.length === 0 ? (
        <T c="mute" size={14}>
          {season === p.seasons[0] ? 'No games yet this season.' : `No games in ${season}.`}
        </T>
      ) : (
        <View style={{ flexDirection: 'row', gap }}>
          {/* WK and OPP stay pinned while the stat columns scroll. */}
          <View style={{ gap }}>
            <View style={{ height: headH }} />
            <View style={{ flexDirection: 'row', gap, height: headH }}>
              <Text style={[label, { width: 30 }]}>WK</Text>
              <Text style={[label, { width: 46 }]}>OPP</Text>
            </View>
            {tb.rows.map(r => (
              <View key={r.week} style={{ flexDirection: 'row', gap }}>
                <View style={[cell, { width: 30 }]}>
                  <T v="semi" size={14} c="mute" num>
                    {r.week}
                  </T>
                </View>
                <View style={[cell, { width: 46 }]}>
                  <T v="medium" size={13} c="ink2">
                    {r.opp}
                  </T>
                </View>
              </View>
            ))}
            <View style={[cell, { width: 30 }]}>
              <T v="bold" size={13} c="mute">
                AVG
              </T>
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
            <View style={{ gap }}>
              <View style={{ flexDirection: 'row', gap, height: headH }}>
                {tb.groups.map((g, i) => (
                  <Text key={i} numberOfLines={1} style={[label, { width: g.span * CW + (g.span - 1) * gap, fontSize: 10, borderBottomWidth: 1, borderColor: t.surf2 }]}>
                    {g.label.toUpperCase()}
                  </Text>
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap, height: headH }}>
                {tb.cols.map((h, j) => (
                  <Text key={j} style={[label, { width: CW }]}>
                    {h}
                  </Text>
                ))}
              </View>
              {tb.rows.map(r => (
                <View key={r.week} style={{ flexDirection: 'row', gap }}>
                  {r.cells.map((c, j) => {
                    const h = c.heat == null ? { bg: t.surf, fg: c.text === '–' ? t.mute : t.ink } : heat(t, c.heat)
                    return (
                      <View key={j} style={[cell, { width: CW, backgroundColor: h.bg }]}>
                        <Text style={{ fontFamily: j === 0 ? font.sansBold : font.sansSemi, fontSize: 14, color: h.fg, fontVariant: ['tabular-nums'] }}>{c.text}</Text>
                      </View>
                    )
                  })}
                </View>
              ))}
              <View style={{ flexDirection: 'row', gap }}>
                {tb.avg.map((x, j) => (
                  <View key={j} style={[cell, { width: CW, backgroundColor: t.surf }]}>
                    <Text style={{ fontFamily: font.sansBold, fontSize: 14, color: t.ink, fontVariant: ['tabular-nums'] }}>{x}</Text>
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>
        </View>
      )}
      <T v="small" c="mute">
        Coloured cells rank his weeks by points and finish: gold for his best, red for his worst. Swipe the table sideways for more columns. RK is his PPR finish at {p.pos} that week; SNP% his share of offensive snaps; FL fumbles lost.
      </T>
    </>
  )
}

function TradeTab({ id, name, owner }: { id: string; name: string; owner: number | null }) {
  const t = useTheme()
  const { context, openTrade, setTrade, scoutLeft, onBlock, setBlock, guest, refreshLeague, setSettings } = useApp()
  const { showToast } = useOverlay()
  const x = useTrade()
  // Sleeper's trade block: anyone's shows, yours can be changed.
  const blocked = owner != null && onBlock(id)
  const [blockBusy, setBlockBusy] = useState(false)
  const toggleBlock = async () => {
    if (blockBusy) return
    setBlockBusy(true)
    const error = await setBlock(id, !blocked)
    setBlockBusy(false)
    showToast(error ?? (blocked ? `${name} is off your trade block` : `${name} is on your trade block in Sleeper`))
  }
  const add = useAddToTrade()
  const a = x.byId.get(id)
  const yours = owner != null && owner === x.me
  // The taxi squad: he can come off it, or go on it from the bench while there's a spot.
  const spots = yours ? context?.spots : undefined
  const onTaxi = !!spots?.taxi.includes(id)
  const taxiTo: 'taxi' | 'active' | null = !spots ? null : onTaxi ? 'active' : spots.taxiSlots > spots.taxi.length && !spots.ir.includes(id) && !spots.starters.includes(id) ? 'taxi' : null
  const [taxiBusy, setTaxiBusy] = useState(false)
  // Moving up takes a second press: after the league's taxi deadline Sleeper won't take him back.
  const [taxiSure, setTaxiSure] = useState(false)
  useEffect(() => setTaxiSure(false), [id, onTaxi])
  const moveTaxi = async () => {
    if (!context || x.me == null || !taxiTo || taxiBusy) return
    if (taxiTo === 'active' && !taxiSure) return setTaxiSure(true)
    setTaxiBusy(true)
    const r = await monte.moveTaxi({ leagueId: context.league.league_id, rosterId: x.me, playerId: id, to: taxiTo })
    setTaxiBusy(false)
    if (!r.ok) {
      showToast(r.error)
      if (r.needsConnect) void setSettings({ sleeperLink: undefined })
      return
    }
    showToast(r.value.mismatch ?? (taxiTo === 'taxi' ? `${name} is on your taxi squad` : `${name} is off your taxi squad`))
    void refreshLeague()
  }
  const taxiLabel = taxiBusy ? 'Telling Sleeper…' : taxiTo === 'taxi' ? 'Move to the taxi squad' : taxiSure ? 'He may not be allowed back. Move him up?' : 'Move off the taxi squad'
  const first = name.split(' ')[0]
  const last = lastName(name)
  // A deal with him in it: shop him if he's yours, else the best package that lands him.
  const deal = useMemo(() => {
    if (!a) return null
    if (yours) return x.findDeals([a], 1, 1)[0] ?? null
    return x.findDeals([], 2, 40).find(dl => dl.get.some(g => g.id === id)) ?? null
  }, [a?.id, yours, x.assets]) // eslint-disable-line react-hooks/exhaustive-deps
  const v = deal && verdictText(deal.verdict)
  // Yours: the league-mates who pay over the market for him (their team, and how they trade elsewhere).
  const buyers = yours && a ? x.buyers(a).slice(0, 3) : []
  // What he actually went for lately, in leagues shaped like this one.
  const superflex = !!context?.league.superflex
  const [market, setMarket] = useState<MarketTrade[]>([])
  useEffect(() => {
    let live = true
    setMarket([])
    void monte.marketTrades(id, superflex).then(r => live && r.ok && setMarket(r.value))
    return () => {
      live = false
    }
  }, [id, superflex])
  const line =
    owner == null
      ? `${name} is not on a team here.`
      : yours
      ? `${first} is yours${blocked ? ', and on your trade block' : ''}. ${a && marketTag(a).label === 'Sell high' ? 'Now is a good time to shop him.' : 'Hold unless the return is clear.'}`
      : `${name} is on ${x.teamName(owner)}${blocked ? ', and on their trade block' : ''}.`
  return (
    <>
      <T v="semi" size={16}>
        {line}
      </T>
      {owner != null && a ? (
        <Btn full size="lg" kind="primary" label={yours ? 'Offer him in a trade' : `Trade for ${last}`} onPress={() => add(a.id, owner, a.name)} />
      ) : owner == null && context ? (
        <Claim id={id} name={name} />
      ) : null}
      {yours && !guest && <Btn full label={blockBusy ? 'Telling Sleeper…' : blocked ? 'Take off the trade block' : 'Put on the trade block'} disabled={blockBusy} onPress={toggleBlock} />}
      {taxiTo && !guest && <Btn full label={taxiLabel} disabled={taxiBusy} onPress={moveTaxi} />}
      {deal && v && (
        <Card
          gap={4}
          onPress={() => {
            x.loadDeal(deal)
            openTrade()
          }}
        >
          <T v="small" c="mute">
            Monte found a deal{yours ? '' : ` with ${x.teamName(deal.partner)}`}
          </T>
          <T v="semi" size={16}>
            Give {deal.give.map(g => (g.kind === 'pick' && g.slot ? g.slot : g.name)).join(', ')}. Get {deal.get.map(g => g.name).join(' + ')}.
          </T>
          <T v="bold" size={14} color={v.tone === 'mute' ? t.mute : t[v.tone]}>
            {v.label}
          </T>
        </Card>
      )}
      {yours && a && (buyers.length > 0 || scoutLeft > 0) && (
        <Fold title="Who pays most for him here" count={buyers.length || undefined}>
          {buyers.map(b => (
            <Card
              key={b.rid}
              gap={2}
              onPress={() => {
                setTrade(() => ({ partner: b.rid, give: [a.id], get: [] }))
                openTrade()
              }}
            >
              <T v="bold">
                {b.name}{' '}
                <T v="bold" c="pos">
                  +{Math.round((b.mult - 1) * 100)}%
                </T>
              </T>
              {b.why.map(w => (
                <T key={w} v="small" c="mute">
                  {w}
                </T>
              ))}
            </Card>
          ))}
          {scoutLeft > 0 && (
            <T v="small" c="mute">
              Still reading how {scoutLeft} league-mate{scoutLeft === 1 ? ' trades' : 's trade'} elsewhere…
            </T>
          )}
        </Fold>
      )}
      {market.length > 0 && (
        <Fold title="Around the market" count={Math.min(4, market.length)}>
          <View style={{ gap: 8, paddingHorizontal: 4 }}>
            {market.slice(0, 4).map((m, i) => (
              <View key={i} style={{ gap: 1 }}>
                <T v="small" c="mute">
                  {new Date(`${m.date}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })} · implies {num(m.implied)}
                </T>
                <T v="small">
                  {m.with.join(' + ')} for {m.for.join(' + ')}
                </T>
              </View>
            ))}
            <T v="small" c="mute">
              Real trades from FantasyCalc’s feed, with the value each implies for him on its scale.
            </T>
          </View>
        </Fold>
      )}
    </>
  )
}

function InjuryTab({ id, name, pos, team, sleeperTag }: { id: string; name: string; pos: string; team: string; sleeperTag: string }) {
  const t = useTheme()
  const { settings, setSettings, context } = useApp()
  const { showToast } = useOverlay()
  const injuries = settings?.injuries ?? []
  const season = context?.league.season
  // An override from an earlier season no longer applies, so don't report it as the status.
  const o = injuries.find(i => i.id === id && isCurrentInjury(i, season))
  const first = Math.max(1, (context?.week ?? 0) + 1)
  const [wk, setWk] = useState(Math.min(18, Math.max(first, o?.returnWeek ?? first)))
  const save = (returnWeek: number | null) => {
    const entry: ManualInjury = { id, name, pos, team, returnWeek, season, addedAt: new Date().toISOString() }
    void setSettings({ injuries: [...injuries.filter(i => i.id !== id), entry] })
    showToast(returnWeek === 0 ? `${name} marked available` : returnWeek == null ? `${name} out for the season` : `${name} out until week ${returnWeek}`)
  }
  const available = !!o && isAvailableOverride(o)
  const status = o
    ? `${injuryLabel(o)} (your override)`
    : sleeperTag
    ? `${sleeperTag}, per Sleeper`
    : 'Healthy'
  // A healthy player gets a link rather than a return-week stepper he doesn't need.
  const [editing, setEditing] = useState(false)
  const showControls = !!o || !!sleeperTag || editing
  return (
    <>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <T v="small" c="mute">
            Status Monte is using
          </T>
          <T v="bold" size={19} color={(o && !available) || (!o && sleeperTag) ? t.warn : t.pos}>
            {status}
          </T>
        </View>
        {!showControls && (
          <T v="smallSemi" c="acc" onPress={() => setEditing(true)}>
            Set an override
          </T>
        )}
      </Card>
      {showControls && (
        <>
          <T size={14} c="ink2">
            Overrides outrank Sleeper's tag, the sheet's injured list and ESPN's estimate in Pick odds, Usage and Lineup.
          </T>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
            <T v="semi" style={{ flex: 1 }}>
              Back in week
            </T>
            <Stepper value={wk} onDec={() => setWk(w => Math.max(first, w - 1))} onInc={() => setWk(w => Math.min(18, w + 1))} />
          </Card>
          <Row gap={8}>
            {/* the accent only when there is something to save: an override that already says this week is saved */}
            <Btn kind={o?.returnWeek === wk ? 'secondary' : 'primary'} label={o?.returnWeek === wk ? 'Saved' : `Save week ${wk}`} disabled={o?.returnWeek === wk} onPress={() => save(wk)} style={{ flex: 1, minHeight: 48 }} />
            <Btn label="Out for season" onPress={() => save(null)} style={{ flex: 1, minHeight: 48 }} />
          </Row>
          {/* Sleeper (or your own override) says he's out, but you know he plays. */}
          {!available && (!!o || !!sleeperTag) && <Btn full label="Mark available" onPress={() => save(0)} style={{ minHeight: 48 }} />}
        </>
      )}
      {o && (
        <Btn
          kind="link"
          label="Clear override"
          style={{ alignSelf: 'center' }}
          onPress={() => {
            void setSettings({ injuries: injuries.filter(i => i.id !== id) })
            showToast('Override cleared')
          }}
        />
      )}
    </>
  )
}
