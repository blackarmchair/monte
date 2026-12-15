// A team's Scouting tab: what the manager's trades, rosters and moves in every league they play in
// say about how they trade (core scout/). Every tile opens the trades behind it. Your own lives on
// Me: the same read pointed at you, what your league-mates can see.
import { useEffect, useState } from 'react'
import type { Result } from '@shared/types'
import { assetLabel, leagueLine, type Dossier, type FadeRow, type GuyRow } from '@shared/scout/dossier'
import type { ScoutTrade } from '@shared/scout/events'
import { ago, guySub, mirror, scoutView, type ScoutTile } from '@shared/scout/view'
import { useApp } from './store'
import { Btn, ErrorBox, GradCard, Headshot, Link, Loading, nflColor, Stack2, StatTile, Tag } from './ui'

type Evidence = { title: string; ids: string[] }
const GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 8 } as const
const shortDay = (ms: number) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })

/** A team's manager by `rid`, or (on Me) a manager by `userId`; `self` says the reads to you. */
export default function Scouting({ rid, userId: of, self }: { rid?: number; userId?: string; self?: boolean }) {
  const { context, hide, openPlayer } = useApp()
  const team = rid == null ? undefined : context?.rosters.find(r => r.roster_id === rid)
  const userId = of ?? team?.owner_id ?? null
  const mine = self ?? (rid != null && rid === context?.myRosterId)
  const myPlayers = new Set(context?.rosters.find(r => r.roster_id === context.myRosterId)?.players ?? [])
  const [res, setRes] = useState<Result<Dossier> | null>(null)
  const [busy, setBusy] = useState(false)
  const [ev, setEv] = useState<Evidence | null>(null)
  const load = (refresh = false) => {
    if (!userId) return
    setBusy(true)
    if (!refresh) setRes(null)
    void window.monte.scout(userId, refresh).then(r => {
      setRes(r)
      setBusy(false)
    })
  }
  useEffect(load, [userId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!userId) return <div className="mute">This team has no manager to scout.</div>
  if (!res) return <Loading label="Reading every league they play in… the first read of a manager can take a minute." />
  if (!res.ok) return <ErrorBox message={res.error} onRetry={() => load()} />
  const d = res.value
  // On your own team the same reads are said to you.
  const say = (text: string) => (mine ? mirror(text) : text)
  const raw = scoutView(d)
  const tile = (x: ScoutTile) => ({ ...x, sub: say(x.sub) })
  const v = { ...raw, table: raw.table.map(tile), shape: raw.shape.map(tile), prices: raw.prices.map(tile), waivers: raw.waivers.map(tile), waiversBy: raw.waiversBy && say(raw.waiversBy), draft: raw.draft.map(say), flows: raw.flows && say(raw.flows), posture: raw.posture && say(raw.posture), busy: raw.busy && say(raw.busy) }
  const shown = ev ? d.trades.filter(t => ev.ids.includes(t.id)) : d.trades.slice(0, 6)
  const open = (title: string, ids?: string[]) => ids?.length && setEv({ title, ids })

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="hero stack" style={{ gap: 10, padding: 24 }}>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <Tag label={d.archetype.label} tone="acc" />
          <span className="small mute" style={{ flex: 1 }}>
            {say(d.archetype.why)}
          </span>
          <Link label={busy ? 'Reading…' : 'Refresh'} disabled={busy} onClick={() => load(true)} />
        </div>
        <span style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.35, textWrap: 'pretty' }}>{say(d.headline)}</span>
        <span className="small mute">
          {mine ? 'This is what your league-mates can read about you. ' : ''}
          {v.basis} Read {ago(Date.parse(d.asOf)) === 'today' ? 'today' : ago(Date.parse(d.asOf))}.
        </span>
      </div>

      {(d.guys.length > 0 || d.fades.length > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: d.guys.length && d.fades.length ? 'minmax(0,1.6fr) minmax(0,1fr)' : '1fr', gap: 24 }}>
          {d.guys.length > 0 && (
            <div className="stack" style={{ gap: 8 }}>
              <span className="title-l">{mine ? 'Your guys' : 'Their guys'}</span>
              <span className="small mute">{mine ? 'Held across your teams or traded for more than once.' : 'Held across their teams or traded for more than once. They keep trading for these players: a likely buyer when you hold one.'}</span>
              <div style={GRID}>
                {d.guys.map(g => (
                  <GuyCard key={g.id} g={g} yours={!mine && myPlayers.has(g.id)} onOpen={() => openPlayer(g.id, g.name)} onTrades={() => open(`Trades for ${g.name}`, g.tradeIds)} />
                ))}
              </div>
            </div>
          )}
          {d.fades.length > 0 && (
            <div className="stack" style={{ gap: 8 }}>
              <span className="title-l">{mine ? 'Your fades' : 'Their fades'}</span>
              <span className="small mute">Traded away in more than one league.</span>
              <div style={GRID}>
                {d.fades.map(f => (
                  <FadeCard key={f.id} f={f} onOpen={() => openPlayer(f.id, f.name)} onTrades={() => open(`Trades away of ${f.name}`, f.tradeIds)} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="stack" style={{ gap: 8 }}>
        <span className="title-l">At the table</span>
        <Tiles tiles={v.table} onOpen={open} />
        {v.busy && <span className="sub">{v.busy}</span>}
      </div>

      {v.shape.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="title-l">The shape of {mine ? 'your' : 'their'} dynasty trades</span>
          <Tiles tiles={v.shape} onOpen={open} />
          {v.flows && <span className="sub">{v.flows}</span>}
        </div>
      )}

      {v.prices.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="title-l">Against the market</span>
          <Tiles tiles={v.prices} onOpen={open} />
        </div>
      )}

      {v.waivers.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="title-l">On waivers</span>
          <Tiles tiles={v.waivers} onOpen={open} />
          {v.waiversBy && <span className="sub">{v.waiversBy}</span>}
        </div>
      )}

      {d.draft && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="title-l">In rookie drafts</span>
          {v.draft.map(line => (
            <span key={line} className="sub">
              {line}
            </span>
          ))}
          {d.draft.latest && d.draft.latest.picks.length > 0 && (
            <>
              <span className="small mute">The {d.draft.latest.season} class: who {mine ? 'you' : 'they'} took, and in how many leagues.</span>
              <div style={GRID}>
                {d.draft.latest.picks.map(p => (
                  <GradCard key={p.id} color={nflColor(p.team)} minHeight={56} onClick={() => openPlayer(p.id, p.name)}>
                    <Headshot id={p.id} name={p.name} size={36} />
                    <Stack2 title={p.name} sub={[p.pos, p.team].filter(Boolean).join(' · ')} size={14} />
                    <span className="small mute" style={{ flex: 'none' }}>
                      ×{p.times}
                    </span>
                  </GradCard>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {(d.types.length > 0 || v.posture) && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="title-l">What {mine ? 'you' : 'they'} collect</span>
          {d.types.map(n => (
            <div key={n.key} className="card stack" style={{ gap: 2, padding: '12px 16px' }}>
              <span style={{ fontWeight: 700 }}>{n.title}</span>
              <span className="sub">{say(n.detail)}</span>
            </div>
          ))}
          {v.posture && <span className="sub">{v.posture}</span>}
        </div>
      )}

      <div className="stack" style={{ gap: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="title-l">{ev ? ev.title : 'Latest trades'}</span>
          {ev && <Link label="Show latest" onClick={() => setEv(null)} />}
        </div>
        {shown.length === 0 && <span className="mute">No trades on record.</span>}
        {shown.map(t => (
          <TradeRow key={t.id} t={t} hide={hide} />
        ))}
        {!ev && d.trades.length > shown.length && (
          <div>
            <Btn size="sm" label={`All ${d.trades.length} trades`} onClick={() => setEv({ title: 'All trades', ids: d.trades.map(t => t.id) })} />
          </div>
        )}
      </div>

      <div className="stack" style={{ gap: 2 }}>
        {v.caveats.map(c => (
          <span key={c} className="small mute">
            {c}
          </span>
        ))}
      </div>
    </div>
  )
}

function Tiles({ tiles, onOpen }: { tiles: ScoutTile[]; onOpen: (title: string, ids?: string[]) => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
      {tiles.map(t =>
        t.ids?.length ? (
          <button key={t.k} onClick={() => onOpen(`${t.k}: ${t.v}`, t.ids)} title="Show the trades behind this" style={{ textAlign: 'left', padding: 0, borderRadius: 6 }}>
            <StatTile k={t.k} v={t.v} sub={t.sub} size={26} />
          </button>
        ) : (
          <StatTile key={t.k} k={t.k} v={t.v} sub={t.sub} size={26} />
        ),
      )}
    </div>
  )
}

function GuyCard({ g, yours, onOpen, onTrades }: { g: GuyRow; yours: boolean; onOpen: () => void; onTrades: () => void }) {
  return (
    <GradCard color={nflColor(g.team)} minHeight={64} onClick={onOpen} style={yours ? { boxShadow: 'inset 0 0 0 2px var(--acc)' } : undefined}>
      <Headshot id={g.id} name={g.name} size={40} />
      <Stack2 title={g.name} sub={guySub(g)} size={14} />
      <span className="stack" style={{ alignItems: 'flex-end', gap: 2, flex: 'none' }}>
        {yours && <Tag label="You have him" tone="acc" />}
        {g.tradedFor > 0 && (
          <span
            className="small"
            role="button"
            style={{ color: 'var(--acc)', fontWeight: 700 }}
            onClick={e => {
              e.stopPropagation()
              onTrades()
            }}
          >
            bought ×{g.tradedFor}
          </span>
        )}
      </span>
    </GradCard>
  )
}

function FadeCard({ f, onOpen, onTrades }: { f: FadeRow; onOpen: () => void; onTrades: () => void }) {
  return (
    <GradCard color={nflColor(f.team)} minHeight={64} onClick={onOpen}>
      <Headshot id={f.id} name={f.name} size={40} />
      <Stack2 title={f.name} sub={[f.pos, f.team].filter(Boolean).join(' · ')} size={14} />
      <span
        className="small"
        role="button"
        style={{ color: 'var(--acc)', fontWeight: 700, flex: 'none' }}
        onClick={e => {
          e.stopPropagation()
          onTrades()
        }}
      >
        sold ×{f.sold}
      </span>
    </GradCard>
  )
}

function TradeRow({ t, hide }: { t: ScoutTrade; hide: boolean }) {
  const how = t.proposed == null ? null : t.proposed ? (t.counter ? 'countered' : 'sent it') : t.lagHours != null ? `accepted after ${t.lagHours < 1 ? 'under an hour' : t.lagHours < 36 ? `${Math.round(t.lagHours)}h` : `${Math.round(t.lagHours / 24)}d`}` : 'accepted it'
  const list = (xs: ScoutTrade['got']) => (xs.length ? xs.map(assetLabel).join(', ') : 'nothing')
  return (
    <div className="card stack" style={{ gap: 4, padding: '12px 16px' }}>
      <span className="small mute">{[shortDay(t.at), leagueLine(t.league, hide), how].filter(Boolean).join(' · ')}</span>
      <span>
        <b>Got</b> {list(t.got)}
      </span>
      <span>
        <b>Gave</b> {list(t.gave)}
      </span>
    </div>
  )
}
