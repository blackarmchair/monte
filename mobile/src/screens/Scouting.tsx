// A team's Scouting tab: what the manager's trades, rosters and moves in every league they play in
// say about how they trade (core scout/). Every tile opens the trades behind it. Your own lives on
// Me: the same read pointed at you, what your league-mates can see.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import type { Result } from '@monte/core/types'
import { assetLabel, leagueLine, type Dossier } from '@monte/core/scout/dossier'
import type { ScoutTrade } from '@monte/core/scout/events'
import { ago, guySub, mirror, scoutView, type ScoutTile } from '@monte/core/scout/view'
import { monte } from '@/lib/monte'
import { useRefreshable } from '@/lib/refresh'
import { useApp } from '@/lib/store'
import { Btn, Card, ErrorBox, GradCard, Headshot, Hero, Loading, Row, Section, Stack2, StatTile, T, Tag } from '@/ui/kit'
import { nflColor, useTheme } from '@/ui/theme'

type Evidence = { title: string; ids: string[] }
const shortDay = (ms: number) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })

/** A team's manager by `rid`, or (on Me) a manager by `userId`; `self` says the reads to you. */
export default function Scouting({ rid, userId: of, self }: { rid?: number; userId?: string; self?: boolean }) {
  const t = useTheme()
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
    void monte.scout(userId, refresh).then(r => {
      setRes(r)
      setBusy(false)
    })
  }
  useEffect(load, [userId]) // eslint-disable-line react-hooks/exhaustive-deps
  // Pulled down: the same as Refresh. Reading every league takes a while, so the pull doesn't wait for it.
  useRefreshable(() => load(true))

  if (!userId)
    return (
      <T c="mute" size={14}>
        This team has no manager to scout.
      </T>
    )
  if (!res) return <Loading label="Reading every league they play in… the first read of a manager can take a minute or two." />
  if (!res.ok) return <ErrorBox message={res.error} onRetry={() => load()} />
  const d = res.value
  // On your own team the same reads are said to you.
  const say = (text: string) => (mine ? mirror(text) : text)
  const raw = scoutView(d)
  const tile = (x: ScoutTile) => ({ ...x, sub: say(x.sub) })
  const v = { ...raw, table: raw.table.map(tile), shape: raw.shape.map(tile), prices: raw.prices.map(tile), waivers: raw.waivers.map(tile), waiversBy: raw.waiversBy && say(raw.waiversBy), draft: raw.draft.map(say), flows: raw.flows && say(raw.flows), posture: raw.posture && say(raw.posture), busy: raw.busy && say(raw.busy) }
  const shown = ev ? d.trades.filter(x => ev.ids.includes(x.id)) : d.trades.slice(0, 5)
  const open = (title: string, ids?: string[]) => {
    if (ids?.length) setEv({ title, ids })
  }

  return (
    <View style={{ gap: 18 }}>
      <Hero gap={10}>
        <Row gap={8}>
          <Tag label={d.archetype.label} tone="acc" />
          <View style={{ flex: 1 }} />
          <Btn kind="link" label={busy ? 'Reading…' : 'Refresh'} disabled={busy} onPress={() => load(true)} />
        </Row>
        <T v="bold" size={18}>
          {say(d.headline)}
        </T>
        <T v="small" c="mute">
          {say(d.archetype.why)} {mine ? 'This is what your league-mates can read about you. ' : ''}
          {v.basis} Read {ago(Date.parse(d.asOf))}.
        </T>
      </Hero>

      {d.guys.length > 0 && (
        <View style={{ gap: 8 }}>
          <Section title={mine ? 'Your guys' : 'Their guys'} />
          <T v="small" c="mute">
            {mine ? 'Held across your teams or traded for more than once.' : 'Held across their teams or traded for more than once. They keep trading for these players: a likely buyer when you hold one.'}
          </T>
          {d.guys.map(g => {
            const yours = !mine && myPlayers.has(g.id)
            return (
              <GradCard key={g.id} color={nflColor(t, g.team)} minHeight={60} selected={yours} onPress={() => openPlayer(g.id, g.name)}>
                <Headshot id={g.id} name={g.name} size={40} />
                <Stack2 title={g.name} sub={guySub(g)} size={14} />
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  {yours && <Tag label="You have him" tone="acc" />}
                  {g.tradedFor > 0 && (
                    <T v="bold" size={13} c="acc" onPress={() => open(`Trades for ${g.name}`, g.tradeIds)}>
                      bought ×{g.tradedFor}
                    </T>
                  )}
                </View>
              </GradCard>
            )
          })}
        </View>
      )}

      {d.fades.length > 0 && (
        <View style={{ gap: 8 }}>
          <Section title={mine ? 'Your fades' : 'Their fades'} />
          <T v="small" c="mute">
            Traded away in more than one league.
          </T>
          {d.fades.map(f => (
            <GradCard key={f.id} color={nflColor(t, f.team)} minHeight={60} onPress={() => openPlayer(f.id, f.name)}>
              <Headshot id={f.id} name={f.name} size={40} />
              <Stack2 title={f.name} sub={[f.pos, f.team].filter(Boolean).join(' · ')} size={14} />
              <T v="bold" size={13} c="acc" onPress={() => open(`Trades away of ${f.name}`, f.tradeIds)}>
                sold ×{f.sold}
              </T>
            </GradCard>
          ))}
        </View>
      )}

      <View style={{ gap: 8 }}>
        <Section title="At the table" />
        <Tiles tiles={v.table} onOpen={open} />
        {!!v.busy && (
          <T size={14} c="ink2">
            {v.busy}
          </T>
        )}
      </View>

      {v.shape.length > 0 && (
        <View style={{ gap: 8 }}>
          <Section title={`The shape of ${mine ? 'your' : 'their'} dynasty trades`} />
          <Tiles tiles={v.shape} onOpen={open} />
          {!!v.flows && (
            <T size={14} c="ink2">
              {v.flows}
            </T>
          )}
        </View>
      )}

      {v.prices.length > 0 && (
        <View style={{ gap: 8 }}>
          <Section title="Against the market" />
          <Tiles tiles={v.prices} onOpen={open} />
        </View>
      )}

      {v.waivers.length > 0 && (
        <View style={{ gap: 8 }}>
          <Section title="On waivers" />
          <Tiles tiles={v.waivers} onOpen={open} />
          {!!v.waiversBy && (
            <T size={14} c="ink2">
              {v.waiversBy}
            </T>
          )}
        </View>
      )}

      {!!d.draft && (
        <View style={{ gap: 8 }}>
          <Section title="In rookie drafts" />
          {v.draft.map(line => (
            <T key={line} size={14} c="ink2">
              {line}
            </T>
          ))}
          {!!d.draft.latest && d.draft.latest.picks.length > 0 && (
            <>
              <T v="small" c="mute">
                The {d.draft.latest.season} class: who {mine ? 'you' : 'they'} took, and in how many leagues.
              </T>
              {d.draft.latest.picks.map(p => (
                <GradCard key={p.id} color={nflColor(t, p.team)} minHeight={56} onPress={() => openPlayer(p.id, p.name)}>
                  <Headshot id={p.id} name={p.name} size={36} />
                  <Stack2 title={p.name} sub={[p.pos, p.team].filter(Boolean).join(' · ')} size={14} />
                  <T v="small" c="mute">
                    ×{p.times}
                  </T>
                </GradCard>
              ))}
            </>
          )}
        </View>
      )}

      {(d.types.length > 0 || !!v.posture) && (
        <View style={{ gap: 8 }}>
          <Section title={`What ${mine ? 'you' : 'they'} collect`} />
          {d.types.map(n => (
            <Card key={n.key} gap={2}>
              <T v="bold">{n.title}</T>
              <T size={14} c="ink2">
                {say(n.detail)}
              </T>
            </Card>
          ))}
          {!!v.posture && (
            <T size={14} c="ink2">
              {v.posture}
            </T>
          )}
        </View>
      )}

      <View style={{ gap: 8 }}>
        <Section title={ev ? ev.title : 'Latest trades'} right={ev ? <Btn kind="link" label="Show latest" onPress={() => setEv(null)} /> : undefined} />
        {shown.length === 0 && (
          <T c="mute" size={14}>
            No trades on record.
          </T>
        )}
        {shown.map(x => (
          <TradeRow key={x.id} t={x} hide={hide} />
        ))}
        {!ev && d.trades.length > shown.length && <Btn size="sm" label={`All ${d.trades.length} trades`} onPress={() => setEv({ title: 'All trades', ids: d.trades.map(x => x.id) })} />}
      </View>

      <View style={{ gap: 2 }}>
        {v.caveats.map(c => (
          <T key={c} v="small" c="mute">
            {c}
          </T>
        ))}
      </View>
    </View>
  )
}

/** Two across; a tile with trades behind it opens them. */
function Tiles({ tiles, onOpen }: { tiles: ScoutTile[]; onOpen: (title: string, ids?: string[]) => void }) {
  const rows: ScoutTile[][] = []
  for (let i = 0; i < tiles.length; i += 2) rows.push(tiles.slice(i, i + 2))
  return (
    <View style={{ gap: 8 }}>
      {rows.map((r, i) => (
        <Row key={i} gap={8} align="stretch">
          {r.map(x => (
            <Pressable key={x.k} style={{ flex: 1, minWidth: 0, flexDirection: 'row' }} disabled={!x.ids?.length} onPress={() => onOpen(`${x.k}: ${x.v}`, x.ids)} accessibilityLabel={`${x.k} ${x.v}`}>
              <StatTile k={x.k} v={x.v} sub={x.sub} size={22} />
            </Pressable>
          ))}
          {r.length === 1 && <View style={{ flex: 1 }} />}
        </Row>
      ))}
    </View>
  )
}

function TradeRow({ t, hide }: { t: ScoutTrade; hide: boolean }) {
  const how = t.proposed == null ? null : t.proposed ? (t.counter ? 'countered' : 'sent it') : t.lagHours != null ? `accepted after ${t.lagHours < 1 ? 'under an hour' : t.lagHours < 36 ? `${Math.round(t.lagHours)}h` : `${Math.round(t.lagHours / 24)}d`}` : 'accepted it'
  const list = (xs: ScoutTrade['got']) => (xs.length ? xs.map(assetLabel).join(', ') : 'nothing')
  return (
    <Card gap={4}>
      <T v="small" c="mute">
        {[shortDay(t.at), leagueLine(t.league, hide), how].filter(Boolean).join(' · ')}
      </T>
      <T size={14}>
        <T v="bold" size={14}>
          Got{' '}
        </T>
        {list(t.got)}
      </T>
      <T size={14}>
        <T v="bold" size={14}>
          Gave{' '}
        </T>
        {list(t.gave)}
      </T>
    </Card>
  )
}
