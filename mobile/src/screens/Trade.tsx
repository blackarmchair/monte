// Trade: three tabs. Build is who you're trading with (tap to change), then You give and You get as
// asset cards, each with an "Add from …" picker. Ideas is the strategy against the market: your
// direction, then what to sell and what to buy, each with its rule and an ask / settle deal that
// opens in Build, then chains (two linked trades through a team that values the middle player less
// than another does). Vacuum scores any two sides of players and picks, rostered or not, on the sheet's
// sheet and on the market, with no teams at all. A verdict bar floats above the tab bar while the trade has anything in it;
// Review opens the full read and the send.
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Linking, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { vacuumText, type Asset, type Side } from '@monte/core/tradeMath'
import { verdictText } from '@monte/core/tradeView'
import { staleSheetNote } from '@monte/core/inbox'
import { deadlineNote, MODE_LABEL, PHASE_LINE, type Chain, type Idea, type IdeaDeal, type Mode, type Suggestions as Suggested } from '@monte/core/strategy'
import { monte } from '@/lib/monte'
import { usePull } from '@/lib/refresh'
import { useApp } from '@/lib/store'
import { assetMeta, marketTag, mineOf, useTrade, type VerdictTone } from '@/lib/trade'
import { Btn, Card, Check, ErrorBox, Field, GradCard, Headshot, HeatTiles, kfmt, Loading, NeedsSheet, Notice, Pills, Row, Section, Slider, Tabs, Tag, StatTile, Stack2, T, TeamAvatar, num, signed, useKeyboardHeight, useTopOnFocus } from '@/ui/kit'
import { useOverlay } from '@/ui/overlay'
import { font, heat, nflColor, R, teamColor, useTheme, type Palette } from '@/ui/theme'
import SleeperConnect from './SleeperConnect'

const toneColor = (t: Palette, tone: VerdictTone) => t[tone]
/** Position change in the review that reads as fully good or bad. */
const POS_SCALE = 8000

/** Players carry their NFL colour; picks their original team's. */
const assetColor = (t: Palette, a: Asset) => (a.kind === 'pick' ? teamColor(a.originalOwner ?? 1) : nflColor(t, a.team))
const assetName = (a: Asset) => (a.kind === 'pick' && a.slot ? `${a.name.split(' · ')[0]} (${a.slot})` : a.name)

export default function Trade() {
  const t = useTheme()
  const { sheet, openPlayer } = useApp()
  const { openSheet } = useOverlay()
  const x = useTrade()
  const scroll = useTopOnFocus<ScrollView>()
  const pull = usePull()
  const { d, res, partner, give, get, count } = x
  // With the keyboard up, leave room under the content so a field near the bottom can scroll clear of it.
  const kb = useKeyboardHeight()
  const { height: screenH } = useWindowDimensions()

  // Ideas first when there is nothing being built.
  const [tab, setTab] = useState<'build' | 'ideas' | 'vacuum'>(count === 0 ? 'ideas' : 'build')
  // A counter arrives from League with this screen possibly on another tab.
  useEffect(() => {
    if (x.counter) setTab('build')
  }, [x.counter?.transactionId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!sheet) return <NeedsSheet />

  const partnerName = partner == null ? null : x.teamName(partner)
  // Options for the side still empty: deals you both gain from, else the closest Monte can find.
  const suggestions = useMemo(() => x.getSuggestions(), [x.assets, give.map(a => a.id).join(), get.map(a => a.id).join(), partner, x.direction.mode]) // eslint-disable-line react-hooks/exhaustive-deps
  const sides = [
    { side: 'give' as const, title: 'You give', items: give, add: 'Add from your roster', ok: true, open: () => openSheet(<PickerSheet side="give" />) },
    {
      side: 'get' as const,
      title: 'You get',
      items: get,
      add: partnerName ? `Add from ${partnerName}` : 'Choose who to trade with',
      ok: partner != null,
      open: () => openSheet(partner != null ? <PickerSheet side="get" /> : <PartnerSheet />),
    },
  ]

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        ref={scroll}
        refreshControl={pull.control}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: (count ? 110 : 28) + (kb ? kb + screenH / 2 : 0), gap: 20 }}
      >
        {res && !res.ok && <ErrorBox message={res.error} onRetry={x.load} />}
        {!res && <Loading label="Pricing every roster…" />}

        {d && (
          <Tabs
            value={tab}
            onChange={setTab}
            options={[
              { value: 'build', label: count ? `Build (${count})` : 'Build' },
              { value: 'ideas', label: 'Ideas' },
              { value: 'vacuum', label: 'Vacuum' },
            ]}
          />
        )}

        {d && staleSheetNote(d.sheet.modifiedAt) && <Notice message={staleSheetNote(d.sheet.modifiedAt)!} />}
        {d && tab !== 'vacuum' && deadlineNote(d.deadline) && <Notice message={deadlineNote(d.deadline)!} tone={d.deadline.closed ? 'warn' : 'acc'} />}

        {d && tab === 'vacuum' && <VacuumView scroll={scroll} />}

        {d && tab === 'ideas' && <IdeasView onOpen={() => setTab('build')} />}

        {d && tab === 'build' && (
          <>
            <GradCard color={partner != null ? teamColor(partner) : null} minHeight={72} onPress={() => openSheet(<PartnerSheet />)} style={{ borderRadius: 6, paddingHorizontal: 16 }}>
              {partner != null && <TeamAvatar rid={partner} name={partnerName ?? ''} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <T v="small" c="ink2">
                  Trading with
                </T>
                <T v="bold" size={18} lines={1}>
                  {partnerName ?? 'Choose a team'}
                </T>
              </View>
              <T v="semi" size={14} c="acc">
                {partner == null ? 'Choose' : 'Change'}
              </T>
            </GradCard>

            {sides.map(s => (
              <View key={s.title} style={{ gap: 8 }}>
                <Section
                  title={s.title}
                  right={
                    <T size={14} c="mute" num>
                      {s.items.length ? num(s.items.reduce((sum, a) => sum + mineOf(a), 0)) : ''}
                    </T>
                  }
                />
                {suggestions?.side === s.side && <Suggestions s={suggestions} />}
                {s.items.map(a => (
                  <AssetCard key={a.id} a={a} onOpen={a.kind === 'player' ? () => openPlayer(a.id, a.name) : undefined} onRemove={() => x.remove(a.id)} />
                ))}
                <Pressable
                  onPress={s.open}
                  style={({ pressed }) => ({ minHeight: 52, borderRadius: R.card, backgroundColor: t.surf, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: pressed ? 0.8 : 1 })}
                >
                  <Text style={{ fontFamily: font.sans, fontSize: 20, lineHeight: 22, color: s.ok ? t.ink : t.mute }}>+</Text>
                  <Text style={{ fontFamily: font.sansSemi, fontSize: 15, color: s.ok ? t.ink : t.mute }}>{s.add}</Text>
                </Pressable>
              </View>
            ))}
            <T v="small" c="mute">
              Your side is the sheet; theirs is the market, blended by Market influence (in Review). Verdicts use effective value: one star beats a bundle of the
              same raw total.
            </T>
          </>
        )}
      </ScrollView>

      {count > 0 && (
        <View
          style={{
            position: 'absolute',
            left: 12,
            right: 12,
            bottom: 12,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            minHeight: 68,
            paddingVertical: 10,
            paddingLeft: 18,
            paddingRight: 10,
            borderRadius: 6,
            backgroundColor: t.surf2,
            shadowColor: '#000',
            shadowOpacity: 0.4,
            shadowRadius: 30,
            shadowOffset: { width: 0, height: 10 },
            elevation: 12,
          }}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <T v="bold" size={18} color={toneColor(t, x.tone)} lines={1}>
              {x.label}
            </T>
            <T v="small" c="ink2" num>
              You {x.verdict ? signed(x.verdict.em) : '—'} · Them {x.verdict ? signed(x.verdict.et) : '—'}
            </T>
          </View>
          <Btn kind="primary" label="Review" onPress={() => openSheet(<TradeSheet />)} style={{ minHeight: 46 }} />
        </View>
      )}
    </View>
  )
}

/** Build's options for the empty side: tap one to load it. With `guess`, none is a clear gain for you that they'd take, so these are the closest. */
function Suggestions({ s }: { s: Suggested }) {
  const t = useTheme()
  const x = useTrade()
  const { side, deals, guess } = s
  const fixed = (side === 'get' ? x.give : x.get).map(a => a.name).join(' + ')
  return (
    <Card gap={8} pad={12}>
      <T v="bold">{guess ? 'Closest Monte can find' : side === 'get' ? 'What you could get' : 'What you could give'}</T>
      {guess && (
        <T v="small" c="mute">
          {deals.length
            ? `${side === 'get' ? `No deal for ${fixed}${x.partner != null ? ` with ${x.teamName(x.partner)}` : ''}` : `Nothing of yours for ${fixed}`} is a clear gain for you that they would take too. ${deals.length === 1 ? 'This comes' : 'These come'} nearest: whoever does worse out of it does least badly. A place to start, not a deal to send as it is.`
            : side === 'get'
            ? `${x.partner != null ? x.teamName(x.partner) : 'Nobody'} has nothing to put against ${fixed}.`
            : `You have nothing to put against ${fixed}, leaving out picks the strategy says to hold.`}
        </T>
      )}
      {deals.map(dl => {
        const v = verdictText(dl.verdict)
        return (
          <Pressable
            key={[dl.partner, ...dl[side].map(a => a.id)].join()}
            onPress={() => x.loadDeal(dl)}
            accessibilityRole="button"
            style={({ pressed }) => ({ minHeight: 44, gap: 2, paddingVertical: 10, paddingHorizontal: 12, borderRadius: R.card, backgroundColor: t.surf2, opacity: pressed ? 0.8 : 1 })}
          >
            <Row gap={8}>
              <T v="smallSemi" color={toneColor(t, v.tone)} lines={1} style={{ flex: 1 }}>
                {v.label}
                {side === 'get' ? ` · ${x.teamName(dl.partner)}` : ''}
              </T>
              <T v="small" c="mute" num>
                You {signed(dl.verdict.em)} · Them {signed(dl.verdict.et)}
              </T>
            </Row>
            <T v="semi" size={15}>
              {side === 'get' ? 'Get' : 'Give'} {dl[side].map(a => assetName(a)).join(' + ')}
            </T>
          </Pressable>
        )
      })}
    </Card>
  )
}

function AssetFace({ a, size = 42 }: { a: Asset; size?: number }) {
  const t = useTheme()
  if (a.kind === 'player') return <Headshot id={a.id} name={a.name} size={size} />
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.surf2, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: font.sansBold, fontSize: 12, color: t.ink2 }}>R{a.round}</Text>
    </View>
  )
}

function AssetCard({ a, onOpen, onRemove }: { a: Asset; onOpen?: () => void; onRemove: () => void }) {
  const t = useTheme()
  const x = useTrade()
  return (
    <GradCard color={assetColor(t, a)} minHeight={64} style={{ paddingVertical: 8, paddingLeft: 12, paddingRight: 6 }}>
      <AssetFace a={a} />
      <Pressable onPress={onOpen} disabled={!onOpen} style={{ flex: 1, minWidth: 0 }} accessibilityLabel={onOpen ? `Open ${a.name}` : undefined}>
        <Stack2 title={assetName(a)} sub={assetMeta(a)} />
      </Pressable>
      <T v="bold" num>
        {x.num(a, num)}
      </T>
      <Pressable onPress={onRemove} hitSlop={4} accessibilityLabel={`Remove ${a.name}`} style={{ width: 40, height: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: font.sans, fontSize: 20, color: t.mute }}>×</Text>
      </Pressable>
    </GradCard>
  )
}

/** Trade with: every other team; the current partner is checked. */
function PartnerSheet() {
  const x = useTrade()
  const { closeSheet } = useOverlay()
  return (
    <View style={{ gap: 8 }}>
      <T v="bold" size={20} style={{ paddingBottom: 4 }}>
        Trade with
      </T>
      {(x.d?.teams ?? [])
        .filter(tm => tm.roster_id !== x.me)
        .map(tm => (
          <GradCard
            key={tm.roster_id}
            color={teamColor(tm.roster_id)}
            minHeight={62}
            onPress={() => {
              x.setPartner(tm.roster_id)
              closeSheet()
            }}
          >
            <TeamAvatar rid={tm.roster_id} name={tm.name} size={42} />
            <Stack2 title={tm.name} sub={`${tm.wins}-${tm.losses}${tm.full ? ' · roster full' : ''}`} />
            <Check on={tm.roster_id === x.partner} />
          </GradCard>
        ))}
    </View>
  )
}

/** Add from a roster: check assets in and out of the trade, then Done. */
function PickerSheet({ side }: { side: 'give' | 'get' }) {
  const t = useTheme()
  const x = useTrade()
  const { trade } = useApp()
  const { closeSheet } = useOverlay()
  const rows = side === 'give' ? x.mine : x.assets.filter(a => a.owner === x.partner).sort((a, b) => mineOf(b) - mineOf(a))
  const on = (id: string) => trade.give.includes(id) || trade.get.includes(id)
  return (
    <View style={{ gap: 8 }}>
      <T v="bold" size={20} style={{ paddingBottom: 4 }}>
        {side === 'give' ? 'Your roster' : x.teamName(x.partner)}
      </T>
      {rows.length === 0 && (
        <T c="mute" size={14}>
          Nothing tradeable here.
        </T>
      )}
      {rows.map(a => {
        const tag = marketTag(a, a.owner === x.me)
        return (
          <GradCard key={a.id} color={assetColor(t, a)} minHeight={62} onPress={() => x.toggle(a.id)} accessibilityLabel={`${on(a.id) ? 'Remove' : 'Add'} ${a.name}`}>
            <AssetFace a={a} />
            <Stack2 title={assetName(a)} sub={`${assetMeta(a)}${tag.label !== 'No market' ? ` · ${tag.label}` : ''}`} />
            <T v="bold" size={14} num>
              {x.num(a)}
            </T>
            <Check on={on(a.id)} off={t.surf2} />
          </GradCard>
        )
      })}
      <Btn full size="lg" kind="primary" label="Done" onPress={closeSheet} style={{ marginTop: 8 }} />
    </View>
  )
}

type Step = 'review' | 'connect' | 'confirm' | 'sending' | 'sent'

/** Trade review: verdict, both sides' value, roster-full and fit warnings, your roster by
 *  position after, Market influence; then send it in Sleeper (connect if needed, confirm, sent). */
function TradeSheet() {
  const t = useTheme()
  const { context, settings, guest, hide } = useApp()
  const { closeSheet, showToast } = useOverlay()
  const x = useTrade()
  const [step, setStep] = useState<Step>('review')
  const [error, setError] = useState<string | null>(null)
  const [mismatch, setMismatch] = useState<string | null>(null)
  const v = x.verdict
  const partnerName = x.teamName(x.partner)
  const canSend = !!v && x.partner != null && x.me != null && !!context && !x.d?.deadline.closed

  const send = async () => {
    if (!canSend) return
    setStep('sending')
    setError(null)
    const side = (as: Asset[]) => ({
      players: as.filter(a => a.kind === 'player').map(a => a.id),
      picks: as.filter(a => a.kind === 'pick').map(a => ({ season: a.season!, round: a.round!, originalRosterId: a.originalOwner! })),
    })
    const r = await monte.proposeTrade({ leagueId: context!.league.league_id, myRosterId: x.me!, partnerRosterId: x.partner!, give: side(x.give), get: side(x.get), ...(x.counter ? { counter: { transactionId: x.counter.transactionId, leg: x.counter.leg } } : {}) })
    if (r.ok) {
      setMismatch(r.value.mismatch)
      return setStep('sent')
    }
    setError(r.error)
    setStep(r.needsConnect ? 'connect' : 'confirm')
  }

  if (step === 'connect')
    return (
      <View style={{ gap: 14 }}>
        <T v="title">Connect Sleeper</T>
        {error && <ErrorBox message={error} />}
        <SleeperConnect
          onDone={() => {
            setError(null)
            setStep('confirm')
          }}
        />
        <Btn kind="link" label="Back to the trade" onPress={() => setStep('review')} />
      </View>
    )

  if (step === 'confirm' || step === 'sending')
    return (
      <View style={{ gap: 14 }}>
        <T v="head">Send this {x.counter ? 'counter' : 'offer'} to {partnerName}?</T>
        {(
          [
            ['You give', x.give],
            ['You get', x.get],
          ] as const
        ).map(([k, as]) => (
          <Card key={k} gap={4}>
            <T v="small" c="mute">
              {k}
            </T>
            {as.map(a => (
              <T key={a.id} v="semi">
                {assetName(a)}
              </T>
            ))}
          </Card>
        ))}
        <Notice message={`${x.counter ? `This rejects ${partnerName}'s offer and sends yours in its place. ` : ''}This goes to ${partnerName}'s manager as soon as you tap Send. If your league has no trade review period, their accepting it completes the trade.`} />
        {error && <ErrorBox message={error} />}
        <Btn full size="lg" kind="primary" label={step === 'sending' ? 'Sending…' : x.counter ? 'Send counter' : 'Send offer'} disabled={step === 'sending'} onPress={send} />
        <Btn full size="lg" label="Back" disabled={step === 'sending'} onPress={() => setStep('review')} />
        {!!settings?.sleeperLink && (
          <T v="small" c="mute">
            Sending as {settings.sleeperLink.name || 'you'} on Sleeper.
          </T>
        )}
      </View>
    )

  if (step === 'sent')
    return (
      <View style={{ gap: 14 }}>
        <T v="head" color={t.pos}>
          {x.counter ? 'Counter' : 'Offer'} sent to {partnerName}.
        </T>
        <T c="ink2">It's waiting in Sleeper for their answer. You can withdraw it there.</T>
        {mismatch && <Notice message={mismatch} />}
        {context && <Btn full size="lg" label="Open in Sleeper ↗" onPress={() => void Linking.openURL(`https://sleeper.com/leagues/${context.league.league_id}/trades`)} />}
        <Btn
          full
          size="lg"
          kind="primary"
          label="Done"
          onPress={() => {
            x.clear()
            closeSheet()
            showToast(`Offer sent to ${partnerName}`)
          }}
        />
      </View>
    )

  return (
    <View style={{ gap: 16 }}>
      <T v="bold" size={28} color={toneColor(t, x.tone)} style={{ lineHeight: 31 }}>
        {x.label}
      </T>
      <Row gap={8}>
        <StatTile k="You" v={v ? signed(v.em) : '—'} color={v ? (v.em >= 0 ? t.pos : t.neg) : undefined} />
        <StatTile k="Them" v={v ? signed(v.et) : '—'} color={v ? (v.et >= 0 ? t.pos : t.neg) : undefined} />
      </Row>
      {x.extra > 0 && x.d && (
        <Notice message={`You take on ${x.extra} extra player${x.extra === 1 ? '' : 's'} on a full roster, so someone gets cut (−${num(x.d.spotCost)} each).`} />
      )}
      {x.fitWarnings.map(w => (
        <Notice key={w} message={w} />
      ))}
      {x.theirView.length > 0 && (
        <View style={{ gap: 2 }}>
          <T v="bold" size={13}>
            How they see it
          </T>
          {x.theirView.map(w => (
            <T key={w} v="small" c="mute">
              {w}
            </T>
          ))}
        </View>
      )}
      {x.partner != null && (
        <View style={{ gap: 2 }}>
          <T v="bold" size={13}>
            How to pitch it
          </T>
          {x.pitch == null && (
            <T v="small" c="mute">
              Reading how they trade in their other leagues…
            </T>
          )}
          {x.pitch?.length === 0 && (
            <T v="small" c="mute">
              Nothing in how they trade elsewhere bears on this offer.
            </T>
          )}
          {x.pitch?.slice(0, 6).map(p => (
            <T key={p.text} v="small" c={p.tone === 'good' ? 'pos' : p.tone === 'warn' ? 'warn' : 'mute'}>
              {p.text}
            </T>
          ))}
        </View>
      )}

      <T v="bold" size={16}>
        Your roster after
      </T>
      <HeatTiles
        size={14}
        items={x.groups.map(g => {
          const delta = Math.round(g.after - g.before)
          return {
            k: g.g,
            v: delta ? `${delta > 0 ? '+' : '−'}${kfmt(Math.abs(delta))}` : '–',
            colors: delta ? heat(t, 0.5 + Math.max(-0.5, Math.min(0.5, delta / POS_SCALE))) : { bg: t.surf, fg: t.mute },
          }
        })}
      />

      <Row gap={10}>
        <T size={14} c="ink2">
          Market influence
        </T>
        <Slider value={Math.round(x.beta * 100)} min={0} max={100} step={5} onChange={val => x.setBeta(val / 100)} onDone={val => x.commitBeta(val / 100)} />
        <T v="bold" size={14} num style={{ width: 44, textAlign: 'right' }}>
          {Math.round(x.beta * 100)}%
        </T>
      </Row>
      <T v="small" c="mute">
        Their side is the market ({x.d?.market.source ?? 'KeepTradeCut'}), blended toward the sheet as you lower this: how much your league trades like the market.
      </T>
      {x.counter && <Notice tone="acc" message={`Countering ${partnerName}'s offer. Change anything, then send: it replaces theirs.`} />}
      {guest && (
        <T v="small" c="mute">
          A guest’s trade stays here: pass it on to {hide ? 'them' : guest.name}. Monte only sends your own.
        </T>
      )}
      <Row gap={8}>
        {!guest && <Btn
          size="lg"
          kind="primary"
          label={x.counter ? 'Send counter in Sleeper' : 'Send in Sleeper'}
          disabled={!canSend}
          style={{ flex: 1 }}
          onPress={() => {
            setError(null)
            setStep(settings?.sleeperLink ? 'confirm' : 'connect')
          }}
        />}
        <Btn
          size="lg"
          label="Clear"
          onPress={() => {
            x.clear()
            closeSheet()
          }}
        />
      </Row>
    </View>
  )
}

const MODES: Mode[] = ['contend', 'middle', 'rebuild']
// A pick is named as Build names it ("2027 2nd (2.09)"), and the sentence ends on one full stop even after a "Jr.".
const listed = (xs: Asset[]) => xs.map(assetName).join(' + ').replace(/\.$/, '')
const dealText = (dl: IdeaDeal) => `Give ${listed(dl.give)}. Get ${listed(dl.get)}.`

/** Ideas: your direction (auto or set), then Sell and Buy. */
function IdeasView({ onOpen }: { onOpen: () => void }) {
  const t = useTheme()
  const x = useTrade()
  const { direction, d } = x
  const ideas = useMemo(() => x.getIdeas(), [x.assets, direction.mode]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null
  return (
    <View style={{ gap: 20 }}>
      <Card gap={10}>
        <T v="bold" size={20}>
          You’re {direction.mode === 'middle' ? 'in between' : direction.mode === 'contend' ? 'contending' : 'rebuilding'}
        </T>
        <Pills
          wrap
          small
          track={t.surf2}
          value={direction.override ?? 'auto'}
          onChange={v => x.setMode(v === 'auto' ? null : (v as Mode))}
          options={[{ value: 'auto', label: `Auto: ${MODE_LABEL[direction.auto.mode]}` }, ...MODES.map(m => ({ value: m, label: MODE_LABEL[m] }))]}
        />
        <T v="small" c="ink2">
          {direction.override ? `Set by you. Auto would say ${MODE_LABEL[direction.auto.mode]}${direction.auto.why ? ` (${direction.auto.why})` : ''}.` : (w => w.charAt(0).toUpperCase() + w.slice(1))(direction.auto.why)}
        </T>
        <T v="small" c="mute">
          {PHASE_LINE[d.phase]}
        </T>
      </Card>
      <MarketInfluence />
      {(
        [
          ['Sell', ideas.sells, 'Nothing to sell right now: no asset of yours where the market pays more, or the strategy says move on, and a partner says yes.'],
          ['Buy', ideas.buys, 'Nothing to buy right now that a partner would sell for a deal you win.'],
        ] as const
      ).map(([title, list, empty]) => (
        <View key={title} style={{ gap: 8 }}>
          <Section title={title} />
          {list.length === 0 && (
            <Card>
              <T v="small" c="mute">
                {empty}
              </T>
            </Card>
          )}
          {list.map(i => (
            <IdeaCard key={i.asset.id} i={i} onOpen={onOpen} />
          ))}
        </View>
      ))}
      <View style={{ gap: 8 }}>
        <Section title="Chains" />
        {ideas.chains.length === 0 && (
          <Card>
            <T v="small" c="mute">
              No chain beats selling directly right now. That’s normal: two teams have to value the middle player differently by more than the model’s error bar.
            </T>
          </Card>
        )}
        {ideas.chains.map(ch => (
          <ChainCard key={ch.first.give[0].id} ch={ch} onOpen={onOpen} />
        ))}
        {ideas.chains.length > 0 && (
          <T v="small" c="mute">
            A chain is two ordinary trades: send the first, and only once it’s accepted offer the second. Step one is a win on its own, so you’re fine holding the middle player if the second falls through.
          </T>
        )}
      </View>
      <T v="small" c="mute">
        Ideas follow the strategy rules: values stay the board and the market, the rules pick what to shop, what to chase and who to aim at. Picks the rules say to hold never
        appear. Ask is the most you can take while they still say yes; Settle is what they clearly say yes to. Greed is good: open with the ask.
      </T>
    </View>
  )
}

/**
 * How this league prices players, saved per league (the same setting as Review's slider). At 100%
 * the other side of every idea is the market, so ideas hunt for gaps between it and your sheet; at
 * 0% your league-mates are taken to trade off the sheet too, which leaves the strategy rules, team
 * needs and the trade block. The ideas are rebuilt when the slider is let go, not while it moves.
 */
function MarketInfluence() {
  const x = useTrade()
  const [pct, setPct] = useState(Math.round(x.beta * 100))
  useEffect(() => setPct(Math.round(x.beta * 100)), [x.beta])
  const source = x.d?.market.source ?? 'KeepTradeCut'
  return (
    <Card gap={8}>
      <Row gap={10}>
        <T v="bold" size={16} style={{ flexShrink: 1 }}>
          Market influence
        </T>
        <View style={{ flex: 1 }} />
        <T v="bold" size={16} num>
          {pct}%
        </T>
      </Row>
      <Slider
        value={pct}
        min={0}
        max={100}
        step={5}
        onChange={setPct}
        onDone={v => {
          x.setBeta(v / 100)
          x.commitBeta(v / 100)
        }}
      />
      <T v="small" c="ink2">
        {pct === 0
          ? 'This league trades off the sheet, as you do. Ideas come from the strategy rules, team needs and the trade block, with nothing built on the market disagreeing with the sheet.'
          : pct === 100
          ? `This league prices players like the market (${source}). Ideas look for where it and your sheet disagree.`
          : `This league prices players ${pct}% like the market (${source}) and ${100 - pct}% like your sheet.`}
      </T>
      <T v="small" c="mute">
        Set it per league: low where your league-mates use the same sheet, high where they trade off market values. It also prices their side of a trade you build.
      </T>
    </Card>
  )
}

function IdeaCard({ i, onOpen }: { i: Idea; onOpen: () => void }) {
  const t = useTheme()
  const x = useTrade()
  const { openPlayer, onBlock } = useApp()
  const a = i.asset
  const deal = (label: string, dl: IdeaDeal) => (
    <Card
      key={label}
      gap={4}
      pad={12}
      style={{ backgroundColor: t.surf2 }}
      onPress={() => {
        x.loadDeal(dl)
        onOpen()
      }}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <T v="bold" size={13} lines={1} style={{ flexShrink: 1 }}>
          {label} · {x.teamName(dl.partner)}
        </T>
        <T v="small" c="mute" num>
          <T v="smallSemi" num>
            You {signed(dl.verdict.em)}
          </T>{' '}
          · Them {signed(dl.verdict.et)}
        </T>
      </Row>
      <T v="semi" size={15}>
        {dealText(dl)}
      </T>
    </Card>
  )
  return (
    <GradCard color={assetColor(t, a)} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
      <Row gap={12}>
        <AssetFace a={a} />
        <Pressable onPress={a.kind === 'player' ? () => openPlayer(a.id, a.name) : undefined} disabled={a.kind !== 'player'} style={{ flex: 1, minWidth: 0 }}>
          <Stack2 title={assetName(a)} sub={`${assetMeta(a)}${i.kind === 'buy' ? ` · ${x.teamName(a.owner)}` : ''}`} />
        </Pressable>
        {i.kind === 'buy' && a.kind === 'player' && onBlock(a.id) && <Tag label="Block" tone="acc" />}
        <T v="bold" num>
          {x.num(a)}
        </T>
      </Row>
      <View style={{ gap: 4 }}>
        {[...i.reasons.map(r => [r.rule, r.text]), ...i.partnerWhy.map(w => ['Partner', w])].map(([rule, text]) => (
          <T key={text} v="small" c="ink2">
            <T v="small" c="ink" style={{ fontFamily: font.sansBold }}>
              {rule}.
            </T>{' '}
            {text}
          </T>
        ))}
      </View>
      {deal('Ask', i.ask)}
      {i.settle && deal('Settle', i.settle)}
      {i.notes.map(n => (
        <T key={n} v="small" c="warn">
          {n}
        </T>
      ))}
    </GradCard>
  )
}

function ChainCard({ ch, onOpen }: { ch: Chain; onOpen: () => void }) {
  const t = useTheme()
  const x = useTrade()
  const step = (n: number, dl: IdeaDeal, open: boolean) => (
    <Card
      key={n}
      gap={4}
      pad={12}
      style={{ backgroundColor: t.surf2 }}
      onPress={
        open
          ? () => {
              x.loadDeal(dl)
              onOpen()
            }
          : undefined
      }
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <T v="bold" size={13} lines={1} style={{ flexShrink: 1 }}>
          {n === 1 ? '1 · Send' : '2 · Then offer'} · {x.teamName(dl.partner)}
        </T>
        <T v="small" c="mute" num>
          You {signed(dl.verdict.em)} · Them {signed(dl.verdict.et)}
        </T>
      </Row>
      <T v="semi" size={15}>
        {dealText(dl)}
      </T>
    </Card>
  )
  const a = ch.first.give[0]
  return (
    <GradCard color={assetColor(t, a)} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
      <Row gap={12}>
        <AssetFace a={a} />
        <Stack2 title={`${assetName(a)} → ${ch.first.get[0].name} → ${ch.second.get.map(g => g.name).join(' + ')}`} sub={`You ${signed(ch.total)} over both · direct ${signed(ch.direct)}`} />
      </Row>
      <View style={{ gap: 4 }}>
        {ch.why.map(w => (
          <T key={w} v="small" c="ink2">
            <T v="small" c="ink" style={{ fontFamily: font.sansBold }}>
              Why it works.
            </T>{' '}
            {w}
          </T>
        ))}
      </View>
      {step(1, ch.first, true)}
      {step(2, ch.second, false)}
    </GradCard>
  )
}

/** Vacuum: the two lenses on top, both sides, then search any player or pick to add. */
function VacuumView({ scroll }: { scroll: RefObject<ScrollView | null> }) {
  const t = useTheme()
  const x = useTrade()
  const { showToast } = useOverlay()
  const [q, setQ] = useState('')
  // Focusing the search lifts it to the top of the screen, so its results show between it and the keyboard.
  const addRef = useRef<View>(null)
  const lift = () => {
    const sv = scroll.current
    // The content view, as a ref on the new architecture (untyped) or a node handle on the old.
    const inner = (sv as any)?.getInnerViewRef?.() ?? sv?.getInnerViewNode()
    if (!sv || !inner || !addRef.current) return
    addRef.current.measureLayout(inner as any, (_x, y) => sv.scrollTo({ y: Math.max(0, y - 8), animated: true }))
  }
  const { vac, vacVerdict: v } = x
  const hits = useMemo(() => {
    const n = q.trim().toLowerCase()
    const on = new Set([...vac.a, ...vac.b].map(a => a.id))
    return x.vacuumPool
      .filter(a => !on.has(a.id) && (!n || a.name.toLowerCase().includes(n)))
      .sort((a, b) => b.sheet - a.sheet)
      .slice(0, 25)
  }, [q, x.vacuumPool, vac.a.length, vac.b.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const txt = vacuumText(v)
  const where = (a: Asset) => (a.owner ? x.teamName(a.owner) : 'Free agent')
  const lensTile = (k: string, l: { a: number; b: number; diff: number }, w: Side) => (
    <StatTile k={k} v={w === 'even' ? 'Even' : `${w.toUpperCase()} +${kfmt(Math.abs(l.diff))}`} sub={`A ${kfmt(l.a)} · B ${kfmt(l.b)}`} size={22} color={w === 'even' ? undefined : t.pos} />
  )
  const vals = (a: Asset) => (
    <View style={{ alignItems: 'flex-end' }}>
      <T v="bold" size={14} num>
        {kfmt(a.sheet)}
      </T>
      <T v="small" c="mute" num>
        {a.market == null ? 'no mkt' : kfmt(a.market)}
      </T>
    </View>
  )
  return (
    <View style={{ gap: 16 }}>
      <Card gap={10}>
        <T v="bold" size={22} color={txt.tone === 'mute' ? undefined : t[txt.tone]}>
          {txt.title}
        </T>
        <T v="small" c="ink2">
          {txt.line}
        </T>
        {v && (
          <Row gap={8}>
            {lensTile('Sheet', v.sheet, v.sheetWinner)}
            {lensTile('Market', v.market, v.marketWinner)}
          </Row>
        )}
      </Card>
      {(
        [
          ['Side A gets', vac.a],
          ['Side B gets', vac.b],
        ] as const
      ).map(([title, items]) => (
        <View key={title} style={{ gap: 8 }}>
          <Section title={title} />
          {items.map(a => (
            <GradCard key={a.id} color={assetColor(t, a)} minHeight={60} style={{ paddingVertical: 8, paddingLeft: 12, paddingRight: 6 }}>
              <AssetFace a={a} />
              <Stack2 title={assetName(a)} sub={where(a)} />
              {vals(a)}
              <Pressable onPress={() => x.vacRemove(a.id)} hitSlop={4} accessibilityLabel={`Remove ${a.name}`} style={{ width: 40, height: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: font.sans, fontSize: 20, color: t.mute }}>×</Text>
              </Pressable>
            </GradCard>
          ))}
          {items.length === 0 && (
            <Card>
              <T v="small" c="mute">
                Add from the search below
              </T>
            </Card>
          )}
        </View>
      ))}
      {v && v.unpriced.length > 0 && <Notice message={`No market price for ${v.unpriced.map(a => a.name).join(', ')}: the market lens uses the sheet’s value for them.`} />}
      {(vac.a.length > 0 || vac.b.length > 0) && <Btn label="Clear" onPress={x.vacClear} />}
      <View ref={addRef} style={{ gap: 8 }}>
        <Section
          title="Add"
          // names the two figures on every row below
          right={
            <T v="small" c="mute">
              <T v="smallSemi">Sheet</T> over market
            </T>
          }
        />
        <Field placeholder="Any player or pick" value={q} onChangeText={setQ} onFocus={() => setTimeout(lift, 250)} />
        {hits.map(a => (
          <GradCard key={a.id} color={assetColor(t, a)} minHeight={60} style={{ paddingVertical: 8, paddingLeft: 12, paddingRight: 8, gap: 8 }}>
            <AssetFace a={a} size={38} />
            <Stack2 title={assetName(a)} sub={`${assetMeta(a)} · ${where(a)}`} />
            {vals(a)}
            {/* 44pt targets with air between them; the sides are a scroll away, so a toast confirms where he went */}
            <Btn
              size="sm"
              label="A"
              style={{ minWidth: 44, minHeight: 44, paddingHorizontal: 0 }}
              onPress={() => {
                x.vacAdd(a.id, 'a')
                showToast(`${a.name} added to side A`)
              }}
            />
            <Btn
              size="sm"
              label="B"
              style={{ minWidth: 44, minHeight: 44, paddingHorizontal: 0, marginLeft: 4 }}
              onPress={() => {
                x.vacAdd(a.id, 'b')
                showToast(`${a.name} added to side B`)
              }}
            />
          </GradCard>
        ))}
      </View>
      <T v="small" c="mute">
        Vacuum ignores teams: no partner, no demand, no roster spots. It scores the two sides twice, once on your sheet’s values and once on KeepTradeCut’s prices, both in this league’s scoring. One star counts for more than a bundle with the same total.
      </T>
    </View>
  )
}
