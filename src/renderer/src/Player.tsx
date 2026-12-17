// Player (pushed from anywhere a player shows): a profile band (NFL-colour headshot, name, chips,
// a six-cell bio) over three tabs. Overview: Value (sheet against market, usage against projection),
// his latest headline, then Trade (who has him, the one action, who pays, a deal Monte found) beside
// Injury (the override every model uses). Stats: his NFL team's season (opponent, bye, points or
// date each week) and a season's games, points and finish heat-coloured within each column. News:
// what the outlets Sleeper follows have written about him lately.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import Claim from './Claim'
import { gameTable } from '@shared/gameLog'
import { lastName } from '@shared/names'
import type { MarketTrade } from '@shared/marketTrades'
import { shortDate } from '@shared/nflSchedule'
import { newsAge, type NewsItem } from '@shared/playerNews'
import { injuryLabel, isAvailableOverride, isCurrentInjury } from '@shared/injuries'
import { tepBoardFor, boardRankFor, boardRankLabel, type GameLog, type ManualInjury, type PlayerInfo, type Result } from '@shared/types'
import { useApp } from './store'
import { PlayerNoteCard } from './Notes'
import { marketTag, mineOf, useAddToTrade, useTrade, verdictText } from './tradeModel'
import { Btn, ErrorBox, headshotUrl, heroGrad, Link, Loading, nflColor, num, Pills, RING_SOFT, Stepper, StatTile, Tag, useHeat } from './ui'

type Usage = { usagePPG: number | null; sleeperPPG: number | null; delta: number | null }
type Tab = 'overview' | 'stats' | 'news'
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'overview', label: 'Overview' },
  { value: 'stats', label: 'Stats' },
  { value: 'news', label: 'News' },
]
/** A headline this recent is worth a line on Overview. */
const FRESH_NEWS_MS = 7 * 24 * 3600 * 1000
const n1 = (x: number | null | undefined) => (x == null ? '—' : x.toFixed(1))
const sgn1 = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}`
const initialsOf = (name: string) =>
  name
    .replace(/\s+(Jr|Sr|II|III|IV|V)\.?$/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i, a) => (i === 0 || i === a.length - 1 ? w[0] : ''))
    .join('')
    .toUpperCase()

export default function Player({ id, fallbackName }: { id: string; fallbackName: string }) {
  const { context, pw, settings } = useApp()
  const { byId, me, teamName, d } = useTrade()
  const [info, setInfo] = useState<Result<PlayerInfo> | null>(null)
  const [news, setNews] = useState<Result<NewsItem[]> | null>(null)
  const [tab, setTab] = useState<Tab>('overview')
  const [shot, setShot] = useState(true)
  useEffect(() => {
    let live = true
    void window.monte.playerInfo(id).then(r => live && setInfo(r))
    void window.monte.playerNews(id).then(r => live && setNews(r))
    return () => {
      live = false
    }
  }, [id])
  const refreshNews = () => {
    setNews(null)
    void window.monte.playerNews(id, true).then(setNews)
  }

  const p = info?.ok ? info.value : null
  const asset = byId.get(id)
  const owner = asset?.owner ?? context?.rosters.find(r => r.players.includes(id))?.roster_id ?? null
  const name = p?.name ?? asset?.name ?? fallbackName
  const pos = p?.pos ?? asset?.pos ?? ''
  const nfl = p?.team ?? asset?.team ?? ''
  const bio: Array<[string, string]> = [
    ['Age', String(p?.age ?? asset?.age ?? '–')],
    ['Experience', p?.yearsExp == null ? '–' : p.yearsExp === 0 ? 'Rookie' : `${p.yearsExp} yr${p.yearsExp === 1 ? '' : 's'}`],
    ['Height', p?.height ? `${Math.floor(p.height / 12)}'${p.height % 12}"` : '–'],
    ['Weight', p?.weight ? `${p.weight} lb` : '–'],
    ['College', p?.college ?? '–'],
    ['Owner', owner == null ? 'Free agent' : owner === me ? 'You' : teamName(owner)],
  ]
  const usage = pw.result?.rows.find(r => r.player_id === id)
  // The sheet's rank, on the board that matches the league (or the one Settings picks).
  const board = boardRankFor(p?.board, tepBoardFor(settings?.rankBoard, context?.league.tePremium ?? 0))
  const boardText = p?.board ? boardRankLabel(board, pos) ?? 'Not on the board' : null
  // What keeps him out, for the chip: your override first, else Sleeper's tag.
  const override = (settings.injuries ?? []).find(i => i.id === id && isCurrentInjury(i, context?.league.season))
  const hurt = override ? (isAvailableOverride(override) ? '' : injuryLabel(override)) : p?.injury ?? ''
  const latest = news?.ok ? news.value[0] : undefined

  return (
    <div className="page stack" style={{ gap: 20 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '230px minmax(0,1fr)', borderRadius: 6, overflow: 'hidden', background: 'var(--card)' }}>
        <div style={{ position: 'relative', minHeight: 200, background: heroGrad(nflColor(nfl)), display: 'flex', alignItems: 'flex-end', justifyContent: 'center', overflow: 'hidden' }}>
          <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 64, fontWeight: 700, opacity: 0.18 }}>{initialsOf(name)}</span>
          {shot && /^\d+$/.test(id) && (
            <img
              src={headshotUrl(id, true)}
              alt=""
              onError={() => setShot(false)}
              style={{ position: 'relative', height: 190, width: 'auto', objectFit: 'contain', filter: 'drop-shadow(0 10px 20px rgba(0,0,0,.35))' }}
            />
          )}
        </div>
        <div style={{ padding: '22px 26px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 14, minWidth: 0 }}>
          <div style={{ fontSize: 32, fontWeight: 700, lineHeight: 1.05, letterSpacing: '-.02em', textWrap: 'balance' }}>{name}</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {!!nfl && <span style={{ padding: '3px 10px', borderRadius: 6, background: nflColor(nfl), color: '#fff', fontWeight: 700, fontSize: 13 }}>{nfl}</span>}
            <span style={{ fontWeight: 700 }}>{pos}</span>
            {boardText && (
              <span className="num" style={{ padding: '3px 10px', borderRadius: 6, fontWeight: 700, fontSize: 13, background: board ? 'var(--acc)' : 'var(--surf2)', color: board ? 'var(--acc-ink)' : 'var(--mute)' }}>
                {boardText}
              </span>
            )}
            {!!hurt && <Tag label={hurt} tone="warn" />}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '12px 16px' }}>
            {bio.map(([k, v]) => (
              <div key={k} className="stack" style={{ gap: 1, minWidth: 0 }}>
                <span className="label">{k}</span>
                <span className="trunc" style={{ fontSize: 16, fontWeight: 700 }} title={v}>
                  {v}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Pills value={tab} onChange={setTab} options={TABS} />

      {tab === 'overview' && (
        <div className="stack" style={{ gap: 20 }}>
          <Section title="Value">
            <ValueTab id={id} usage={usage} ranks={d?.ranks[id]} />
          </Section>
          <PlayerNoteCard id={id} name={name} pos={pos} team={nfl} />
          {latest && Date.now() - latest.published < FRESH_NEWS_MS && (
            <button className="gcard" onClick={() => setTab('news')} title="All his news" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2, padding: '12px 16px', borderRadius: 6 }}>
              <span className="small mute">Latest news · {newsAge(latest.published)}</span>
              <span style={{ fontWeight: 600, textAlign: 'left' }}>{latest.title}</span>
            </button>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(280px, 2fr)', gap: 16, alignItems: 'start' }}>
            <TradeTab id={id} name={name} owner={owner} />
            <InjuryTab id={id} name={name} pos={pos} team={nfl} sleeperTag={p?.injury ?? ''} />
          </div>
        </div>
      )}
      {tab === 'stats' &&
        (info == null ? (
          <Loading label="Reading his games…" />
        ) : !info.ok ? (
          <ErrorBox message={info.error} />
        ) : (
          <>
            {info.value.schedule && <NflSchedule p={info.value} />}
            <StatsTab key={info.value.id} p={info.value} />
          </>
        ))}
      {tab === 'news' && <NewsTab news={news} name={name} onRefresh={refreshNews} />}
    </div>
  )
}

/** His feed, newest first: who wrote it and when, the headline, what happened, and the outlet's read. */
function NewsTab({ news, name, onRefresh }: { news: Result<NewsItem[]> | null; name: string; onRefresh: () => void }) {
  if (news == null) return <Loading label="Reading his news…" />
  if (!news.ok) return <ErrorBox message={news.error} onRetry={onRefresh} />
  return (
    <section className="stack" style={{ gap: 12, minWidth: 0, maxWidth: 860 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <span className="small mute">From Sleeper's news feed, newest first.</span>
        <Link label="Refresh" onClick={onRefresh} />
      </div>
      {news.value.length === 0 && <div className="mute">Nothing in Sleeper's feed about {name} lately.</div>}
      {news.value.map(n => (
        <article key={n.id} className="stack" style={{ gap: 8, padding: '16px 18px', borderRadius: 6, background: 'var(--surf)' }}>
          <span className="small mute">{[n.source, newsAge(n.published)].filter(Boolean).join(' · ')}</span>
          <span style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.3, textWrap: 'pretty' }}>{n.title}</span>
          {n.body && <span style={{ lineHeight: 1.5 }}>{n.body}</span>}
          {n.analysis && (
            <span className="sub" style={{ fontSize: 14, lineHeight: 1.5, paddingLeft: 12, borderLeft: '2px solid var(--surf2)' }}>
              {n.analysis}
            </span>
          )}
          {n.url && (
            <a href={n.url} target="_blank" rel="noreferrer" className="small" style={{ alignSelf: 'flex-start', color: 'var(--acc)', fontWeight: 600, textDecoration: 'none' }}>
              Read at {n.source || 'the source'} ↗
            </a>
          )}
        </article>
      ))}
    </section>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="stack" style={{ gap: 12, minWidth: 0 }}>
      <span className="title-l">{title}</span>
      {children}
    </section>
  )
}

function ValueTab({ id, usage, ranks }: { id: string; usage: Usage | undefined; ranks?: { sheetRank: number | null; marketRank: number | null } }) {
  const { byId, me } = useTrade()
  const a = byId.get(id)
  const head = (text: string) => <div style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.3, textWrap: 'pretty' }}>{text}</div>
  if (!a)
    return (
      <>
        {head("Not in the trade pool: he isn't on a roster in this league, or not on the sheet.")}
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
      {head(line)}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <StatTile k="Sheet value" v={num(mine)} size={26} sub={ranks?.sheetRank ? `#${ranks.sheetRank} overall` : undefined} />
        <StatTile
          k="Market"
          v={a.market == null ? '—' : num(a.val)}
          size={26}
          color={tag.tone === 'acc' ? 'var(--acc)' : tag.tone === 'pos' ? 'var(--pos)' : undefined}
          sub={ranks?.marketRank ? `#${Math.round(ranks.marketRank)} overall` : undefined}
        />
        {usage && <UsageCard usage={usage} />}
      </div>
    </>
  )
}

function UsageCard({ usage }: { usage: Usage }) {
  const gap = usage.delta
  return (
    <div style={{ padding: 18, borderRadius: 6, background: 'var(--surf)', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span className="small mute">Usage vs projection</span>
      <span className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span className="num" style={{ fontSize: 20, fontWeight: 700 }}>
          {n1(usage.usagePPG)} → {n1(usage.sleeperPPG)} PPG
        </span>
        {gap != null && (
          <span className="num" style={{ fontWeight: 700, color: gap > 0 ? 'var(--pos)' : 'var(--neg)' }}>
            {sgn1(gap)}
          </span>
        )}
      </span>
      {gap != null && <span className="sub" style={{ fontSize: 14 }}>{gap > 0 ? 'His role earns more than Sleeper projects: room to grow.' : "He's scoring past his role: running hot."}</span>}
    </div>
  )
}

/** His team's regular season, a chip a week: played weeks show his PPR points, the rest the date. */
function NflSchedule({ p }: { p: PlayerInfo }) {
  const s = p.schedule!
  const pts = new Map(p.season === s.season ? p.games.map(g => [g.week, g.stats.pts_ppr ?? 0]) : [])
  const next = s.weeks.find(w => w.state === 'pre' || w.state === 'live')?.week
  return (
    <section className="stack" style={{ gap: 12, minWidth: 0 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span className="title-l">
          {s.season} schedule: {p.team}
        </span>
        <span className="small mute">PPR points once played</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 6 }}>
        {s.weeks.map(w => {
          const bye = w.state === 'bye'
          const played = pts.get(w.week)
          const sub = bye ? '' : w.state === 'live' ? 'Live' : w.state === 'done' ? (played == null ? 'DNP' : `${played.toFixed(1)} pts`) : shortDate(w.date)
          return (
            <div
              key={w.week}
              className="stack"
              style={{
                gap: 1,
                padding: '8px 10px',
                borderRadius: 6,
                background: bye ? 'transparent' : w.week === next ? 'var(--surf2)' : 'var(--surf)',
                boxShadow: bye ? 'inset 0 0 0 1px var(--surf2)' : w.week === next ? RING_SOFT : undefined,
              }}
            >
              <span className="label">W{w.week}</span>
              <span style={{ fontWeight: 700, color: bye ? 'var(--mute)' : 'var(--ink)' }}>{bye ? 'BYE' : `${w.away ? '@' : 'vs'} ${w.opp}`}</span>
              <span className="small num" style={{ color: w.state === 'live' ? 'var(--pos)' : 'var(--mute)', minHeight: 18 }}>
                {sub}
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function StatsTab({ p }: { p: PlayerInfo }) {
  const { heat } = useHeat()
  // The season playerInfo sent comes with its games; any other is fetched when its pill is picked.
  const [season, setSeason] = useState(p.season)
  const [logs, setLogs] = useState<Record<string, Result<GameLog[]>>>({ [p.season]: { ok: true, value: p.games } })
  useEffect(() => {
    if (logs[season]) return
    let live = true
    void window.monte.playerGames(p.id, season).then(r => live && setLogs(m => ({ ...m, [season]: r })))
    return () => {
      live = false
    }
  }, [p.id, season]) // eslint-disable-line react-hooks/exhaustive-deps
  const log = logs[season]
  const tb = gameTable(p.pos, log?.ok ? log.value : [])
  const cell = (bg: string, fg: string, fw: number, v: string | number, key: string) => (
    <span key={key} style={{ height: 42, borderRadius: 6, background: bg, color: fg, display: 'grid', placeItems: 'center', fontSize: 15, fontWeight: fw }}>
      {v}
    </span>
  )
  const head = (h: string, key: string, extra?: CSSProperties) => (
    <span key={key} style={{ height: 18, fontSize: 12, fontWeight: 600, letterSpacing: '.06em', color: 'var(--mute)', textAlign: 'center', whiteSpace: 'nowrap', ...extra }}>
      {h}
    </span>
  )
  // WK and OPP stay put; the stat columns scroll sideways when they outgrow the page.
  const grid = (cols: string) => ({ display: 'grid', gridTemplateColumns: cols, gap: 6, alignItems: 'center' }) as const
  return (
    <section className="stack" style={{ gap: 12, minWidth: 0 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span className="title-l">Stats: {season} by week</span>
        <span className="small mute">{p.pos} · PPR</span>
      </div>
      {p.seasons.length > 1 && <Pills value={season} onChange={setSeason} options={p.seasons.map(s => ({ value: s, label: s }))} />}
      {log == null ? (
        <Loading label={`Reading his ${season} games…`} />
      ) : !log.ok ? (
        <ErrorBox message={log.error} onRetry={() => setLogs(({ [season]: _, ...m }) => m)} />
      ) : tb.rows.length === 0 ? (
        <div className="mute">{season === p.seasons[0] ? 'No games yet this season.' : `No games in ${season}.`}</div>
      ) : (
        <div className="num" style={{ display: 'flex', gap: 6, minWidth: 0 }}>
          <div style={grid('40px 56px')}>
            {head('', 'g0')}
            {head('', 'g1')}
            {head('WK', 'wk')}
            {head('OPP', 'opp')}
            {tb.rows.flatMap((r, i) => [cell('transparent', 'var(--mute)', 600, r.week, `w${i}`), cell('transparent', 'var(--ink2)', 500, r.opp, `o${i}`)])}
            {cell('transparent', 'var(--mute)', 700, 'AVG', 'avg')}
            <span />
          </div>
          <div style={{ ...grid(`repeat(${tb.cols.length}, minmax(52px, 1fr))`), flex: 1, minWidth: 0, overflowX: 'auto', paddingBottom: 4 }}>
            {tb.groups.map((g, i) =>
              head(g.label.toUpperCase(), `g${i}`, { gridColumn: `span ${g.span}`, borderBottom: '1px solid var(--surf2)', fontSize: 11 }),
            )}
            {tb.cols.map((h, j) => head(h, `h${j}`))}
            {tb.rows.flatMap((r, i) =>
              r.cells.map((c, j) => {
                const h = c.heat == null ? { bg: 'var(--surf)', fg: c.text === '–' ? 'var(--mute)' : 'var(--ink)' } : heat(c.heat)
                return cell(h.bg, h.fg, j === 0 ? 700 : 600, c.text, `${i}:${j}`)
              }),
            )}
            {tb.avg.map((x, j) => cell('var(--surf)', 'var(--ink)', 700, x, `a${j}`))}
          </div>
        </div>
      )}
      <div className="small mute">
        Coloured cells rank his weeks by points and finish: brighter is better. RK is his PPR finish at {p.pos} that week; SNP% his share of offensive snaps; FL fumbles lost.
      </div>
    </section>
  )
}

function TradeTab({ id, name, owner }: { id: string; name: string; owner: number | null }) {
  const { context, go, setTrade, scoutLeft, onBlock, setBlock, guest, showToast, refreshLeague, settingsSaved } = useApp()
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
    const r = await window.monte.moveTaxi({ leagueId: context.league.league_id, rosterId: x.me, playerId: id, to: taxiTo })
    setTaxiBusy(false)
    if (!r.ok) {
      showToast(r.error)
      if (r.needsConnect) settingsSaved(await window.monte.getSettings())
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
    void window.monte.marketTrades(id, superflex).then(r => live && r.ok && setMarket(r.value))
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
    <div className="stack" style={{ gap: 12, padding: '20px 22px 22px', borderRadius: 6, background: 'var(--card)' }}>
      <span className="label">Trade</span>
      <div style={{ fontSize: 17, fontWeight: 600, lineHeight: 1.35, textWrap: 'pretty' }}>{line}</div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {yours && !guest && <Btn label={blockBusy ? 'Telling Sleeper…' : blocked ? 'Take off the trade block' : 'Put on the trade block'} disabled={blockBusy} onClick={toggleBlock} style={{ order: 1 }} />}
        {taxiTo && !guest && <Btn label={taxiLabel} disabled={taxiBusy} onClick={moveTaxi} style={{ order: 2 }} />}
        {owner != null && a ? (
          <Btn kind="primary" label={yours ? 'Offer him in a trade' : `Trade for ${last}`} onClick={() => add(a.id, owner, a.name)} />
        ) : owner == null && context ? (
          <Claim id={id} name={name} />
        ) : null}
      </div>
      {yours && a && (buyers.length > 0 || scoutLeft > 0) && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="small" style={{ fontWeight: 700 }}>
            Who pays most for him here
          </span>
          {buyers.map(b => (
            <button
              key={b.rid}
              className="gcard"
              title={`Start a trade with ${b.name}`}
              onClick={() => {
                setTrade(() => ({ partner: b.rid, give: [a.id], get: [] }))
                go('trade')
              }}
              style={{ padding: '10px 14px', borderRadius: 6, flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
            >
              <span style={{ fontWeight: 700 }}>
                {b.name} <span style={{ color: 'var(--pos)' }}>+{Math.round((b.mult - 1) * 100)}%</span>
              </span>
              {b.why.map(w => (
                <span key={w} className="small mute" style={{ textAlign: 'left' }}>
                  {w}
                </span>
              ))}
            </button>
          ))}
          {scoutLeft > 0 && <span className="small mute">Still reading how {scoutLeft} league-mate{scoutLeft === 1 ? ' trades' : 's trade'} elsewhere…</span>}
        </div>
      )}
      {market.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="small" style={{ fontWeight: 700 }}>
            Around the market
          </span>
          {market.slice(0, 4).map((m, i) => (
            <div key={i} className="stack" style={{ gap: 1 }}>
              <span className="small mute">{new Date(`${m.date}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })} · implies {num(m.implied)}</span>
              <span className="small">
                {m.with.join(' + ')} <span className="mute">for</span> {m.for.join(' + ')}
              </span>
            </div>
          ))}
          <span className="small mute">Real trades from FantasyCalc’s feed, with the value each implies for him on its scale.</span>
        </div>
      )}
      {deal && v && (
        <button
          onClick={() => {
            x.loadDeal(deal)
            go('trade')
          }}
          className="gcard"
          style={{ padding: 16, borderRadius: 6, flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
        >
          <span className="small mute">Monte found a deal{yours ? '' : ` with ${x.teamName(deal.partner)}`}</span>
          <span style={{ fontSize: 17, fontWeight: 600 }}>
            Give {deal.give.map(g => (g.kind === 'pick' && g.slot ? g.slot : g.name)).join(', ')}. Get {deal.get.map(g => g.name).join(' + ')}.
          </span>
          <span style={{ fontSize: 14, fontWeight: 700, color: `var(--${v.tone})` }}>{v.label}</span>
        </button>
      )}
    </div>
  )
}

function InjuryTab({ id, name, pos, team, sleeperTag }: { id: string; name: string; pos: string; team: string; sleeperTag: string }) {
  const { settings, setSettings, context, showToast } = useApp()
  const injuries = settings.injuries ?? []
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
  const status = o ? `${injuryLabel(o)} (your override)` : sleeperTag ? `${sleeperTag}, per Sleeper` : 'Healthy'
  // A healthy player gets a link rather than a return-week stepper he doesn't need.
  const [editing, setEditing] = useState(false)
  const showControls = !!o || !!sleeperTag || editing
  return (
    <div className="stack" style={{ gap: 12, padding: '20px 22px 22px', borderRadius: 6, background: 'var(--card)' }}>
      <div className="stack" style={{ gap: 2 }}>
        <span className="label">Injury status</span>
        <span style={{ fontSize: 18, fontWeight: 700, color: (o && !available) || (!o && sleeperTag) ? 'var(--warn)' : 'var(--pos)' }}>{status}</span>
      </div>
      {showControls ? (
        <>
          <div className="row" style={{ gap: 10, padding: '6px 6px 6px 16px', borderRadius: 6, background: 'var(--surf)' }}>
            <span style={{ flex: 1, fontWeight: 600 }}>Back in week</span>
            <Stepper value={wk} onDec={() => setWk(w => Math.max(first, w - 1))} onInc={() => setWk(w => Math.min(18, w + 1))} />
          </div>
          <div className="row" style={{ gap: 8 }}>
            {/* the accent only when there is something to save: an override that already says this week is saved */}
            <Btn kind={o?.returnWeek === wk ? 'secondary' : 'primary'} label={o?.returnWeek === wk ? `Saved: back in week ${wk}` : `Save: back in week ${wk}`} disabled={o?.returnWeek === wk} onClick={() => save(wk)} style={{ flex: 1, minHeight: 42 }} />
            <Btn label="Out for season" onClick={() => save(null)} style={{ flex: 1, minHeight: 42 }} />
          </div>
          {/* Sleeper (or your own override) says he's out, but you know he plays. */}
          {!available && (!!o || !!sleeperTag) && <Btn label="Mark available" onClick={() => save(0)} style={{ minHeight: 42 }} />}
          <span className="small mute">Overrides outrank Sleeper's tag, the sheet's injured list and ESPN's estimate in Pick odds, Usage and Lineup.</span>
        </>
      ) : (
        <Link label="Set an override" style={{ alignSelf: 'flex-start' }} onClick={() => setEditing(true)} />
      )}
      {o && (
        <Link
          label="Clear override"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => {
            void setSettings({ injuries: injuries.filter(i => i.id !== id) })
            showToast('Override cleared')
          }}
        />
      )}
    </div>
  )
}
