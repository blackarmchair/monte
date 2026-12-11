// Pick odds: on the left your 1st, a card per pick you own, and the projected order with a heat
// strip per team; on the right (sticky) the selected team's distribution above the what-ifs (pick
// a week, click winners; any number of weeks at once), the league's draft-order rule (a popup), projection error, model and
// seed. Every control reruns the sim (what-if
// clicks debounced); the old result stays on screen, dimmed, while a new one computes.
import { useEffect, useState } from 'react'
import type { LeagueWeek } from '@shared/leagueWeek'
import type { BBResult, DraftOrderRule, LeagueContext } from '@shared/types'
import { describeDraftOrder, describeMaxPF, draftOrderFor, draftOrderKey, draftOrderSummary, fmtPF, maxPFFinal, NON_PLAYOFF_OPTIONS, PLAYOFF_OPTIONS, sameDraftOrder, SAME_ROUND_OPTIONS, usesMaxPF } from '@shared/draftOrder'
import { newSeed, sameRunParams } from '@shared/seed'
import { projectedSlots } from '@shared/slots'
import { clearWeek, forcedCount, pruneForced, toggleWinner, whatIfWeeks } from '@shared/whatIf'
import { useApp, type Forced } from './store'
import { Btn, DistBars, Empty, ErrorBox, grad, Histogram, Link, Loading, MINE, num, pad2, RING, Seg, teamColor } from './ui'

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
let timer: number | undefined

/** Your own 1st if you have it, else your best 1st: what the headline and the live readout track. */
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
  const { context, settings, setSettings, bb: run, runBB, forced, setForced } = useApp()
  const result = run.result
  // The baseline only counts when it differs from the run on screen by its what-ifs alone.
  const base = run.base && (!result || sameRunParams(run.base, result)) ? run.base : result
  const sims = settings.sims
  const cur = { err: Math.max(0.02, settings.strengthCV ?? 0.04), seed: settings.seed ?? 1, model: settings.model ?? ('B' as const) }
  const [err, setErr] = useState(cur.err)
  /** the selected team (its distribution shows on the right), and which of your pick cards was clicked */
  const [sel, setSel] = useState<number | null>(null)
  const [selCard, setSelCard] = useState<string | null>(null)
  /** Matchups' win chances for this week, shown on the what-if buttons when it's the what-if week */
  const [week, setWeek] = useState<LeagueWeek | null>(null)
  /** the what-if week on show; unset = the first one still open */
  const [wiWeek, setWiWeek] = useState<number | null>(null)
  /** how this league orders its draft, and whether its options popup is open */
  const leagueId = context?.league.league_id
  const rule = draftOrderFor(settings, leagueId)
  const [ruleOpen, setRuleOpen] = useState(false)

  const runNow = (o: RunOpts) => {
    window.clearTimeout(timer)
    runBB({ sims, strengthCV: o.err ?? cur.err, forced: o.forced ?? forced, seed: o.seed ?? cur.seed, model: o.model ?? cur.model, draftOrder: o.order ?? rule })
  }
  const setRule = (next: DraftOrderRule) => {
    if (!leagueId) return
    void setSettings({ draftOrder: { ...(settings.draftOrder ?? {}), [leagueId]: next } })
    runNow({ order: next })
  }
  const runSoon = (o: RunOpts) => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => runNow(o), DEBOUNCE_MS)
  }
  useEffect(() => () => window.clearTimeout(timer), [])
  useEffect(() => {
    if (context && !result && !run.busy && !run.error) runNow({})
    // A run made with what-ifs before this screen mounted: show them as set.
    if (result?.forced && Object.values(result.forced).some(w => w.length) && !Object.keys(forced).length) setForced(result.forced)
  }, [context?.league.league_id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const id = context?.league.league_id
    setWeek(null)
    if (!id) return
    let live = true
    void window.monte.leagueWeek(id).then(r => live && r.ok && setWeek(r.value))
    return () => {
      live = false
    }
  }, [context?.league.league_id])
  // Picks for a week that has since been played come off, and the run follows.
  const openWeeks = whatIfWeeks(result)
  useEffect(() => {
    const kept = result?.whatIfs && !run.busy ? pruneForced(forced, openWeeks) : null
    if (kept) {
      setForced(kept)
      runNow({ forced: kept })
    }
  }, [openWeeks.map(w => w.week).join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  // A sims change in Settings reruns once the run on screen used a different count.
  useEffect(() => {
    if (result && result.simulations !== sims && !run.busy) runNow({})
  }, [sims]) // eslint-disable-line react-hooks/exhaustive-deps
  // So does a run on screen made under another draft order (one saved before the rule was set).
  useEffect(() => {
    if (result && !sameDraftOrder(result.draftOrder, rule) && !run.busy) runNow({})
  }, [leagueId, draftOrderKey(rule)]) // eslint-disable-line react-hooks/exhaustive-deps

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
  const whatIf = weeks.find(w => w.week === wiWeek) ?? weeks[0] ?? null
  const winners = whatIf ? forced[whatIf.week] ?? [] : []
  const nSet = forcedCount(forced, weeks)
  const nameOf = new Map(context.rosters.map(r => [r.roster_id, r.team_name]))
  // This week's chances come from Matchups (live scores included); later weeks from the baseline
  // sim's share of wins, which no what-if has pushed to 100%.
  const winPct = new Map<number, number>(
    week && whatIf && week.week === whatIf.week
      ? week.matchups.flatMap(m => m.sides.map(s => [s.rosterId, s.winPct] as const))
      : Object.entries((whatIf && base?.weekWinPct?.[whatIf.week]) ?? {}).map(([rid, p]) => [Number(rid), p] as const),
  )
  const pctSource = week && whatIf && week.week === whatIf.week ? 'Matchups' : 'sim'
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
  const selId = sel ?? lead?.originalRosterId ?? me ?? order[0]?.roster_id
  const selTeam = selId != null ? byId.get(selId) : undefined

  const setAndRun = (next: Forced, now = false) => {
    setForced(next)
    if (now) runNow({ forced: next })
    else runSoon({ forced: next })
  }
  const pickWinner = (rid: number, opp: number) => whatIf && setAndRun(toggleWinner(forced, whatIf.week, rid, opp))

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 400px', gap: 24, alignItems: 'start' }}>
      <div className="stack" style={{ gap: 16, minWidth: 0 }}>
        <div className="hero" style={{ gap: 8 }}>
          <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2, textWrap: 'pretty' }}>{head}</div>
          {result && (
            <div className="sub" style={{ fontSize: 15 }}>
              You own {firsts.length} first{firsts.length === 1 ? '' : 's'} in {context.draftSeason}.
              {firsts.length ? ` Across the sims, ${top3Firsts.toFixed(1)} of them land in the top 3 on average` : ''}
              {firsts.length > 0 && Math.abs(top3Delta) >= 0.005 && (
                <span style={{ color: top3Delta > 0 ? 'var(--pos)' : 'var(--neg)' }}>
                  {' '}
                  ({top3Delta > 0 ? '+' : '−'}
                  {Math.abs(top3Delta).toFixed(2)} with your what-ifs)
                </span>
              )}
              {firsts.length ? '.' : ''}
            </div>
          )}
        </div>
        {run.error && <ErrorBox message={`Simulation failed: ${run.error}`} onRetry={() => runNow({})} />}
        {!result && run.busy && <Loading label={`Simulating ${num(sims)} seasons…`} />}

        <div className="stack" style={{ gap: 16, opacity: dim ? 0.5 : 1, transition: 'opacity .15s' }}>
          {picks.length === 0 ? (
            <Empty message={`You don't own any ${context.draftSeason} picks in this league.`} />
          ) : result ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
              {picks.map(p => {
                const team = byId.get(p.originalRosterId)
                if (!team) return null
                const key = `${p.round}:${p.originalRosterId}`
                const ringed = selCard ? selCard === key : p === picks.find(q => q.originalRosterId === selId)
                return (
                  <button
                    key={key}
                    className="gcard"
                    onClick={() => {
                      setSel(p.originalRosterId)
                      setSelCard(key)
                    }}
                    style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, padding: 14, background: grad(teamColor(p.originalRosterId)), boxShadow: ringed ? RING : undefined }}
                  >
                    <span style={{ fontSize: 12, color: 'var(--ink2)', overflowWrap: 'anywhere', lineHeight: 1.25 }}>
                      Rd {p.round} · {p.originalRosterId === me ? 'own' : `via ${p.originalName}`}
                    </span>
                    <span className="num" style={{ fontSize: 28, fontWeight: 700, lineHeight: 1 }}>
                      {p.round}.{pad2(slotOf.get(p.originalRosterId) ?? 0)}
                    </span>
                    <Histogram dist={team.slotDist} at={slotOf.get(p.originalRosterId) ?? 0} height={26} />
                  </button>
                )
              })}
            </div>
          ) : null}

          {result && (
            <div className="stack" style={{ gap: 8 }}>
              <div className="stack" style={{ gap: 2 }}>
                <span className="title-l">Most likely order</span>
                <span className="small mute" style={{ textWrap: 'pretty' }}>
                  The single most likely finish across the sims, which is where each projected pick comes from. Avg is a team’s average slot, so it can run out of step with this order.
                </span>
              </div>
              {/* the columns' names, over the columns: the strip's slots are numbered here */}
              <div className="row" style={{ gap: 14, padding: '4px 16px 0', alignItems: 'baseline' }}>
                <span style={{ width: 20, flex: 'none' }} />
                <span className="small mute trunc" style={{ width: 'min(220px, 30%)', flex: 'none' }}>
                  Chance of each pick
                </span>
                <span style={{ flex: 1, display: 'grid', gridTemplateColumns: `repeat(${order[0]?.slotDist.length ?? 1}, 1fr)`, gap: 4 }}>
                  {(order[0]?.slotDist ?? []).map((_, k) => (
                    <span key={k} className="small mute num" style={{ textAlign: 'center' }}>
                      {k + 1}
                    </span>
                  ))}
                </span>
                {showPF && (
                  <span className="small mute" style={{ width: 96, textAlign: 'right' }}>
                    Max PF
                  </span>
                )}
                <span className="small mute" style={{ width: 40, textAlign: 'right' }}>
                  Avg
                </span>
              </div>
              {order.map((x, i) => {
                const yours = x.roster_id === me
                const yourPick = (context.firstOwner[x.roster_id] ?? x.roster_id) === me
                return (
                  <button
                    key={x.roster_id}
                    className="gcard"
                    onClick={() => {
                      setSel(x.roster_id)
                      setSelCard(null)
                    }}
                    // The ring is the selected team only; a pick you own is marked by its tag and a bar on the left.
                    style={{ gap: 14, minHeight: 58, padding: '8px 16px', background: grad(teamColor(x.roster_id)), boxShadow: selId === x.roster_id ? RING : yourPick ? MINE : undefined }}
                  >
                    <span className="num mute" style={{ width: 20, fontWeight: 700 }}>
                      {i + 1}
                    </span>
                    <span className="row" style={{ width: 'min(220px, 30%)', flex: 'none', gap: 8, alignItems: 'baseline', minWidth: 0 }}>
                      <span className="trunc" style={{ fontWeight: 700 }}>
                        {nameIn(context, x)}
                      </span>
                      {yourPick && <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--acc)', whiteSpace: 'nowrap' }}>{yours ? 'YOURS' : 'YOUR PICK'}</span>}
                    </span>
                    <span style={{ flex: 1, display: 'grid', gridTemplateColumns: `repeat(${x.slotDist.length}, 1fr)`, gap: 4 }}>
                      {x.slotDist.map((d, k) => (
                        <span key={k} title={`Pick ${k + 1}: ${Math.round(d * 100)}%`} style={{ height: 12, borderRadius: 4, background: d < 0.02 ? 'color-mix(in oklab, var(--ink) 9%, transparent)' : `color-mix(in oklab, var(--strip) ${Math.round(40 + Math.min(1, d * 2.2) * 60)}%, transparent)` }} />
                      ))}
                    </span>
                    {showPF && (
                      <span
                        className="num"
                        title={describeMaxPF(x)}
                        style={{ width: 96, flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1.25 }}
                      >
                        <span style={{ fontSize: 14, fontWeight: 700 }}>{fmtPF(maxPFFinal(x) ? x.ytdMaxPF : x.totalMaxPF, maxPFFinal(x) ? 2 : 0)}</span>
                        <span className="mute" style={{ fontSize: 12 }}>
                          {maxPFFinal(x) ? 'final' : `${fmtPF(x.ytdMaxPF, 2)} now`}
                        </span>
                      </span>
                    )}
                    <span className="num" style={{ width: 40, textAlign: 'right', fontSize: 17, fontWeight: 700 }}>
                      {x.meanDraftSlot.toFixed(1)}
                    </span>
                  </button>
                )
              })}
              <div className="small mute" style={{ paddingTop: 4 }}>
                The strip shows how often each team lands at picks 1–{context.rosters.length} across sims: the stronger the bar, the likelier the pick.{showPF ? ' Max PF is the projected season total, with the total so far beneath; the playoff weeks do not count.' : ''}{' '}
                {describeDraftOrder(result.draftOrder)} {num(result.simulations)} sims{result.model === 'B' ? ' · availability' : ''} · seed{' '}
                {result.seed} · {result.inProgressWeek ? `week ${result.inProgressWeek} in progress` : `through week ${result.lastScoredWeek}`}.
                {result.zeroed.length > 0 ? ` ${result.zeroed.length} injured players are held out of projections.` : ''}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="sticky stack" style={{ gap: 16 }}>
        {selTeam && (
          <div className="hero" style={{ padding: 22, gap: 12 }}>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{nameIn(context, selTeam)}</div>
            <div className="sub" style={{ fontSize: 14, textWrap: 'pretty' }}>
              {(() => {
                const [lo, hi] = [quantileSlot(selTeam.slotDist, 0.1), quantileSlot(selTeam.slotDist, 0.9)]
                const at = slotOf.get(selTeam.roster_id) ? `1.${pad2(slotOf.get(selTeam.roster_id)!)}` : '—'
                return lo === hi ? `All but locked at ${at}.` : `Projects at ${at}: average slot ${selTeam.meanDraftSlot.toFixed(1)}, likely between ${lo} and ${hi}.`
              })()}{' '}
              Record {selTeam.wins}-{selTeam.losses}, projected to finish on {selTeam.projWins.toFixed(1)} wins, {selTeam.playoffPct < 0.5 ? 'out of the playoffs' : `${Math.round(selTeam.playoffPct)}% playoff odds`}.
              {showPF ? ` ${describeMaxPF(selTeam)}` : ''}
              {(() => {
                const mine = context.myPicks.filter(p => p.originalRosterId === selTeam.roster_id).map(p => `Rd ${p.round}`)
                if (!mine.length) return ''
                const list = mine.length > 1 ? `${mine.slice(0, -1).join(', ')} and ${mine[mine.length - 1]}` : mine[0]
                return selTeam.roster_id === me ? ` You hold your own ${list}.` : ` You own their ${list}.`
              })()}
            </div>
            <DistBars dist={selTeam.slotDist} at={slotOf.get(selTeam.roster_id) ?? 0} />
          </div>
        )}
        <div className="hero" style={{ padding: 22 }}>
          {whatIf && whatIf.pairs.length > 0 ? (
            <>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700, fontSize: 18 }}>Week {whatIf.week} what-if</span>
                <span className="row" style={{ gap: 12 }}>
                  {winners.length > 0 && nSet > winners.length && <Link label="Clear week" onClick={() => setAndRun(clearWeek(forced, whatIf.week), true)} />}
                  {nSet > 0 && <Link label={nSet > winners.length ? 'Reset all' : 'Reset'} onClick={() => setAndRun({}, true)} />}
                </span>
              </div>
              {weeks.length > 1 && (
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {weeks.map(w => {
                    const on = w.week === whatIf.week
                    const n = forced[w.week]?.length ?? 0
                    return (
                      <button
                        key={w.week}
                        onClick={() => setWiWeek(w.week)}
                        title={n ? `${n} result${n === 1 ? '' : 's'} set` : undefined}
                        style={{ display: 'flex', alignItems: 'center', gap: 5, minHeight: 30, padding: '0 10px', borderRadius: 999, fontSize: 13, fontWeight: 700, background: on ? 'var(--ink)' : 'var(--surf2)', color: on ? 'var(--card)' : 'var(--ink2)' }}
                      >
                        Wk {w.week}
                        {n > 0 && <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--acc)' }} />}
                      </button>
                    )
                  })}
                </div>
              )}
              <div className="sub" style={{ fontSize: 14 }}>
                Click who you think wins{weeks.length > 1 ? ', in as many weeks as you like' : ''}.
                {nSet > winners.length && ` ${nSet} result${nSet === 1 ? '' : 's'} set across weeks.`}
                {lead && (
                  <>
                    {' '}
                    Your 1st: <b style={{ color: 'var(--ink)' }}>{run.busy ? '…' : `1.${pad2(leadSlot)}`}</b>
                  </>
                )}
              </div>
              {whatIf.pairs.map(([a, b]) => (
                <div key={`${a}:${b}`} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, position: 'relative' }}>
                  {/* each row is one game */}
                  <span aria-hidden className="mute" style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', zIndex: 1, padding: '1px 5px', borderRadius: 4, background: 'var(--surf)', fontSize: 11, fontWeight: 700 }}>
                    vs
                  </span>
                  {[a, b].map((rid, i) => {
                    const won = winners.includes(rid)
                    const lost = !won && winners.includes(i === 0 ? b : a)
                    const pct = winPct.get(rid)
                    return (
                      <button
                        key={rid}
                        onClick={() => pickWinner(rid, i === 0 ? b : a)}
                        title={pct != null ? `${Math.round(pct * 100)}% to win (${pctSource})` : undefined}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, minWidth: 0, minHeight: 42, padding: '0 10px', borderRadius: 6, background: won ? 'var(--acc)' : 'var(--surf2)', color: won ? 'var(--acc-ink)' : lost ? 'var(--mute)' : 'var(--ink)', fontSize: 13, fontWeight: 600 }}
                      >
                        <span className="trunc">{nameOf.get(rid) ?? `Roster ${rid}`}</span>
                        {pct != null && (
                          <span className="num" style={{ flex: 'none', padding: '1px 6px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: won ? 'color-mix(in oklab, var(--acc-ink) 18%, transparent)' : 'var(--card)', color: won ? 'var(--acc-ink)' : pct >= 0.5 ? 'var(--pos)' : 'var(--mute)' }}>
                            {Math.round(pct * 100)}%
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              ))}
            </>
          ) : (
            <span style={{ fontWeight: 700, fontSize: 18 }}>Simulation</span>
          )}
          <div className="row" style={{ gap: 10, paddingTop: 4 }}>
            <span className="sub" style={{ fontSize: 14, flex: 'none' }}>
              Draft order
            </span>
            <span className="trunc" style={{ flex: 1, fontSize: 14, fontWeight: 700, textAlign: 'right' }}>
              {draftOrderSummary(rule)}
            </span>
            <Btn size="sm" label="Change" title="How this league orders its draft" onClick={() => setRuleOpen(true)} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 40px', gap: 10, alignItems: 'center' }} title="How far a team’s real strength can sit from its projection: 0.04 is about ±4%. Higher spreads the odds out.">
            <span className="sub" style={{ fontSize: 14 }}>
              Projection error
            </span>
            <input
              type="range"
              min={0.02}
              max={0.2}
              step={0.01}
              value={err}
              onChange={e => setErr(Number(e.target.value))}
              onPointerUp={() => {
                void setSettings({ strengthCV: err })
                runSoon({ err })
              }}
              onKeyUp={() => {
                void setSettings({ strengthCV: err })
                runSoon({ err })
              }}
            />
            <span className="num" style={{ fontSize: 14, fontWeight: 700, textAlign: 'right' }}>
              {err.toFixed(2)}
            </span>
          </div>
          <div className="row" style={{ gap: 10 }}>
            <span className="sub" style={{ fontSize: 14, flex: 1 }}>
              Model
            </span>
            <Seg
              onSurf
              value={cur.model}
              onChange={v => {
                void setSettings({ model: v })
                runNow({ model: v })
              }}
              options={[
                { value: 'A', label: 'Classic' },
                { value: 'B', label: 'Availability' },
              ]}
            />
          </div>
          <div className="row" style={{ gap: 10 }}>
            <span className="small mute" style={{ flex: 1 }}>
              {num(sims)} sims · seed {result?.seed ?? cur.seed}
              {run.busy ? ' · simulating…' : ''}
            </span>
            <Btn
              size="sm"
              label="New seed"
              disabled={run.busy}
              onClick={() => {
                const s = newSeed()
                void setSettings({ seed: s })
                runNow({ seed: s })
              }}
            />
          </div>
        </div>
      </div>
      {ruleOpen && <DraftOrderModal rule={rule} playoffTeams={result?.playoffTeams} onChange={setRule} onClose={() => setRuleOpen(false)} />}
    </div>
  )
}

/** The league's draft-order rule: each choice saves for this league and reruns the sim behind the popup. */
function DraftOrderModal(props: { rule: DraftOrderRule; playoffTeams?: number; onChange: (r: DraftOrderRule) => void; onClose: () => void }) {
  const { rule } = props
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const group = <V extends string>(title: string, value: V, options: Array<{ value: V; label: string; hint: string }>, onPick: (v: V) => void) => (
    <div className="stack" style={{ gap: 8, padding: '12px 14px', borderRadius: 6, background: 'var(--surf)' }}>
      <span style={{ fontWeight: 700 }}>{title}</span>
      <Seg onSurf value={value} options={options} onChange={onPick} />
      <span className="small mute" style={{ textWrap: 'pretty' }}>
        {options.find(o => o.value === value)?.hint}
      </span>
    </div>
  )
  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && props.onClose()}>
      <div className="modal wide" role="dialog" aria-label="Draft order" style={{ gap: 12 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div className="stack" style={{ gap: 4, minWidth: 0 }}>
            <div className="modal-title">Draft order</div>
            <div className="sub" style={{ fontSize: 14, textWrap: 'pretty' }}>
              How this league sets its rookie draft. Sleeper doesn't say, so Monte keeps it per league. Non-playoff teams pick first, then the{' '}
              {props.playoffTeams ? `${props.playoffTeams} ` : ''}playoff teams.
            </div>
          </div>
          <Btn size="sm" label="Done" onClick={props.onClose} />
        </div>
        {group('Teams that miss the playoffs', rule.nonPlayoff, NON_PLAYOFF_OPTIONS, v => props.onChange({ ...rule, nonPlayoff: v }))}
        {group('Playoff teams', rule.playoff, PLAYOFF_OPTIONS, v => props.onChange({ ...rule, playoff: v }))}
        {rule.playoff === 'bracket' && group('Out in the same round', rule.sameRound, SAME_ROUND_OPTIONS, v => props.onChange({ ...rule, sameRound: v }))}
      </div>
    </div>
  )
}
