// Pick odds: where your picks land. A hero with your 1st and the what-if sheet (tap next week's
// winners, the league's draft-order rule, projection error, model, seed), cards for each pick you own, then the projected order
// with a heat strip per team. Every control reruns the sim (what-if taps debounced); the sim runs
// in-process, so the old result stays on screen, dimmed, while a new one computes.
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import type { LeagueWeek } from '@monte/core/leagueWeek'
import type { BBResult, BBTeam, DraftOrderRule, LeagueContext } from '@monte/core/types'
import { describeDraftOrder, describeMaxPF, draftOrderFor, draftOrderKey, draftOrderSummary, fmtPF, maxPFFinal, NON_PLAYOFF_OPTIONS, PLAYOFF_OPTIONS, sameDraftOrder, SAME_ROUND_OPTIONS, usesMaxPF } from '@monte/core/draftOrder'
import { newSeed, sameRunParams } from '@monte/core/seed'
import { projectedSlots } from '@monte/core/slots'
import { clearWeek, forcedCount, forcedWeeks, pruneForced, toggleWinner, whatIfWeeks } from '@monte/core/whatIf'
import { monte } from '@/lib/monte'
import { useRefreshable } from '@/lib/refresh'
import { useApp, type Forced } from '@/lib/store'
import { useOverlay } from '@/ui/overlay'
import { Btn, Empty, ErrorBox, GradCard, Hero, Histogram, Loading, Row, Section, Seg, Slider, T, num, pad2 } from '@/ui/kit'
import { alpha, font, grad, mix, R, teamColor, useTheme } from '@/ui/theme'

const DEBOUNCE_MS = 350

/** Slot at which the cumulative distribution first reaches q (1-based). */
export function quantileSlot(d: number[], q: number): number {
  let c = 0
  for (let k = 0; k < d.length; k++) {
    c += d[k]
    if (c >= q - 1e-9) return k + 1
  }
  return d.length
}

/** Projected slot: the jointly most likely assignment of teams to slots. */
const slotsOf = (r: BBResult | undefined) => projectedSlots(r?.teams ?? [])
const top3 = (d: number[] | undefined) => (d ? (d[0] ?? 0) + (d[1] ?? 0) + (d[2] ?? 0) : 0)

type RunOpts = { err?: number; forced?: Forced; seed?: number; model?: 'A' | 'B'; order?: DraftOrderRule }
let timer: ReturnType<typeof setTimeout> | undefined

/** The sim's controls, shared by the tab and its sheets: settings hold error, seed, model and the
 *  league's draft-order rule; the store holds the what-if results. */
function useOddsRun() {
  const { context, settings, setSettings, runBB, forced, setForced } = useApp()
  const leagueId = context?.league.league_id
  const rule = draftOrderFor(settings, leagueId)
  const sims = settings?.sims ?? 1000
  const cur = { err: Math.max(0.02, settings?.strengthCV ?? 0.04), seed: settings?.seed ?? 1, model: settings?.model ?? ('B' as const) }
  const runNow = (o: RunOpts) => {
    clearTimeout(timer)
    runBB({ sims, strengthCV: o.err ?? cur.err, forced: o.forced ?? forced, seed: o.seed ?? cur.seed, model: o.model ?? cur.model, draftOrder: o.order ?? rule })
  }
  const setRule = (next: DraftOrderRule) => {
    if (!leagueId) return
    void setSettings({ draftOrder: { ...(settings?.draftOrder ?? {}), [leagueId]: next } })
    runNow({ order: next })
  }
  const runSoon = (o: RunOpts) => {
    clearTimeout(timer)
    timer = setTimeout(() => runNow(o), DEBOUNCE_MS)
  }
  return { sims, ...cur, rule, setRule, forced, setForced, setSettings, runNow, runSoon }
}

/** Your own 1st if you have it, else your best 1st: what the headline and the what-if readout track. */
/** The team's name in this league, not the username the sim result carries. */
const nameIn = (context: LeagueContext, t: { roster_id: number; team: string }) => context.rosters.find(r => r.roster_id === t.roster_id)?.team_name ?? t.team

function leadFirst(context: LeagueContext, result: BBResult | undefined) {
  const slotOf = slotsOf(result)
  const firsts = context.myPicks.filter(p => p.round === 1)
  const own = firsts.find(p => p.originalRosterId === context.myRosterId)
  const lead = own ?? [...firsts].sort((a, b) => (slotOf.get(a.originalRosterId) ?? 99) - (slotOf.get(b.originalRosterId) ?? 99))[0]
  const team = lead && result?.teams.find(x => x.roster_id === lead.originalRosterId)
  return { lead, team, slot: lead ? slotOf.get(lead.originalRosterId) ?? 0 : 0 }
}

export default function PickOdds() {
  const t = useTheme()
  const { context, bb: run } = useApp()
  const { openSheet } = useOverlay()
  const o = useOddsRun()
  // Pulled down: the odds again on the settings and what-ifs in place.
  useRefreshable(() => o.runNow({}))
  const result = run.result
  // The baseline only counts when it differs from the run on screen by its what-ifs alone.
  const base = run.base && (!result || sameRunParams(run.base, result)) ? run.base : result

  useEffect(() => () => clearTimeout(timer), [])
  useEffect(() => {
    if (context && !result && !run.busy && !run.error) o.runNow({})
    // A run made with what-ifs before this screen mounted: show them as set.
    if (result?.forced && Object.values(result.forced).some(w => w.length) && !Object.keys(o.forced).length) o.setForced(result.forced)
  }, [context?.league.league_id]) // eslint-disable-line react-hooks/exhaustive-deps
  // A sims change in Settings reruns once the run on screen used a different count.
  useEffect(() => {
    if (result && result.simulations !== o.sims && !run.busy) o.runNow({})
  }, [o.sims]) // eslint-disable-line react-hooks/exhaustive-deps
  // So does a run on screen made under another draft order (one saved before the rule was set).
  useEffect(() => {
    if (result && !sameDraftOrder(result.draftOrder, o.rule) && !run.busy) o.runNow({})
  }, [context?.league.league_id, draftOrderKey(o.rule)]) // eslint-disable-line react-hooks/exhaustive-deps
  // Picks for a week that has since been played come off, and the run follows.
  const openWeeks = whatIfWeeks(result)
  useEffect(() => {
    const kept = result?.whatIfs && !run.busy ? pruneForced(o.forced, openWeeks) : null
    if (kept) {
      o.setForced(kept)
      o.runNow({ forced: kept })
    }
  }, [openWeeks.map(w => w.week).join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!context) return <Loading label="Loading league…" />

  const byId = new Map(result?.teams.map(x => [x.roster_id, x]))
  const baseById = new Map(base?.teams.map(x => [x.roster_id, x]))
  const slotOf = slotsOf(result)
  // Max points for is on show when the run's draft order turns on it anywhere.
  const showPF = !!result && usesMaxPF(result.draftOrder)
  const order = result ? [...result.teams].sort((a, b) => slotOf.get(a.roster_id)! - slotOf.get(b.roster_id)!) : []
  const picks = [...context.myPicks].sort((a, b) => a.round - b.round || (slotOf.get(a.originalRosterId) ?? 99) - (slotOf.get(b.originalRosterId) ?? 99))
  const firsts = picks.filter(p => p.round === 1)
  const top3Firsts = firsts.reduce((s, p) => s + top3(byId.get(p.originalRosterId)?.slotDist), 0)
  const top3Delta = top3Firsts - firsts.reduce((s, p) => s + top3(baseById.get(p.originalRosterId)?.slotDist), 0)
  const weeks = whatIfWeeks(result?.whatIfs || result?.whatIf ? result : base)
  const nSet = forcedCount(o.forced, weeks)
  const setWeeks = forcedWeeks(o.forced, weeks)
  const me = context.myRosterId

  const { lead, team: leadTeam, slot: leadSlot } = leadFirst(context, result)
  const leadLo = leadTeam ? quantileSlot(leadTeam.slotDist, 0.1) : 0
  const leadHi = leadTeam ? quantileSlot(leadTeam.slotDist, 0.9) : 0
  const head =
    lead && leadTeam
      ? `Your ${lead.originalRosterId === me ? 'own' : `${lead.originalName}'s`} 1st ${
          leadLo === leadHi ? `is all but locked at 1.${pad2(leadLo)}` : `projects at 1.${pad2(leadSlot)}, likely ${leadLo}–${leadHi}`
        }.`
      : result
      ? `You don't own a ${context.draftSeason} 1st in this league.`
      : 'Simulating the season…'
  const dim = run.busy && !!result
  const open = (rid: number) => byId.get(rid) && openSheet(<PickSheet team={byId.get(rid)!} slot={slotOf.get(rid) ?? 0} context={context} showPF={showPF} />)

  return (
    <>
      <Hero>
        <T v="head">{head}</T>
        {result && (
          <T c="ink2">
            You own {firsts.length} first{firsts.length === 1 ? '' : 's'} in {context.draftSeason}.{firsts.length ? ` Across the sims, ${top3Firsts.toFixed(1)} of them land in the top 3 on average` : ''}
            {firsts.length && Math.abs(top3Delta) >= 0.005 ? (
              <Text style={{ color: top3Delta > 0 ? t.pos : t.neg }}>
                {' '}
                ({top3Delta > 0 ? '+' : '−'}
                {Math.abs(top3Delta).toFixed(2)})
              </Text>
            ) : null}
            {firsts.length ? '.' : ''}
          </T>
        )}
        <Btn
          label={
            weeks.length
              ? nSet
                ? `What-if: ${nSet} result${nSet === 1 ? '' : 's'} in week${setWeeks.length === 1 ? '' : 's'} ${setWeeks.join(', ')}`
                : `Try what-ifs for week${weeks.length > 1 ? `s ${weeks[0].week}–${weeks[weeks.length - 1].week}` : ` ${weeks[0].week}`}`
              : 'Simulation settings'
          }
          onPress={() => openSheet(<WhatIfSheet />)}
          style={{ marginTop: 6 }}
        />
      </Hero>

      {run.error && <ErrorBox message={`Simulation failed: ${run.error}`} onRetry={() => o.runNow({})} />}
      {!result && run.busy && <Loading label={`Simulating ${num(o.sims)} seasons…`} />}

      <View style={{ gap: 8, opacity: dim ? 0.5 : 1 }}>
        {picks.length === 0 ? (
          <Empty message={`You don't own any ${context.draftSeason} picks in this league.`} />
        ) : result ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
            {picks.map(p => {
              const team = byId.get(p.originalRosterId)
              if (!team) return null
              return (
                <Pressable
                  key={`${p.round}:${p.originalRosterId}`}
                  onPress={() => open(p.originalRosterId)}
                  style={({ pressed }) => [{ width: 128, gap: 6, padding: 14, borderRadius: R.card, opacity: pressed ? 0.8 : 1 }, grad(t, teamColor(p.originalRosterId))]}
                >
                  {/* two lines, so "via <team>" isn't cut off on a 128px card */}
                  <View>
                    <T v="small" size={12} c="ink2" lines={1}>
                      Rd {p.round}
                    </T>
                    <T v="small" size={12} c="ink2" lines={1}>
                      {p.originalRosterId === me ? 'own' : `via ${p.originalName}`}
                    </T>
                  </View>
                  <T v="bold" size={28} num style={{ lineHeight: 30 }}>
                    {p.round}.{pad2(slotOf.get(p.originalRosterId) ?? 0)}
                  </T>
                  <Histogram dist={team.slotDist} at={slotOf.get(p.originalRosterId) ?? 0} height={26} dim={alpha(t.ink, 0.3)} />
                </Pressable>
              )
            })}
          </ScrollView>
        ) : null}

        {result && (
          <>
            <Section title="Most likely order" style={{ paddingTop: 12 }} />
            <T v="small" c="mute" style={{ marginTop: -4 }}>
              The single most likely finish across the sims, which is where each projected pick comes from. The last number is a team’s average slot, so it can run out of step
              with this order.
            </T>
            {/* the columns' names, once, over the rows */}
            <Row gap={12} style={{ paddingHorizontal: 14 }}>
              <T v="small" c="mute" style={{ flex: 1 }}>
                Chance of picks 1 to {context.rosters.length}
              </T>
              {showPF && (
                <T v="small" c="mute">
                  Max PF
                </T>
              )}
              <T v="small" c="mute" style={{ width: 40, textAlign: 'right' }}>
                Avg
              </T>
            </Row>
            {order.map((x, i) => {
              const owner = context.firstOwner[x.roster_id] ?? x.roster_id
              const yours = x.roster_id === me
              const yourPick = owner === me
              return (
                <GradCard key={x.roster_id} color={teamColor(x.roster_id)} mine={yourPick} minHeight={64} onPress={() => open(x.roster_id)} accessibilityLabel={nameIn(context, x)}>
                  <T v="bold" c="mute" num style={{ width: 20 }}>
                    {i + 1}
                  </T>
                  <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                    <Row gap={8} align="baseline">
                      <T v="bold" lines={1} style={{ flexShrink: 1 }}>
                        {nameIn(context, x)}
                      </T>
                      {yourPick && (
                        <Text style={{ fontFamily: font.sansBold, fontSize: 11, color: t.acc }}>{yours ? 'YOURS' : 'YOUR PICK'}</Text>
                      )}
                    </Row>
                    <View style={{ flexDirection: 'row', gap: 3 }}>
                      {x.slotDist.map((d, k) => (
                        <View key={k} style={{ flex: 1, height: 8, borderRadius: 3, backgroundColor: d < 0.02 ? t.surf2 : mix('#E2BD55', t.surf2, 40 + Math.min(1, d * 2.2) * 60) }} />
                      ))}
                    </View>
                  </View>
                  {showPF && (
                    <View style={{ alignItems: 'flex-end' }}>
                      <T v="bold" size={14} num>
                        {fmtPF(x.totalMaxPF)}
                      </T>
                      <T v="small" size={12} c="mute" num>
                        {maxPFFinal(x) ? 'final' : `${fmtPF(x.ytdMaxPF)} now`}
                      </T>
                    </View>
                  )}
                  <T v="bold" size={17} num style={{ width: 40, textAlign: 'right' }}>
                    {x.meanDraftSlot.toFixed(1)}
                  </T>
                </GradCard>
              )
            })}
            <T v="small" c="mute" style={{ paddingTop: 4 }}>
              The strip shows how often each team lands at picks 1–{context.rosters.length} across sims: the stronger the bar, the likelier the pick.{showPF ? ' Max PF is the projected season total, with the total so far beneath (the playoff weeks do not count).' : ''}{' '}
              {describeDraftOrder(result.draftOrder)} {num(result.simulations)} sims{result.model === 'B' ? ' · availability' : ''} · seed{' '}
              {result.seed} · {result.inProgressWeek ? `week ${result.inProgressWeek} in progress` : `through week ${result.lastScoredWeek}`}.
              {result.zeroed.length > 0 ? ` ${result.zeroed.length} injured players are held out of projections.` : ''}
            </T>
          </>
        )}
      </View>
    </>
  )
}

/** Next week's matchups to call, plus the draft-order rule, projection error, model and seed. Your 1st updates live. */
function WhatIfSheet() {
  const t = useTheme()
  const { context, bb: run } = useApp()
  const { openSheet } = useOverlay()
  const o = useOddsRun()
  const [err, setErr] = useState(o.err)
  /** Matchups' win chances for this week, shown on the buttons when it's the what-if week */
  const [week, setWeek] = useState<LeagueWeek | null>(null)
  /** the what-if week on show; unset = the first one still open */
  const [wiWeek, setWiWeek] = useState<number | null>(null)
  const result = run.result
  const base = run.base && (!result || sameRunParams(run.base, result)) ? run.base : result
  const weeks = whatIfWeeks(result?.whatIfs || result?.whatIf ? result : base)
  const whatIf = weeks.find(w => w.week === wiWeek) ?? weeks[0] ?? null
  useRefreshable(async () => {
    const id = context?.league.league_id
    if (!id) return
    const r = await monte.leagueWeek(id)
    if (r.ok) setWeek(r.value)
  })
  useEffect(() => {
    const id = context?.league.league_id
    if (!id) return
    let live = true
    void monte.leagueWeek(id).then(r => live && r.ok && setWeek(r.value))
    return () => {
      live = false
    }
  }, [context?.league.league_id])
  if (!context) return null
  const winners = whatIf ? o.forced[whatIf.week] ?? [] : []
  const nSet = forcedCount(o.forced, weeks)
  const nameOf = new Map(context.rosters.map(r => [r.roster_id, r.team_name]))
  // This week's chances come from Matchups (live scores included); later weeks from the baseline
  // sim's share of wins, which no what-if has pushed to 100%.
  const winPct = new Map<number, number>(
    week && whatIf && week.week === whatIf.week
      ? week.matchups.flatMap(m => m.sides.map(s => [s.rosterId, s.winPct] as const))
      : Object.entries((whatIf && base?.weekWinPct?.[whatIf.week]) ?? {}).map(([rid, p]) => [Number(rid), p] as const),
  )
  const { lead, slot } = leadFirst(context, result)

  const setAndRun = (next: Forced, now = false) => {
    o.setForced(next)
    if (now) o.runNow({ forced: next })
    else o.runSoon({ forced: next })
  }
  const pickWinner = (rid: number, opp: number) => whatIf && setAndRun(toggleWinner(o.forced, whatIf.week, rid, opp))

  return (
    <View style={{ gap: 10 }}>
      {whatIf && whatIf.pairs.length > 0 ? (
        <>
          <Row style={{ justifyContent: 'space-between' }}>
            <T v="bold" size={20}>
              Week {whatIf.week} what-if
            </T>
            <Row gap={14}>
              {winners.length > 0 && nSet > winners.length && <Btn kind="link" label="Clear week" onPress={() => setAndRun(clearWeek(o.forced, whatIf.week), true)} />}
              {nSet > 0 && <Btn kind="link" label={nSet > winners.length ? 'Reset all' : 'Reset'} onPress={() => setAndRun({}, true)} />}
            </Row>
          </Row>
          {weeks.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {weeks.map(w => {
                const on = w.week === whatIf.week
                const n = o.forced[w.week]?.length ?? 0
                return (
                  <Pressable
                    key={w.week}
                    onPress={() => setWiWeek(w.week)}
                    accessibilityLabel={`Week ${w.week}${n ? `, ${n} result${n === 1 ? '' : 's'} set` : ''}`}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 34, paddingHorizontal: 12, borderRadius: 999, backgroundColor: on ? t.ink : t.surf }}
                  >
                    <Text style={{ fontFamily: font.sansBold, fontSize: 13, color: on ? t.card : t.ink2 }}>Wk {w.week}</Text>
                    {n > 0 && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.acc }} />}
                  </Pressable>
                )
              })}
            </ScrollView>
          )}
          <T size={14} c="ink2">
            Tap who you think wins{weeks.length > 1 ? ', in as many weeks as you like' : ''}.{nSet > winners.length ? ` ${nSet} results set across weeks.` : ''}
            {lead ? ' Your 1st updates live: ' : ''}
            {lead && (
              <Text style={{ fontFamily: font.sansBold, color: t.ink }}>
                {run.busy ? '…' : `1.${pad2(slot)}`}
              </Text>
            )}
          </T>
          {whatIf.pairs.map(([a, b]) => (
            <View key={`${a}:${b}`} style={{ flexDirection: 'row', gap: 6 }}>
              {[a, b].map((rid, i) => {
                const on = winners.includes(rid)
                const off = !on && winners.includes(i === 0 ? b : a)
                const pct = winPct.get(rid)
                return (
                  <Pressable
                    key={rid}
                    onPress={() => pickWinner(rid, i === 0 ? b : a)}
                    style={{ flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: 10, borderRadius: 6, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? t.acc : t.surf }}
                  >
                    <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.sansSemi, fontSize: 14, color: on ? t.accInk : off ? t.mute : t.ink }}>
                      {nameOf.get(rid) ?? `Roster ${rid}`}
                    </Text>
                    {pct != null && (
                      <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, backgroundColor: on ? alpha(t.accInk, 0.18) : t.surf2 }}>
                        <Text style={{ fontFamily: font.sansBold, fontSize: 11, color: on ? t.accInk : pct >= 0.5 ? t.pos : t.mute }}>{Math.round(pct * 100)}%</Text>
                      </View>
                    )}
                  </Pressable>
                )
              })}
            </View>
          ))}
        </>
      ) : (
        <T v="bold" size={20}>
          Simulation
        </T>
      )}
      <Row gap={10} style={{ paddingTop: 6 }}>
        <T size={14} c="ink2">
          Draft order
        </T>
        <T v="bold" size={14} lines={1} style={{ flex: 1, textAlign: 'right' }}>
          {draftOrderSummary(o.rule)}
        </T>
        <Btn kind="link" label="Change" onPress={() => openSheet(<DraftOrderSheet />)} />
      </Row>
      <Row gap={10}>
        <T size={14} c="ink2">
          Projection error
        </T>
        <Slider
          value={err}
          min={0.02}
          max={0.2}
          step={0.01}
          onChange={v => setErr(Math.round(v * 100) / 100)}
          onDone={v => {
            const x = Math.round(v * 100) / 100
            setErr(x)
            void o.setSettings({ strengthCV: x })
            o.runSoon({ err: x })
          }}
        />
        <T v="bold" size={14} num style={{ width: 40, textAlign: 'right' }}>
          {err.toFixed(2)}
        </T>
      </Row>
      <Row gap={10}>
        <T size={14} c="ink2" style={{ flex: 1 }}>
          Model
        </T>
        <Seg
          value={o.model}
          onChange={v => {
            void o.setSettings({ model: v })
            o.runNow({ model: v })
          }}
          options={[
            { value: 'A', label: 'Classic' },
            { value: 'B', label: 'Availability' },
          ]}
        />
      </Row>
      <Row gap={10}>
        <T v="small" c="mute" style={{ flex: 1 }}>
          {num(o.sims)} sims · seed {result?.seed ?? o.seed}
          {run.busy ? ' · simulating…' : ''}
        </T>
        <Btn
          kind="link"
          label="New seed"
          disabled={run.busy}
          onPress={() => {
            const s = newSeed()
            void o.setSettings({ seed: s })
            o.runNow({ seed: s })
          }}
        />
      </Row>
    </View>
  )
}

/** The league's draft-order rule: each choice saves for this league and reruns the sim. */
function DraftOrderSheet() {
  const { context, bb: run } = useApp()
  const { openSheet } = useOverlay()
  const o = useOddsRun()
  if (!context) return null
  const { rule } = o
  const teams = run.result?.playoffTeams
  const group = <V extends string>(title: string, value: V, options: { value: V; label: string; hint: string }[], onPick: (v: V) => void) => (
    <View style={{ gap: 8 }}>
      <T v="bold">{title}</T>
      <Seg fill fit value={value} options={options} onChange={onPick} />
      <T v="small" c="mute">
        {options.find(x => x.value === value)?.hint}
      </T>
    </View>
  )
  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 4 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <T v="bold" size={20}>
            Draft order
          </T>
          <Btn kind="link" label="Back to what-ifs" onPress={() => openSheet(<WhatIfSheet />)} />
        </Row>
        <T size={14} c="ink2">
          How this league sets its rookie draft. Sleeper doesn't say, so Monte keeps it per league. Non-playoff teams pick first, then the {teams ? `${teams} ` : ''}playoff teams.
          {run.busy ? ' Simulating…' : ''}
        </T>
      </View>
      {group('Teams that miss the playoffs', rule.nonPlayoff, NON_PLAYOFF_OPTIONS, v => o.setRule({ ...rule, nonPlayoff: v }))}
      {group('Playoff teams', rule.playoff, PLAYOFF_OPTIONS, v => o.setRule({ ...rule, playoff: v }))}
      {rule.playoff === 'bracket' && group('Out in the same round', rule.sameRound, SAME_ROUND_OPTIONS, v => o.setRule({ ...rule, sameRound: v }))}
    </View>
  )
}

/** One team's full slot distribution, with the picks of theirs you own. */
function PickSheet({ team, slot, context, showPF }: { team: BBTeam; slot: number; context: LeagueContext; showPF: boolean }) {
  const t = useTheme()
  const d = team.slotDist
  const mx = Math.max(...d, 1e-9)
  const lo = quantileSlot(d, 0.1)
  const hi = quantileSlot(d, 0.9)
  const mine = context.myPicks.filter(p => p.originalRosterId === team.roster_id).map(p => `Rd ${p.round}`)
  return (
    <View style={{ gap: 14 }}>
      <T v="bold" size={24}>
        {nameIn(context, team)}
      </T>
      <T c="ink2">
        {lo === hi ? `All but locked at ${slot ? `1.${pad2(slot)}` : '—'}.` : `Projects at ${slot ? `1.${pad2(slot)}` : '—'}: average slot ${team.meanDraftSlot.toFixed(1)}, likely between ${lo} and ${hi}.`} Record {team.wins}-
        {team.losses}, projected to finish on {team.projWins.toFixed(1)} wins, {team.playoffPct < 0.5 ? 'out of the playoffs' : `${Math.round(team.playoffPct)}% playoff odds`}.
        {showPF ? ` ${describeMaxPF(team)}` : ''}
        {mine.length ? (team.roster_id === context.myRosterId ? ` You hold your own ${mine.join(' and ')}.` : ` You own their ${mine.join(' and ')}.`) : ''}
      </T>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 130 }}>
        {d.map((p, i) => (
          <View key={i} style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', gap: 4 }}>
            <Text style={{ fontFamily: font.sans, fontSize: 11, color: t.mute }}>{p >= 0.01 ? `${Math.round(p * 100)}%` : ''}</Text>
            <View style={[{ width: '100%', height: Math.max(3, (p / mx) * 90), borderTopLeftRadius: 5, borderTopRightRadius: 5, borderBottomLeftRadius: 2, borderBottomRightRadius: 2, backgroundColor: i + 1 === slot ? t.acc : t.surf2 }]} />
            <Text style={{ fontFamily: font.sansSemi, fontSize: 12, color: t.mute }}>{i + 1}</Text>
          </View>
        ))}
      </View>
      <T v="small" c="mute">
        Share of sims at each draft slot.
      </T>
    </View>
  )
}
