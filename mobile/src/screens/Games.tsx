// Games (pushed from the header's field icon): the NFL week, every game's score, quarter and clock
// and how many of your players are in it. A game opens its own page: the scoreboard, a field in
// perspective that plays back the play you tap (the latest by default: runs as arrows on the turf,
// passes and kicks as arcs, the ball-carrier's headshot where it ended), then Plays (the last 20, with the fantasy points each was worth in this league) and
// Scores (every player's points in the game). A live game is read again every ten seconds while
// its page is open.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Image as ExpoImage } from 'expo-image'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Image as SvgImage, Line, LinearGradient, Path, Polygon, Stop, Text as SvgText } from 'react-native-svg'
import { FIELD_W, fieldArt, fieldCamera, playDuration, playFrame, playLegs } from '@monte/core/fieldView'
import { downText, kickoffText, spotText, type NflGameView, type NflPlay, type NflScore, type NflWeekView } from '@monte/core/nflLive'
import type { Result } from '@monte/core/types'
import { monte } from '@/lib/monte'
import { useApp } from '@/lib/store'
import { useTrade } from '@/lib/trade'
import AppHeader from '@/ui/AppHeader'
import { Card, ErrorBox, Headshot, headshotUrl, Loading, Pills, Row, Screen, Seg, T, Tag } from '@/ui/kit'
import { font, nflColor, ring, useTheme } from '@/ui/theme'

const LIVE_MS = 10_000
const LIST_LIVE_MS = 20_000
const IDLE_MS = 60_000
const pts = (x: number) => x.toFixed(1)
const signed = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}`
/** "Q3 4:12" while it's on, "Final", or the kickoff. */
const statusText = (g: NflScore) => (g.state === 'pre' ? kickoffText(g.kickoff) : [g.period, g.clock].filter(Boolean).join(' '))

/** Calls `load` when the screen comes into view and then on an interval while it stays there; the
 *  pushed pages stay mounted, so a timer that outlived its screen would poll for nobody. */
function useFocusPoll(load: () => void, ms: number | null, key: string) {
  const latest = useRef(load)
  latest.current = load
  useFocusEffect(
    useCallback(() => {
      latest.current()
      if (ms == null) return
      const t = setInterval(() => latest.current(), ms)
      return () => clearInterval(t)
    }, [key, ms]), // eslint-disable-line react-hooks/exhaustive-deps
  )
}

/** An NFL team: its logo from Sleeper's CDN beside its abbreviation; the old colour badge only if the logo doesn't load. */
function TeamChip({ team, big }: { team: string; big?: boolean }) {
  const t = useTheme()
  const [bad, setBad] = useState(false)
  const size = big ? 44 : 30
  if (bad)
    return (
      <View style={{ minWidth: big ? 60 : 46, paddingHorizontal: big ? 12 : 8, paddingVertical: 3, borderRadius: 6, backgroundColor: nflColor(t, team), alignItems: 'center' }}>
        <Text style={{ fontFamily: font.sansBold, fontSize: big ? 16 : 13, color: '#fff' }}>{team}</Text>
      </View>
    )
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: big ? 8 : 8 }}>
      <ExpoImage source={`https://sleepercdn.com/images/team_logos/nfl/${team.toLowerCase()}.png`} style={{ width: size, height: size }} contentFit="contain" cachePolicy="disk" onError={() => setBad(true)} accessibilityLabel={team} />
      <Text style={{ fontFamily: font.cond, fontSize: big ? 24 : 18, letterSpacing: 0.4, color: t.ink, minWidth: big ? 0 : 38 }}>{team}</Text>
    </View>
  )
}

/** Timeouts left this half: three circles, filled for each one still in hand. */
function Timeouts({ left }: { left: number }) {
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`${left} timeout${left === 1 ? '' : 's'} left`}>
      {[0, 1, 2].map(i => (
        <View key={i} style={{ width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: t.ink2, backgroundColor: i < left ? t.ink2 : 'transparent' }} />
      ))}
    </View>
  )
}

export default function Games() {
  const t = useTheme()
  const { context } = useApp()
  const { byId } = useTrade()
  const me = context?.myRosterId ?? null
  const [week, setWeek] = useState<number | null>(null)
  const [res, setRes] = useState<Result<NflWeekView> | null>(null)
  const [pulling, setPulling] = useState(false)
  const v = res?.ok ? res.value : null
  const anyLive = !!v?.games.some(g => g.state === 'live')
  const soon = !!v?.games.some(g => g.state === 'pre' && g.kickoff - Date.now() < 15 * 60 * 1000)
  const load = () => monte.nflWeek(week ?? undefined).then(setRes)
  useFocusPoll(() => void load(), anyLive ? LIST_LIVE_MS : soon ? IDLE_MS : null, `${week}`)
  // Your players by NFL team, for "3 of yours" on a game.
  const mineByTeam = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of byId.values()) if (a.kind !== 'pick' && a.owner === me && a.team) m.set(a.team, (m.get(a.team) ?? 0) + 1)
    return m
  }, [byId, me])

  if (res && !res.ok && !v)
    return (
      <Screen>
        <ErrorBox message={res.error} onRetry={() => void load()} />
      </Screen>
    )
  if (!v || (week != null && v.week !== week)) return <Loading label="Reading the scores…" />
  const arrow = (label: string, d: number, title: string) => {
    const off = v.week + d < 1 || v.week + d > 18
    return (
      <Pressable
        onPress={() => setWeek(v.week + d)}
        disabled={off}
        accessibilityLabel={title}
        style={{ width: 44, height: 44, borderRadius: 6, backgroundColor: t.surf, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.4 : 1 }}
      >
        <Text style={{ fontFamily: font.sansBold, fontSize: 20, color: t.ink }}>{label}</Text>
      </Pressable>
    )
  }
  const pull = async () => {
    setPulling(true)
    await load()
    setPulling(false)
  }
  return (
    <Screen onRefresh={() => void pull()} refreshing={pulling} gap={10}>
      <Row gap={12}>
        {arrow('‹', -1, 'Earlier week')}
        <T v="bold" size={18} num style={{ minWidth: 84, textAlign: 'center' }}>
          Week {v.week}
        </T>
        {arrow('›', 1, 'Later week')}
        <View style={{ flex: 1 }} />
        {v.week !== v.currentWeek && (
          <T v="smallSemi" c="acc" onPress={() => setWeek(null)}>
            This week
          </T>
        )}
      </Row>
      {v.games.length === 0 && (
        <T c="mute" size={14}>
          No games this week.
        </T>
      )}
      {v.games.map(g => {
        const mine = (mineByTeam.get(g.home) ?? 0) + (mineByTeam.get(g.away) ?? 0)
        const lead = g.state === 'pre' ? '' : g.homeScore > g.awayScore ? g.home : g.awayScore > g.homeScore ? g.away : ''
        const side = (team: string, score: number, record: string, where: 'home' | 'away') => (
          <Row gap={10}>
            <TeamChip team={team} />
            <T v="small" c="mute" num style={{ flex: 1 }}>
              {record}
              {g.possession === team ? '   ●' : ''}
            </T>
            {g.state === 'live' && g.timeouts && <Timeouts left={g.timeouts[where]} />}
            {g.state !== 'pre' && (
              <T v="bold" size={20} num c={g.state === 'done' && lead && lead !== team ? 'mute' : 'ink'}>
                {score}
              </T>
            )}
          </Row>
        )
        return (
          <Card key={g.id} gap={8} style={g.state === 'live' ? ring(t, true) : undefined} onPress={() => router.navigate({ pathname: '/game', params: { id: g.id, title: `${g.away} @ ${g.home}` } })}>
            <Row style={{ justifyContent: 'space-between' }} gap={8}>
              <T v="smallSemi" num c={g.state === 'live' ? 'pos' : 'ink2'}>
                {g.state === 'live' ? '● ' : ''}
                {statusText(g)}
              </T>
              <T v="small" c="mute">
                {g.state === 'pre' ? [g.channel, g.line].filter(Boolean).join(' · ') : g.channel}
              </T>
            </Row>
            {side(g.away, g.awayScore, g.awayRecord, 'away')}
            {side(g.home, g.homeScore, g.homeRecord, 'home')}
            {!!(g.venue || g.weather) && (
              <T v="small" c="mute" lines={1}>
                {[g.venue, g.weather].filter(Boolean).join(' · ')}
              </T>
            )}
            {(!!g.situation || mine > 0) && (
              <Row style={{ justifyContent: 'space-between' }} gap={8}>
                <T v="small" c="mute" lines={1} style={{ flex: 1 }}>
                  {g.situation}
                </T>
                {mine > 0 && (
                  <T v="smallSemi" c="acc">
                    {mine} of yours
                  </T>
                )}
              </Row>
            )}
          </Card>
        )
      })}
    </Screen>
  )
}

export function Game() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>()
  return (
    <View style={{ flex: 1 }}>
      <AppHeader title={title || 'Game'} />
      {!!id && <GameBody key={id} id={id} />}
    </View>
  )
}

type Tab = 'plays' | 'scores'

function GameBody({ id }: { id: string }) {
  const t = useTheme()
  const { context, openPlayer } = useApp()
  const { teamName } = useTrade()
  const leagueId = context?.league.league_id ?? ''
  const me = context?.myRosterId ?? null
  const owner = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of context?.rosters ?? []) for (const pid of r.players) m.set(pid, r.roster_id)
    return m
  }, [context])
  const isMine = (pid: string) => me != null && owner.get(pid) === me
  const ownerLabel = (pid: string) => (owner.get(pid) == null ? '' : isMine(pid) ? 'You' : teamName(owner.get(pid)))

  const [res, setRes] = useState<Result<NflGameView> | null>(null)
  const [last, setLast] = useState<NflGameView | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('plays')
  const [who, setWho] = useState<'all' | 'mine' | 'rostered'>('all')
  const [pulling, setPulling] = useState(false)
  const load = () =>
    monte.nflGame(leagueId, id).then(r => {
      setRes(r)
      if (r.ok) setLast(r.value)
    })
  const state = last?.game.state
  useFocusPoll(() => void load(), state === 'done' ? null : state === 'live' ? LIVE_MS : IDLE_MS, `${leagueId}|${id}`)

  if (!last)
    return res && !res.ok ? (
      <Screen>
        <ErrorBox message={res.error} onRetry={() => void load()} />
      </Screen>
    ) : (
      <Loading label="Reading the game…" />
    )
  const { game: g, plays, players } = last
  // The field follows the latest play with a spot until one is tapped in the list.
  const shown = plays.find(p => p.id === picked) ?? plays.find(p => p.from != null) ?? null
  const list = players.filter(p => (who === 'mine' ? isMine(p.id) : who === 'rostered' ? owner.has(p.id) : true))
  const pull = async () => {
    setPulling(true)
    await load()
    setPulling(false)
  }
  return (
    <Screen onRefresh={() => void pull()} refreshing={pulling} gap={12}>
      <Scoreboard g={g} />
      {g.state === 'pre' ? (
        <T c="mute" size={14}>
          Kicks off {kickoffText(g.kickoff)}. The plays and scores show here once it starts.
        </T>
      ) : (
        <>
          <Field g={g} play={shown} following={!picked} onFollow={() => setPicked(null)} />
          <Seg
            fill
            value={tab}
            onChange={setTab}
            options={[
              { value: 'plays', label: g.state === 'live' ? 'Latest plays' : 'Last plays' },
              { value: 'scores', label: 'Fantasy scores' },
            ]}
          />
          {tab === 'plays' && (
            <>
              {plays.length === 0 && (
                <T c="mute" size={14}>
                  No plays yet.
                </T>
              )}
              {plays.map(p => (
                <PlayRow key={p.id} p={p} g={g} on={shown?.id === p.id} mine={isMine} onPick={p.from != null ? () => setPicked(p.id) : undefined} />
              ))}
              <T v="small" c="mute">
                Newest first, the last 20. Points are in this league's scoring; tap a play to draw it.
              </T>
            </>
          )}
          {tab === 'scores' && (
            <>
              <Pills
                small
                value={who}
                onChange={setWho}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'mine', label: 'Yours' },
                  { value: 'rostered', label: 'Rostered' },
                ]}
              />
              {list.length === 0 && (
                <T c="mute" size={14}>
                  {who === 'mine' ? 'None of yours in this game.' : who === 'rostered' ? 'Nobody rostered has played yet.' : 'No stats yet.'}
                </T>
              )}
              {list.map(p => (
                <Card key={p.id} pad={10} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12 }, isMine(p.id) ? ring(t, true) : null]} onPress={() => openPlayer(p.id, p.name)}>
                  <Headshot id={p.id} name={p.name} size={38} />
                  <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                    <Row gap={6}>
                      <T v="bold" lines={1} style={{ flexShrink: 1 }}>
                        {p.name}
                      </T>
                      <T v="small" c="mute">
                        {p.pos} · {p.team}
                      </T>
                    </Row>
                    <T v="small" c="mute" lines={1}>
                      {[ownerLabel(p.id), p.line].filter(Boolean).join(' · ')}
                    </T>
                  </View>
                  <T v="bold" size={18} num>
                    {pts(p.points)}
                  </T>
                </Card>
              ))}
            </>
          )}
        </>
      )}
      {res && !res.ok && (
        <T v="small" c="neg">
          Couldn't refresh just now: {res.error}
        </T>
      )}
    </Screen>
  )
}

function Scoreboard({ g }: { g: NflScore }) {
  const t = useTheme()
  const side = (team: string, score: number, record: string, right: boolean) => (
    <View style={{ flex: 1, alignItems: right ? 'flex-end' : 'flex-start', gap: 4 }}>
      <TeamChip team={team} big />
      <T v="num" size={48}>
        {g.state === 'pre' ? '–' : score}
      </T>
      {g.timeouts && <Timeouts left={g.timeouts[right ? 'home' : 'away']} />}
      <T v="small" c="mute" num>
        {record}
        {g.possession === team ? ' · ball' : ''}
      </T>
    </View>
  )
  const qs = Math.max(g.quarters.home.length, g.quarters.away.length)
  const cell = { width: 30, textAlign: 'center' as const }
  return (
    <Card gap={12} style={{ backgroundColor: t.card }}>
      <Row gap={8} style={{ alignItems: 'flex-start' }}>
        {side(g.away, g.awayScore, g.awayRecord, false)}
        <View style={{ alignItems: 'center', gap: 2, paddingTop: 4, maxWidth: 150 }}>
          <T v="bold" size={17} num c={g.state === 'live' ? 'pos' : 'ink'} style={{ textAlign: 'center' }}>
            {statusText(g)}
          </T>
          {!!g.situation && (
            <T v="small" style={{ textAlign: 'center' }}>
              {g.situation}
            </T>
          )}
          {g.redZone && <Tag label="Red zone" tone="bad" />}
          <T v="small" c="mute" style={{ textAlign: 'center' }}>
            {[g.channel, g.line].filter(Boolean).join(' · ')}
          </T>
        </View>
        {side(g.home, g.homeScore, g.homeRecord, true)}
      </Row>
      {qs > 0 && (
        <View style={{ alignSelf: 'center', gap: 2 }}>
          <Row gap={4}>
            <View style={{ width: 44 }} />
            {Array.from({ length: qs }, (_, i) => (
              <T key={i} v="small" c="mute" style={cell}>
                {i < 4 ? `Q${i + 1}` : 'OT'}
              </T>
            ))}
          </Row>
          {(['away', 'home'] as const).map(k => (
            <Row key={k} gap={4}>
              <T v="smallSemi" style={{ width: 44 }}>
                {g[k]}
              </T>
              {g.quarters[k].map((x, i) => (
                <T key={i} v="small" c="ink2" num style={cell}>
                  {x}
                </T>
              ))}
            </Row>
          ))}
        </View>
      )}
    </Card>
  )
}

const CAM = fieldCamera(1200)
const ART = fieldArt(CAM)
const TURF = {
  dark: { a: '#1d3a29', b: '#234430', line: 'rgba(255,255,255,0.3)', minor: 'rgba(255,255,255,0.13)', num: 'rgba(255,255,255,0.3)' },
  light: { a: '#4c8a57', b: '#55955f', line: 'rgba(255,255,255,0.75)', minor: 'rgba(255,255,255,0.4)', num: 'rgba(255,255,255,0.7)' },
}

/** 0 to 1 over `ms` from the moment `key` changes: the clock a play is drawn against. */
function useProgress(key: string, ms: number): number {
  const [t, setT] = useState(1)
  useEffect(() => {
    if (!ms) return setT(1)
    let raf = 0
    const t0 = Date.now()
    setT(0)
    const tick = () => {
      const x = Math.min(1, (Date.now() - t0) / ms)
      setT(x)
      if (x < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [key, ms])
  return t
}

/** The turf, drawn once per matchup: bands, yard lines, numbers, the end zones in team colours and the posts. */
const Turf = memo(function Turf({ home, away }: { home: string; away: string }) {
  const t = useTheme()
  const c = t.dark ? TURF.dark : TURF.light
  return (
    <>
      <Defs>
        <LinearGradient id="turf-light" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#000" stopOpacity={t.dark ? 0.38 : 0.22} />
          <Stop offset="0.55" stopColor="#000" stopOpacity={0} />
          <Stop offset="1" stopColor="#fff" stopOpacity={0.06} />
        </LinearGradient>
      </Defs>
      {ART.bands.map((b, i) => (
        <Polygon key={i} points={b.points} fill={b.kind === 'a' ? c.a : b.kind === 'b' ? c.b : nflColor(t, b.kind === 'home' ? home : away)} />
      ))}
      {ART.lines.map((l, i) => (
        <Line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={l.major ? c.line : c.minor} strokeWidth={l.major ? 3 : 2} />
      ))}
      {ART.numbers.map((n, i) => (
        <G key={i} transform={n.matrix}>
          <G transform="scale(0.1)">
            <SvgText fontSize={46} fontWeight="700" fontFamily={font.sansBold} fill={c.num} textAnchor="middle">
              {n.text}
            </SvgText>
          </G>
        </G>
      ))}
      {ART.zones.map(z => (
        <G key={z.side} transform={z.matrix}>
          <G transform={`scale(0.1) rotate(${z.side === 'away' ? -90 : 90})`}>
            <SvgText y={24} fontSize={70} fontWeight="700" fontFamily={font.sansBold} fill="rgba(255,255,255,0.92)" textAnchor="middle">
              {z.side === 'home' ? home : away}
            </SvgText>
          </G>
        </G>
      ))}
      <Polygon points={ART.outline} fill="url(#turf-light)" />
      {ART.posts.map((l, i) => (
        <Line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="#f0cf4a" strokeWidth={5} strokeLinecap="round" />
      ))}
    </>
  )
})

/** A player standing on the field: his headshot in a ring on a short pin, with a shadow at his feet. */
function Marker({ at, who, tone, size = 1, dim }: { at: { x: number; y: number; scale: number }; who: { id: string; name: string }; tone: string; size?: number; dim?: boolean }) {
  const t = useTheme()
  // bigger than on a desktop: the whole field is a phone's width
  const r = Math.max(58, Math.min(80, at.scale * 7.5)) * size
  const cy = at.y - r * 1.5
  /** the marker's own units: its face is a circle of this radius, whatever size it is drawn at */
  const U = 100
  const k = r / U
  const clip = `face-${who.id}`
  // Initials only when there is no picture: under a cut-out portrait they showed around the head.
  const [bad, setBad] = useState(false)
  useEffect(() => {
    let on = true
    setBad(false)
    void ExpoImage.prefetch(headshotUrl(who.id)).then(ok => on && !ok && setBad(true), () => on && setBad(true))
    return () => {
      on = false
    }
  }, [who.id])
  const initials = who.name
    .split(/\s+/)
    .map(w => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  return (
    // Drawn once at a fixed size around its own origin (the centre of the face), then moved and
    // scaled as one group. With the clip's circle given in field coordinates it was redrawn every
    // frame of a play and lagged the portrait, so the face slid out of its ring.
    <G opacity={dim ? 0.55 : 1} transform={`translate(${at.x} ${cy}) scale(${k})`}>
      <Ellipse cx={0} cy={(at.y - cy) / k} rx={U * 0.62} ry={U * 0.2} fill="rgba(0,0,0,0.4)" />
      <Line x1={0} y1={(at.y - cy) / k} x2={0} y2={U} stroke={tone} strokeWidth={5 / k} />
      <Defs>
        <ClipPath id={clip}>
          <Circle cx={0} cy={0} r={U} />
        </ClipPath>
      </Defs>
      <Circle cx={0} cy={0} r={U} fill={t.surf2} />
      {bad && (
        <SvgText x={0} y={U * 0.25} fontSize={U * 0.7} fontWeight="700" fontFamily={font.sansBold} fill={t.ink2} textAnchor="middle">
          {initials}
        </SvgText>
      )}
      <SvgImage href={{ uri: headshotUrl(who.id) }} x={-U} y={-U} width={U * 2} height={U * 2} preserveAspectRatio="xMidYMin slice" clipPath={`url(#${clip})`} />
      <Circle cx={0} cy={0} r={U} fill="none" stroke={tone} strokeWidth={6 / k} />
    </G>
  )
}

/** The field as a broadcast camera sees it, away end zone on the left, with the shown play drawn as
 *  it happened: the line of scrimmage and the line to gain, a run as an arrow on the turf, a pass or
 *  kick as an arc with the ball in flight, and whoever ended up with the ball standing where it ended. */
function Field({ g, play, following, onFollow }: { g: NflScore; play: NflPlay | null; following: boolean; onFollow: () => void }) {
  const t = useTheme()
  const [replay, setReplay] = useState(0)
  const legs = useMemo(() => (play ? playLegs(play, g.home) : []), [play?.id, g.home]) // eslint-disable-line react-hooks/exhaustive-deps
  const raw = useProgress(`${play?.id ?? ''}|${replay}`, playDuration(legs))
  // eased, so a run slows into the tackle
  const u = 1 - (1 - raw) * (1 - raw)
  const from = play?.from ?? null
  const to = play?.to ?? from
  // The offence drives away from its own goal line: the away team towards 100.
  const dir = play?.team === g.home ? -1 : 1
  const gain = from != null && play?.down && play.distance != null ? from + dir * play.distance : null
  const tone = !play
    ? t.ink2
    : play.scoring
    ? t.acc
    : /intercept|fumble|sack/.test(play.type)
    ? t.neg
    : /incomplete/.test(play.type)
    ? t.mute
    : from == null || to == null || from === to || /kick|punt|field_goal|extra_point/.test(play.type)
    ? t.ink
    : (to - from) * dir > 0
    ? t.pos
    : t.neg
  const frame = from != null ? playFrame(CAM, legs, u, [from, FIELD_W / 2, 0]) : null
  const across = (x: number) => ({ x1: CAM.pt(x, 0)[0], y1: CAM.pt(x, 0)[1], x2: CAM.pt(x, FIELD_W)[0], y2: CAM.pt(x, FIELD_W)[1] })
  const cap = play ? [play.period, play.clock, downText(play), from != null ? `at ${spotText(from, g.home, g.away)}` : ''].filter(Boolean).join(' · ') : ''
  return (
    <View style={{ gap: 8 }}>
      {/* bled to the screen's edges: the field wants every pixel of width a phone has */}
      <View style={{ marginHorizontal: -16, backgroundColor: t.card }}>
        <Svg viewBox={`0 0 ${CAM.width} ${CAM.height}`} style={{ width: '100%', aspectRatio: CAM.width / CAM.height }}>
          <Turf home={g.home} away={g.away} />
          {play && frame && from != null && (
            <>
              {gain != null && gain > 0 && gain < 100 && <Line {...across(gain)} stroke="#ffd23f" strokeWidth={6} opacity={0.95} />}
              <Line {...across(from)} stroke="#5aa9ff" strokeWidth={6} opacity={0.95} />
              {frame.ribbons.map((pts, i) => (
                <Polygon key={`r${i}`} points={pts} fill={tone} fillOpacity={0.9} stroke="rgba(0,0,0,0.45)" strokeWidth={2} strokeLinejoin="round" />
              ))}
              {frame.arcs.map((a, i) => (
                <G key={`a${i}`}>
                  <Path d={a.shadow} fill="none" stroke="rgba(0,0,0,0.4)" strokeWidth={6} strokeDasharray="3 12" strokeLinecap="round" />
                  <Path d={a.d} fill="none" stroke={tone} strokeWidth={12} opacity={0.35} strokeLinecap="round" />
                  <Path d={a.d} fill="none" stroke={tone} strokeWidth={6} strokeLinecap="round" />
                </G>
              ))}
              {play.passer && <Marker at={frame.origin} who={play.passer} tone={t.ink2} size={0.72} />}
              {play.actor && <Marker at={frame.tip} who={play.actor} tone={tone} dim={!frame.held} />}
              {frame.ball && (
                <>
                  <Ellipse cx={frame.ball.shadowX} cy={frame.ball.shadowY} rx={frame.ball.r * 1.8} ry={frame.ball.r * 0.7} fill="rgba(0,0,0,0.4)" />
                  <Ellipse cx={frame.ball.x} cy={frame.ball.y} rx={frame.ball.r * 2.4} ry={frame.ball.r * 1.6} fill="#8b4a22" stroke="#fff" strokeWidth={2.5} />
                </>
              )}
            </>
          )}
        </Svg>
      </View>
      <Row gap={12} style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1, gap: 2 }}>
          {play ? (
            <>
              <T v="small" c="mute" num>
                {cap}
              </T>
              <T v="semi" size={15}>
                {play.short || play.text}
              </T>
            </>
          ) : (
            <T c="mute" size={14}>
              No play to draw yet.
            </T>
          )}
        </View>
        {!!play && (
          <T v="smallSemi" c="acc" onPress={() => setReplay(n => n + 1)}>
            Replay
          </T>
        )}
        {!following && (
          <T v="smallSemi" c="acc" onPress={onFollow}>
            {g.state === 'live' ? 'Follow live' : 'Latest'}
          </T>
        )}
      </Row>
    </View>
  )
}

function PlayRow({ p, g, on, mine, onPick }: { p: NflPlay; g: NflScore; on: boolean; mine: (id: string) => boolean; onPick?: () => void }) {
  const t = useTheme()
  const where = [downText(p), p.from != null ? spotText(p.from, g.home, g.away) : ''].filter(Boolean).join(' at ')
  const body = (
    <>
      <Row gap={8}>
        <T v="small" c="mute" num>
          {p.period} {p.clock}
        </T>
        {!!p.team && (
          <View style={{ paddingHorizontal: 7, paddingVertical: 1, borderRadius: 4, backgroundColor: nflColor(t, p.team) }}>
            <Text style={{ fontFamily: font.sansBold, fontSize: 11, color: '#fff' }}>{p.team}</Text>
          </View>
        )}
        <T v="small" c="mute" num lines={1} style={{ flex: 1 }}>
          {where}
        </T>
        {p.scoring && p.awayScore != null && p.homeScore != null && (
          <T v="smallSemi" c="acc" num>
            {g.away} {p.awayScore} · {g.home} {p.homeScore}
          </T>
        )}
      </Row>
      <T size={15} v={p.scoring ? 'bold' : 'body'} c={p.team ? 'ink' : 'ink2'} style={{ lineHeight: 21 }}>
        {p.text}
      </T>
      {p.players.length > 0 && (
        <Row gap={6} wrap>
          {p.players.map(x => (
            <View key={x.id} style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4, backgroundColor: mine(x.id) ? t.accTint : t.surf2 }}>
              <Text style={{ fontFamily: font.sansSemi, fontSize: 13, color: mine(x.id) ? t.acc : t.ink2, fontVariant: ['tabular-nums'] }}>
                {x.name} {signed(x.points)}
              </Text>
            </View>
          ))}
        </Row>
      )}
    </>
  )
  return onPick ? (
    <Card gap={6} pad={12} onPress={onPick} style={on ? ring(t, true) : undefined}>
      {body}
    </Card>
  ) : (
    <View style={{ gap: 4, paddingHorizontal: 12 }}>{body}</View>
  )
}
