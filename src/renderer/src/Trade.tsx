// Trade: three tabs. Build is three columns: your roster on the left and theirs on the right (the
// team list until you pick a partner), each row with a +/✓ toggle; in the middle (sticky) the
// verdict card with both sides, your roster after, Market influence and Send in Sleeper. Ideas is
// The strategy against the market: your direction, then what to sell and what to buy, each with
// the rule behind it and an ask / settle deal that opens in Build, then chains (two linked trades
// through a team that values the middle player less than another does). With one side of a Build
// filled, the column for the other side opens with options for it. Vacuum scores any two sides
// of players and picks, rostered or not, on the sheet and on the market, with no teams at all.
import { useEffect, useMemo, useState } from 'react'
import { vacuumText, type Asset, type Side } from '@shared/tradeMath'
import { staleSheetNote } from '@shared/inbox'
import { deadlineNote, MODE_LABEL, PHASE_LINE, type Chain, type Idea, type IdeaDeal, type Mode } from '@shared/strategy'
import { useApp } from './store'
import { assetMeta, marketTag, mineOf, useTrade, verdictText, type Deal, type VerdictTone } from './tradeModel'
import SleeperSend from './SleeperSend'
import { Btn, Check, ErrorBox, GradCard, Headshot, Icon, HeatTiles, kfmt, Loading, NeedsSheet, nflColor, Notice, num, RING, Seg, signed, Stack2, StatTile, TeamAvatar, teamColor, useHeat } from './ui'

const tone = (t: VerdictTone) => `var(--${t})`
/** Build's three column headings share one height (the partner side's Change button sets it), so
 *  the verdict card and the first card on each side start on the same line. */
const HEAD = { minHeight: 34, alignItems: 'center' } as const
/** Position change in "your roster after" that reads as fully good or bad. */
const POS_SCALE = 8000
/** Players carry their NFL colour; picks their original team's. */
const assetColor = (a: Asset) => (a.kind === 'pick' ? teamColor(a.originalOwner ?? 1) : nflColor(a.team))
const assetName = (a: Asset) => (a.kind === 'pick' && a.slot ? `${a.name.split(' · ')[0]} (${a.slot})` : a.name)

function AssetFace({ a, size = 38 }: { a: Asset; size?: number }) {
  if (a.kind === 'player') return <Headshot id={a.id} name={a.name} size={size} />
  // The tile is the pick's original team's colour, so the label takes the dark on-colour ink in both themes.
  return (
    <span className="face team" style={{ width: size, height: size, fontSize: 12 }}>
      R{a.round}
    </span>
  )
}

export default function Trade() {
  const { sheet, trade, setTrade, settings, settingsSaved, hide, context, openPlayer, guest } = useApp()
  const { heat } = useHeat()
  const x = useTrade()
  const { d, res, partner, give, get, count, verdict: v } = x
  const [sending, setSending] = useState(false)
  // Ideas first when there is nothing being built.
  const [tab, setTab] = useState<'build' | 'ideas' | 'vacuum'>(count === 0 ? 'ideas' : 'build')
  // A counter arrives from League with this screen possibly on another tab.
  useEffect(() => {
    if (x.counter) setTab('build')
  }, [x.counter?.transactionId]) // eslint-disable-line react-hooks/exhaustive-deps
  const suggestions = useMemo(() => x.getSuggestions(), [x.assets, trade, x.direction.mode]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!sheet)
    return (
      <div className="page">
        <NeedsSheet />
      </div>
    )

  const on = (id: string) => trade.give.includes(id) || trade.get.includes(id)
  const partnerName = partner == null ? null : x.teamName(partner)
  const theirs = partner == null ? [] : x.assets.filter(a => a.owner === partner).sort((a, b) => mineOf(b) - mineOf(a))
  const row = (a: Asset) => {
    const tag = marketTag(a, a.owner === x.me)
    return (
      <GradCard key={a.id} color={assetColor(a)} ring={on(a.id) ? RING : undefined} minHeight={58} style={{ gap: 10, padding: '6px 8px 6px 10px', borderRadius: 6 }}>
        <AssetFace a={a} />
        <button onClick={() => a.kind === 'player' && openPlayer(a.id, a.name)} style={{ flex: 1, minWidth: 0, cursor: a.kind === 'player' ? 'pointer' : 'default' }}>
          <Stack2 title={assetName(a)} size={14} sub={`${assetMeta(a)}${tag.label !== 'No market' ? ` · ${tag.label}` : ''}`} subStyle={{ fontSize: 12 }} />
        </button>
        <span className="num" style={{ fontSize: 13, fontWeight: 700 }}>
          {x.num(a)}
        </span>
        <Check on={on(a.id)} plus onClick={() => x.toggle(a.id)} label={`${on(a.id) ? 'Remove' : 'Add'} ${a.name}`} />
      </GradCard>
    )
  }

  return (
    <div className="page wide" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.15fr) minmax(0,1fr)', gap: 20, alignItems: 'start' }}>
      {res && !res.ok && (
        <div style={{ gridColumn: '1 / -1' }}>
          <ErrorBox message={res.error} onRetry={x.load} />
        </div>
      )}
      {!res && (
        <div style={{ gridColumn: '1 / -1' }}>
          <Loading label="Pricing every roster…" />
        </div>
      )}

      {d && (
        <div style={{ gridColumn: '1 / -1' }}>
          <Seg
            lg
            value={tab}
            onChange={setTab}
            options={[
              { value: 'build', label: count ? `Build (${count})` : 'Build' },
              { value: 'ideas', label: 'Ideas' },
              { value: 'vacuum', label: 'Vacuum' },
            ]}
          />
        </div>
      )}

      {d && staleSheetNote(d.sheet.modifiedAt) && (
        <div style={{ gridColumn: '1 / -1' }}>
          <Notice message={staleSheetNote(d.sheet.modifiedAt)!} />
        </div>
      )}

      {/* Vacuum has no teams and no calendar, so the deadline says nothing there. */}
      {d && tab !== 'vacuum' && deadlineNote(d.deadline) && (
        <div style={{ gridColumn: '1 / -1' }}>
          <Notice message={deadlineNote(d.deadline)!} tone={d.deadline.closed ? 'warn' : 'acc'} />
        </div>
      )}

      {d && tab === 'vacuum' && (
        <div style={{ gridColumn: '1 / -1' }}>
          <VacuumView />
        </div>
      )}

      {d && tab === 'ideas' && (
        <div style={{ gridColumn: '1 / -1' }}>
          <IdeasView onOpen={() => setTab('build')} />
        </div>
      )}

      {d && tab === 'build' && (
        <>
          <div className="stack" style={{ gap: 8 }}>
            <div className="row" style={HEAD}>
              <span className="title-l">Your roster</span>
            </div>
            {suggestions?.side === 'give' && <Suggestions side="give" deals={suggestions.deals} guess={suggestions.guess} />}
            {x.mine.map(row)}
          </div>

          <div className="sticky stack" style={{ gap: 8 }}>
            <div aria-hidden style={HEAD} />
              {/* The card never outgrows the window: its middle scrolls, the verdict and Send stay in view. */}
              <div className="hero build-card" style={{ padding: 22, gap: 16 }}>
                <div style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.1, color: tone(x.tone) }}>{x.label}</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <StatTile k="You gain" v={v ? signed(v.em) : '—'} size={26} bg="var(--surf2)" color={v ? (v.em >= 0 ? 'var(--pos)' : 'var(--neg)') : undefined} />
                  <StatTile k="They gain, on their values" v={v ? signed(v.et) : '—'} size={26} bg="var(--surf2)" color={v ? (v.et >= 0 ? 'var(--pos)' : 'var(--neg)') : undefined} />
                </div>
                <div className="build-scroll stack" style={{ gap: 16 }}>
                {v && (give.length > 0 || get.length > 0) && <Bridge v={v} spotMe={x.extra * d.spotCost} />}
                {(
                  [
                    ['You give', give, 'Click + on your roster'],
                    ['You get', get, partner != null ? 'Click + on their roster' : 'Choose a partner on the right'],
                  ] as const
                ).map(([title, items, empty]) => (
                  <div key={title} className="stack" style={{ gap: 6 }}>
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <span style={{ fontWeight: 700 }}>{title}</span>
                      <span className="small mute num">{items.length ? `${num(items.reduce((s, a) => s + mineOf(a), 0))} on the sheet` : ''}</span>
                    </div>
                    {items.map(a => (
                      <GradCard key={a.id} color={assetColor(a)} minHeight={52} style={{ gap: 10, padding: '4px 4px 4px 10px', borderRadius: 6 }}>
                        <AssetFace a={a} size={36} />
                        <span className="trunc" style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 14 }}>
                          {assetName(a)}
                        </span>
                        <span className="num" style={{ fontSize: 13, fontWeight: 700 }}>
                          {x.num(a, num)}
                        </span>
                        <button onClick={() => x.remove(a.id)} aria-label={`Remove ${a.name}`} style={{ width: 34, height: 34, borderRadius: 6, color: 'var(--mute)', fontSize: 18, textAlign: 'center' }}>
                          ×
                        </button>
                      </GradCard>
                    ))}
                    {items.length === 0 && <div className="dashed">{empty}</div>}
                  </div>
                ))}
                {x.extra > 0 && (
                  <Notice bg="var(--surf2)" message={`You take on ${x.extra} extra player${x.extra === 1 ? '' : 's'} on a full roster, so someone gets cut (−${num(d.spotCost)} each).`} />
                )}
                {x.fitWarnings.map(w => (
                  <Notice key={w} bg="var(--surf2)" message={w} />
                ))}
                {x.theirView.length > 0 && (
                  <div className="stack" style={{ gap: 2 }}>
                    <span className="small" style={{ fontWeight: 700 }}>
                      How they see it
                    </span>
                    {x.theirView.map(w => (
                      <span key={w} className="small mute">
                        {w}
                      </span>
                    ))}
                  </div>
                )}
                {x.partner != null && (
                  <div className="stack" style={{ gap: 2 }}>
                    <span className="small" style={{ fontWeight: 700 }}>
                      How to pitch it
                    </span>
                    {x.pitch == null && <span className="small mute">Reading how they trade in their other leagues…</span>}
                    {x.pitch?.length === 0 && <span className="small mute">Nothing in how they trade elsewhere bears on this offer.</span>}
                    {x.pitch?.slice(0, 6).map(p => (
                      <span key={p.text} className="small" style={{ color: p.tone === 'good' ? 'var(--pos)' : p.tone === 'warn' ? 'var(--warn)' : 'var(--mute)' }}>
                        {p.text}
                      </span>
                    ))}
                  </div>
                )}
                <div className="stack" style={{ gap: 8 }}>
                  <span style={{ fontWeight: 700 }}>Your roster after</span>
                  <HeatTiles
                    size={14}
                    items={x.groups.map(g => {
                      const delta = Math.round(g.after - g.before)
                      return {
                        k: g.g,
                        v: delta ? `${delta > 0 ? '+' : '−'}${kfmt(Math.abs(delta))}` : '–',
                        colors: delta ? heat(0.5 + Math.max(-0.5, Math.min(0.5, delta / POS_SCALE))) : { bg: 'var(--surf2)', fg: 'var(--mute)' },
                      }
                    })}
                  />
                </div>
                <div
                  style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 44px', gap: 10, alignItems: 'center' }}
                  title={`How much your league trades like the market (${d.market.source}) versus the sheet. Their side of every trade is judged on this blend.`}
                >
                  <span className="sub" style={{ fontSize: 14 }}>
                    Market influence
                  </span>
                  <input type="range" min={0} max={100} step={5} value={Math.round(x.beta * 100)} onChange={e => x.setBeta(Number(e.target.value) / 100)} />
                  <span className="num" style={{ fontSize: 14, fontWeight: 700, textAlign: 'right' }}>
                    {Math.round(x.beta * 100)}%
                  </span>
                </div>
                </div>
                {x.counter && <Notice tone="acc" message={`Countering ${partnerName}'s offer. Change anything, then send: it replaces theirs.`} />}
                {guest && <span className="small mute">A guest's trade stays here: pass it on to {hide ? 'them' : guest.name}. Monte only sends your own.</span>}
                <div className="row" style={{ gap: 8 }}>
                  {!guest && <Btn
                    kind="primary"
                    size="lg"
                    label={x.counter ? 'Send counter in Sleeper' : 'Send in Sleeper'}
                    disabled={!v || x.me == null || partner == null || d.deadline.closed}
                    title={
                      d.deadline.closed
                        ? `Trades closed after week ${d.deadline.week}`
                        : settings.sleeperLink
                          ? 'Review and send this offer in Sleeper'
                          : 'Connect Sleeper, then review and send this offer'
                    }
                    onClick={() => setSending(true)}
                    style={{ flex: 1 }}
                  />}
                  <Btn size="lg" label="Clear" onClick={x.clear} />
                </div>
                {/* Why Send is off, beside it: the deadline banner is a scroll away. */}
                {!guest && (!v || partner == null || d.deadline.closed) && (
                  <span className="small mute">
                    {d.deadline.closed ? `Trades closed after week ${d.deadline.week}, so this can’t be sent.` : partner == null ? 'Choose a partner on the right to send an offer.' : 'Add something to both sides to send an offer.'}
                  </span>
                )}
              </div>
            <span className="small mute" style={{ paddingTop: 8 }}>
              Your side is the sheet; theirs is the market, blended by Market influence. Verdicts use effective value: one star beats a bundle of the same raw total.
              {d.market.stale ? ` Market values are a stale copy: ${d.market.source} did not answer.` : ''}
            </span>
          </div>

          <div className="stack" style={{ gap: 8 }}>
            <div className="row" style={{ ...HEAD, justifyContent: 'space-between', gap: 8 }}>
              <span className="title-l trunc">{partnerName ?? 'Choose a partner'}</span>
              {partner != null && <Btn size="sm" label="Change" onClick={() => setTrade(t => ({ ...t, partner: null, get: [] }))} bg="var(--surf)" style={{ color: 'var(--acc)', minHeight: 32, fontSize: 13 }} />}
            </div>
            {suggestions?.side === 'get' && <Suggestions side="get" deals={suggestions.deals} guess={suggestions.guess} />}
            {partner == null
              ? d.teams
                  .filter(tm => tm.roster_id !== x.me)
                  .map(tm => (
                    <GradCard key={tm.roster_id} color={teamColor(tm.roster_id)} minHeight={58} onClick={() => x.setPartner(tm.roster_id)} style={{ padding: '8px 14px', borderRadius: 6 }}>
                      <TeamAvatar rid={tm.roster_id} name={tm.name} size={38} />
                      <Stack2 title={tm.name} size={14} sub={`${tm.wins}-${tm.losses}${tm.full ? ' · roster full' : ''}`} subStyle={{ fontSize: 12 }} />
                    </GradCard>
                  ))
              : theirs.map(row)}
          </div>
        </>
      )}

      {sending && !guest && v && x.me != null && partner != null && context && (
        <SleeperSend
          settings={settings}
          hideNames={hide}
          leagueId={context.league.league_id}
          myRosterId={x.me}
          partnerRosterId={partner}
          partnerName={partnerName ?? 'them'}
          give={give}
          get={get}
          counter={x.counter}
          onSettings={settingsSaved}
          onSent={x.clear}
          onClose={() => setSending(false)}
        />
      )}
    </div>
  )
}

const MODES: Mode[] = ['contend', 'middle', 'rebuild']
// A pick is named as Build names it ("2027 2nd (2.09)"), and the sentence ends on one full stop even after a "Jr.".
const listed = (xs: Asset[]) => xs.map(assetName).join(' + ').replace(/\.$/, '')
const dealText = (dl: IdeaDeal) => `Give ${listed(dl.give)}. Get ${listed(dl.get)}.`

/** How the "You gain" figure is reached from the sheet's raw totals, so the numbers on the card add up. */
function Bridge({ v, spotMe }: { v: NonNullable<ReturnType<typeof useTrade>['verdict']>; spotMe: number }) {
  const raw = v.getSheet - v.giveSheet
  const shape = v.em + spotMe - raw
  const parts = [`${signed(raw)} on the sheet`, Math.abs(shape) >= 1 ? `${signed(shape)} for how it’s bundled (one star beats several lesser pieces)` : '', spotMe ? `−${num(spotMe)} for the roster spot` : ''].filter(Boolean)
  if (parts.length < 2) return null
  return (
    <span className="small mute num" style={{ textWrap: 'pretty' }}>
      You gain {signed(v.em)}: {parts.join(', ')}.
    </span>
  )
}

/** Build's options for the empty side: click one to load it. `guess`: none is a clear gain for you that they'd take, so these are the closest. */
function Suggestions({ side, deals, guess }: { side: 'give' | 'get'; deals: Deal[]; guess: boolean }) {
  const x = useTrade()
  const fixed = (side === 'get' ? x.give : x.get).map(a => a.name).join(' + ')
  const verb = side === 'get' ? 'Get' : 'Give'
  return (
    <div className="stack" style={{ gap: 6, padding: 12, marginBottom: 4, borderRadius: 6, background: 'var(--surf)' }}>
      <span style={{ fontWeight: 700 }}>{guess ? 'Closest Monte can find' : side === 'get' ? 'What you could get' : 'What you could give'}</span>
      {guess && (
        <span className="small mute">
          {deals.length
            ? `${side === 'get' ? `No deal for ${fixed}${x.partner != null ? ` with ${x.teamName(x.partner)}` : ''}` : `Nothing of yours for ${fixed}`} is a clear gain for you that they would take too. ${deals.length === 1 ? 'This comes' : 'These come'} nearest: whoever does worse out of it does least badly. A place to start, not a deal to send as it is.`
            : side === 'get'
            ? `${x.partner != null ? x.teamName(x.partner) : 'Nobody'} has nothing to put against ${fixed}.`
            : `You have nothing to put against ${fixed}, leaving out picks the strategy says to hold.`}
        </span>
      )}
      {deals.map(dl => {
        const v = verdictText(dl.verdict)
        return (
          <button key={[dl.partner, ...dl[side].map(a => a.id)].join()} className="gcard" onClick={() => x.loadDeal(dl)} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, padding: '10px 14px', background: 'var(--surf2)', minHeight: 0, textAlign: 'left' }}>
            <span className="row small" style={{ justifyContent: 'space-between', gap: 8 }}>
              <span className="trunc" style={{ fontWeight: 700, color: tone(v.tone) }}>
                {v.label}{side === 'get' ? ` · ${x.teamName(dl.partner)}` : ''}
              </span>
              <span className="num mute" style={{ flexShrink: 0 }}>
                You {signed(dl.verdict.em)} · Them {signed(dl.verdict.et)}
              </span>
            </span>
            <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35 }}>
              {verb} {dl[side].map(a => assetName(a)).join(' + ')}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Ideas: your direction (auto or set), then Sell and Buy side by side. */
function IdeasView({ onOpen }: { onOpen: () => void }) {
  const x = useTrade()
  const { direction, d } = x
  const ideas = useMemo(() => x.getIdeas(), [x.assets, direction.mode]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null
  const autoLabel = `Auto: ${MODE_LABEL[direction.auto.mode]}`
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="card stack" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="title-l" style={{ flex: 1 }}>
            You’re {direction.mode === 'middle' ? 'in between' : direction.mode === 'contend' ? 'contending' : 'rebuilding'}
          </span>
          <Seg
            onSurf
            value={direction.override ?? 'auto'}
            onChange={v => x.setMode(v === 'auto' ? null : (v as Mode))}
            options={[{ value: 'auto', label: autoLabel }, ...MODES.map(m => ({ value: m, label: MODE_LABEL[m] }))]}
          />
        </div>
        <span className="sub">
          {direction.override ? `Set by you. Auto would say ${MODE_LABEL[direction.auto.mode]}${direction.auto.why ? ` (${direction.auto.why})` : ''}.` : (w => w.charAt(0).toUpperCase() + w.slice(1))(direction.auto.why)}
        </span>
        <span className="small mute">{PHASE_LINE[d.phase]}</span>
      </div>
      <MarketInfluence />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 20, alignItems: 'start' }}>
        {(
          [
            ['Sell', ideas.sells, 'Nothing to sell right now: no asset of yours where the market pays more, or the strategy says move on, and a partner says yes.'],
            ['Buy', ideas.buys, 'Nothing to buy right now that a partner would sell for a deal you win.'],
          ] as const
        ).map(([title, list, empty]) => (
          <div key={title} className="stack" style={{ gap: 10 }}>
            <span className="title-l">{title}</span>
            {list.length === 0 && <div className="card mute small">{empty}</div>}
            {list.map(i => (
              <IdeaCard key={i.asset.id} i={i} onOpen={onOpen} />
            ))}
          </div>
        ))}
      </div>
      <div className="stack" style={{ gap: 10 }}>
        <span className="title-l">Chains</span>
        {ideas.chains.length === 0 && <div className="card mute small">No chain beats selling directly right now. That’s normal: two teams have to value the middle player differently by more than the model’s error bar.</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 20, alignItems: 'start' }}>
          {ideas.chains.map(ch => (
            <ChainCard key={ch.first.give[0].id} ch={ch} onOpen={onOpen} />
          ))}
        </div>
        {ideas.chains.length > 0 && <span className="small mute">A chain is two ordinary trades: send the first, and only once it’s accepted offer the second. Step one is a win on its own, so you’re fine holding the middle player if the second falls through.</span>}
      </div>
      <span className="small mute">
        Ideas follow the strategy rules. Values still come from your sheet and the market; the rules only pick what to shop, what to chase and who to aim at. Picks the rules say to hold never appear.
        Ask is the most you can take while they still say yes; Settle is what they clearly say yes to. Greed is good: open with the ask.
      </span>
    </div>
  )
}

/**
 * How this league prices players, saved per league (the same setting as Build's slider). At 100%
 * the other side of every idea is the market, so ideas hunt for gaps between it and your sheet; at
 * 0% your league-mates are taken to trade off the sheet too, which leaves the strategy rules, team
 * needs and the trade block. The ideas are rebuilt when the slider is let go, not while it moves.
 */
function MarketInfluence() {
  const x = useTrade()
  const [pct, setPct] = useState(Math.round(x.beta * 100))
  useEffect(() => setPct(Math.round(x.beta * 100)), [x.beta])
  const source = x.d?.market.source ?? 'KeepTradeCut'
  const commit = () => pct !== Math.round(x.beta * 100) && x.setBeta(pct / 100)
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr) 48px', gap: 14, alignItems: 'center' }}>
        <span className="title-l">Market influence</span>
        <input type="range" aria-label="Market influence" min={0} max={100} step={5} value={pct} onChange={e => setPct(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
        <span className="num" style={{ fontSize: 16, fontWeight: 700, textAlign: 'right' }}>
          {pct}%
        </span>
      </div>
      <span className="sub">
        {pct === 0
          ? 'This league trades off the sheet, as you do. Ideas come from the strategy rules, team needs and the trade block, with nothing built on the market disagreeing with the sheet.'
          : pct === 100
          ? `This league prices players like the market (${source}). Ideas look for where it and your sheet disagree.`
          : `This league prices players ${pct}% like the market (${source}) and ${100 - pct}% like your sheet.`}
      </span>
      <span className="small mute">Set it per league: low where your league-mates use the same sheet, high where they trade off market values. It also prices their side of a trade you build.</span>
    </div>
  )
}

function IdeaCard({ i, onOpen }: { i: Idea; onOpen: () => void }) {
  const x = useTrade()
  const { openPlayer } = useApp()
  const a = i.asset
  const open = (dl: IdeaDeal) => {
    x.loadDeal(dl)
    onOpen()
  }
  const deal = (label: string, dl: IdeaDeal) => (
    <button className="gcard" onClick={() => open(dl)} title="Open this deal in Build" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, padding: '10px 14px', background: 'var(--surf2)', minHeight: 0 }}>
      <span className="row small" style={{ justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontWeight: 700 }}>
          {label} · {x.teamName(dl.partner)}
        </span>
        <span className="num">
          <b>You {signed(dl.verdict.em)}</b> <span className="mute">· Them {signed(dl.verdict.et)}</span>
        </span>
      </span>
      <span className="row" style={{ gap: 10, alignItems: 'baseline' }}>
        <span style={{ flex: 1, fontSize: 14, fontWeight: 600, lineHeight: 1.35 }}>{dealText(dl)}</span>
        <span className="cap" style={{ fontSize: 13, color: 'var(--acc)', flex: 'none' }}>
          Build ›
        </span>
      </span>
    </button>
  )
  return (
    <div className="gcard" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10, padding: '14px 16px', ['--tile' as string]: assetColor(a) }}>
      <div className="row" style={{ gap: 10 }}>
        <AssetFace a={a} />
        <button onClick={() => a.kind === 'player' && openPlayer(a.id, a.name)} style={{ flex: 1, minWidth: 0, cursor: a.kind === 'player' ? 'pointer' : 'default', textAlign: 'left' }}>
          <Stack2 title={assetName(a)} size={15} sub={`${assetMeta(a)}${i.kind === 'buy' ? ` · ${x.teamName(a.owner)}` : ''}`} subStyle={{ fontSize: 12 }} />
        </button>
        <span className="num" style={{ fontSize: 13, fontWeight: 700 }}>
          {x.num(a)}
        </span>
      </div>
      <div className="stack" style={{ gap: 4 }}>
        {[...i.reasons.map(r => [r.rule, r.text]), ...i.partnerWhy.map(w => ['Partner', w])].map(([rule, text]) => (
          <span key={text} className="small" style={{ lineHeight: 1.4 }}>
            <b style={{ color: 'var(--ink)' }}>{rule}.</b> {text}
          </span>
        ))}
      </div>
      {/* a caution about the deal reads with the reasons, above the deal it qualifies */}
      {i.notes.map(n => (
        <span key={n} className="small" style={{ color: 'var(--warn)', fontWeight: 600 }}>
          {n}
        </span>
      ))}
      {deal('Ask', i.ask)}
      {i.settle && deal('Settle', i.settle)}
    </div>
  )
}

function ChainCard({ ch, onOpen }: { ch: Chain; onOpen: () => void }) {
  const x = useTrade()
  const step = (n: number, dl: IdeaDeal, open: boolean) => (
    <GradCard
      color={null}
      onClick={open ? () => (x.loadDeal(dl), onOpen()) : undefined}
      minHeight={0}
      style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, padding: '10px 14px', background: 'var(--surf2)' }}
    >
      <span className="row small" style={{ justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontWeight: 700 }}>
          {n === 1 ? '1 · Send' : '2 · Then offer'} · {x.teamName(dl.partner)}
        </span>
        <span className="num mute">
          You {signed(dl.verdict.em)} · Them {signed(dl.verdict.et)}
        </span>
      </span>
      <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35 }}>{dealText(dl)}</span>
    </GradCard>
  )
  const a = ch.first.give[0]
  return (
    <div className="gcard" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10, padding: '14px 16px', ['--tile' as string]: assetColor(a) }}>
      <div className="row" style={{ gap: 10 }}>
        <AssetFace a={a} />
        <Stack2 title={`${assetName(a)} → ${ch.first.get[0].name} → ${ch.second.get.map(g => g.name).join(' + ')}`} size={15} sub={`You ${signed(ch.total)} over both steps · selling ${a.name} directly: ${signed(ch.direct)}`} subStyle={{ fontSize: 12 }} />
      </div>
      <div className="stack" style={{ gap: 4 }}>
        {ch.why.map(w => (
          <span key={w} className="small" style={{ lineHeight: 1.4 }}>
            <b style={{ color: 'var(--ink)' }}>Why it works.</b> {w}
          </span>
        ))}
      </div>
      {step(1, ch.first, true)}
      {step(2, ch.second, false)}
    </div>
  )
}

/** Vacuum: search any player or pick on the left, add it to a side; the two lenses on the right. */
function VacuumView() {
  const x = useTrade()
  const [q, setQ] = useState('')
  const { vac, vacVerdict: v } = x
  const hits = useMemo(() => {
    const n = q.trim().toLowerCase()
    const on = new Set([...vac.a, ...vac.b].map(a => a.id))
    return x.vacuumPool
      .filter(a => !on.has(a.id) && (!n || a.name.toLowerCase().includes(n)))
      .sort((a, b) => b.sheet - a.sheet)
      .slice(0, 40)
  }, [q, x.vacuumPool, vac.a.length, vac.b.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const txt = vacuumText(v)
  const where = (a: Asset) => (a.owner ? x.teamName(a.owner) : 'Free agent')
  const lensTile = (k: string, l: { a: number; b: number; diff: number }, w: Side) => (
    <StatTile
      k={k}
      v={w === 'even' ? 'Even' : `${w.toUpperCase()} +${kfmt(Math.abs(l.diff))}`}
      sub={`A gets ${kfmt(l.a)} · B gets ${kfmt(l.b)}`}
      size={26}
      bg="var(--surf2)"
      color={w === 'even' ? undefined : 'var(--pos)'}
    />
  )
  const vals = (a: Asset) => (
    <span className="num small" style={{ textAlign: 'right', lineHeight: 1.3 }}>
      <b>{kfmt(a.sheet)}</b>
      <br />
      <span className="mute">{a.market == null ? 'no mkt' : kfmt(a.market)}</span>
    </span>
  )
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.2fr)', gap: 20, alignItems: 'start' }}>
      <div className="stack" style={{ gap: 8 }}>
        <label className="search-pill" style={{ width: '100%' }}>
          <Icon name="search" size={18} stroke={2} style={{ color: 'var(--mute)' }} />
          <input autoFocus placeholder="Any player or pick" value={q} onChange={e => setQ(e.target.value)} />
        </label>
        <div className="row small mute" style={{ padding: '0 4px', gap: 10, justifyContent: 'space-between' }}>
          <span>Add each player or pick to the side that gets it.</span>
          {/* names the two figures on every row: the 96px on the right is the A and B buttons */}
          <span style={{ paddingRight: 96, textAlign: 'right', flex: 'none' }}>
            <b style={{ color: 'var(--ink)' }}>Sheet</b> over market
          </span>
        </div>
        {hits.map(a => (
          <GradCard key={a.id} color={assetColor(a)} minHeight={56} style={{ gap: 10, padding: '6px 8px 6px 10px', borderRadius: 6 }}>
            <AssetFace a={a} />
            <Stack2 title={assetName(a)} size={14} sub={`${assetMeta(a)} · ${where(a)}`} subStyle={{ fontSize: 12 }} />
            {vals(a)}
            <Btn size="sm" label="A" onClick={() => x.vacAdd(a.id, 'a')} style={{ minWidth: 40 }} />
            <Btn size="sm" label="B" onClick={() => x.vacAdd(a.id, 'b')} style={{ minWidth: 40 }} />
          </GradCard>
        ))}
        {hits.length === 0 && <div className="card mute small">No player or pick matches “{q}”.</div>}
      </div>

      <div className="sticky hero" style={{ padding: 22, gap: 16 }}>
        <div className="stack" style={{ gap: 6 }}>
          <div style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.1, color: `var(--${txt.tone === 'mute' ? 'ink' : txt.tone})` }}>{txt.title}</div>
          <span className="sub">{txt.line}</span>
        </div>
        {v && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {lensTile('Sheet', v.sheet, v.sheetWinner)}
            {lensTile('Market', v.market, v.marketWinner)}
          </div>
        )}
        {(
          [
            ['Side A gets', vac.a],
            ['Side B gets', vac.b],
          ] as const
        ).map(([title, items]) => (
          <div key={title} className="stack" style={{ gap: 6 }}>
            <span style={{ fontWeight: 700 }}>{title}</span>
            {items.map(a => (
              <GradCard key={a.id} color={assetColor(a)} minHeight={52} style={{ gap: 10, padding: '4px 4px 4px 10px', borderRadius: 6 }}>
                <AssetFace a={a} size={36} />
                <Stack2 title={assetName(a)} size={14} sub={where(a)} subStyle={{ fontSize: 12 }} />
                {vals(a)}
                <button onClick={() => x.vacRemove(a.id)} aria-label={`Remove ${a.name}`} style={{ width: 34, height: 34, borderRadius: 6, color: 'var(--mute)', fontSize: 18, textAlign: 'center' }}>
                  ×
                </button>
              </GradCard>
            ))}
            {items.length === 0 && <div className="dashed">Add from the search on the left</div>}
          </div>
        ))}
        {v && v.unpriced.length > 0 && (
          <Notice bg="var(--surf2)" message={`No market price for ${v.unpriced.map(a => a.name).join(', ')}: the market lens uses the sheet’s value for them.`} />
        )}
        {(vac.a.length > 0 || vac.b.length > 0) && <Btn size="lg" label="Clear" onClick={x.vacClear} />}
        <span className="small mute">
          Vacuum ignores teams: no partner, no demand, no roster spots. It scores the two sides twice, once on your sheet’s values and once on KeepTradeCut’s prices, both in this
          league’s scoring. One star counts for more than a bundle with the same total.
        </span>
      </div>
    </div>
  )
}
