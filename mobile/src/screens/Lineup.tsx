// Lineup: this week's lineup off the sheet's weekly boards. Your game as the scoreboard (live points
// once anyone has played, the projection until then), the best swap, then starters and bench as
// portrait blocks, each with his game's state and his points so far. The sims, the comparison with
// Matchups and the sheet's notes sit under the bench: the lineup comes first. Tap a player to select
// him, then tap a highlighted slot or player to swap; tap him again to cancel. Set in Sleeper
// sends the lineup. My team's Matchup opens it from Edit lineup, for the current week.
import { sheetName } from '@monte/core/names'
import { staleSheetNote } from '@monte/core/inbox'
import { dismissLineup, lineupDismissed, restoreLineup, swapKey, type LineupDismissal } from '@monte/core/dismiss'
import { useEffect, useMemo, useState } from 'react'
import { RefreshControl, ScrollView, Text, View } from 'react-native'
import type { LeagueWeek } from '@monte/core/leagueWeek'
import { basisLabel, compareBases } from '@monte/core/projBasis'
import type { Result, SSPlayer, StartSitData } from '@monte/core/types'
import { anonStartSit } from '@monte/core/names'
import { monte } from '@/lib/monte'
import { useApp } from '@/lib/store'
import { useOverlay } from '@/ui/overlay'
import SleeperConnect from './SleeperConnect'
import { ProjCompare } from './ProjCompare'
import { About, Btn, Card, ErrorBox, Loading, NeedsSheet, Note, Notice, Row, Section, T, Tag, num, useTopOnFocus } from '@/ui/kit'
import { useTheme } from '@/ui/theme'
import { gameLine, openGame, PlayerBlock, Scoreboard, useMyMatchup, type BoardSide } from './Scoreboard'
import { hasKickedOff, isFinal, winLabel, type MatchPlayer } from '@monte/core/leagueWeek'
import { benchOnly, ELIG, eligible, normCdf, tagOf, WIN_SD, type Swap } from '@monte/core/startSitLogic'

/** Seeded so the same lineup gives the same count when re-run. */
function simWins(diff: number, n: number): number {
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  let wins = 0
  for (let i = 0; i < n; i++) {
    const z = Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd())
    if (diff + z * WIN_SD > 0) wins++
  }
  return wins
}

/** `embedded`: drawn inside My team's Matchup (which scrolls and has the scoreboard). `onDone`: it was
 *  opened to edit, so taps move players from the start and the button closes it. */
export default function Lineup({ embedded, onDone }: { embedded?: boolean; onDone?: () => void }) {
  const t = useTheme()
  const { context, settings, setSettings, dataVersion, sheet, hide, guest, openPlayer } = useApp()
  // A tap opens the player; Edit lineup turns taps into picking up and putting down.
  const [editing, setEditing] = useState(!!onDone)
  const leagueId = context?.league.league_id
  const [res, setRes] = useState<Result<StartSitData> | null>(null)
  const [busy, setBusy] = useState(false)
  const [lineup, setLineup] = useState<Array<string | null>>([])
  const [simOut, setSimOut] = useState<Record<string, boolean>>({})
  /** the player picked up for a swap */
  const [sel, setSel] = useState<string | null>(null)
  const [sim, setSim] = useState<{ busy: boolean; text: string | null }>({ busy: false, text: null })
  const scroll = useTopOnFocus<ScrollView>()
  const { openSheet, closeSheet, showToast } = useOverlay()
  // The league's live read of the same game: scores, each starter's points, every NFL game by team.
  const live = useMyMatchup()
  const livePlayer = useMemo(() => {
    const m = new Map<string, MatchPlayer>()
    for (const p of [...(live.me?.starters ?? []), ...(live.me?.bench ?? [])]) m.set(p.id, p)
    return m
  }, [live.me])
  /** what was last set in Sleeper from here: the baseline until the next load (REST is cached) */
  const [sent, setSent] = useState<{ lineup: Array<string | null>; starters: string[] } | null>(null)
  const [push, setPush] = useState<{ busy: boolean; error: string | null; note: string | null }>({ busy: false, error: null, note: null })
  // Matchups' read of the same game, fetched when the comparison opens.
  const [cmpOpen, setCmpOpen] = useState(false)
  const [lw, setLw] = useState<Result<LeagueWeek> | null>(null)
  useEffect(() => {
    if (cmpOpen && !lw && leagueId) void monte.leagueWeek(leagueId).then(setLw)
  }, [cmpOpen, lw, leagueId])

  const load = () => {
    if (!leagueId || !settings?.userId || !sheet) return
    setBusy(true)
    void monte.startSit(leagueId, settings.userId).then(r => {
      setRes(r)
      setBusy(false)
      setSel(null)
      setLw(null)
      if (r.ok) {
        setLineup(r.value.slots.map(s => s.current?.id ?? null))
        setSimOut({})
        setSent(null)
        setPush({ busy: false, error: null, note: null })
      }
    })
  }
  useEffect(load, [leagueId, settings?.userId, dataVersion, !!sheet]) // eslint-disable-line react-hooks/exhaustive-deps

  const d = useMemo(() => (res?.ok ? (hide ? anonStartSit(res.value) : res.value) : null), [res, hide])
  const players = useMemo(() => {
    const m = new Map<string, SSPlayer>()
    for (const s of d?.slots ?? []) if (s.current) m.set(s.current.id, s.current)
    for (const p of d?.bench ?? []) m.set(p.id, p)
    return m
  }, [d])
  const readLineup = useMemo(() => d?.slots.map(s => s.current?.id ?? null) ?? [], [d])
  const sleeperLineup = sent?.lineup ?? readLineup

  const proj = (p: SSPlayer | null | undefined) => (!p || simOut[p.id] || !p.startable ? 0 : p.proj)
  const at = (i: number) => (lineup[i] ? players.get(lineup[i]!) ?? null : null)
  /** A slot can change hands only if Sleeper supports it, it isn't locked, and its player isn't. */
  const movable = (i: number) => {
    const s = d?.slots[i]
    return !!s && s.supported && !!ELIG[s.slot] && !s.locked && !at(i)?.locked
  }
  const bench = [...players.values()].filter(p => !lineup.includes(p.id))
  const total = lineup.reduce((sum, _, i) => sum + proj(at(i)), 0)
  const opp = d?.opponent ?? null
  const winP = opp ? normCdf((total - opp.total) / WIN_SD) : null
  const differs = lineup.some((id, i) => id !== sleeperLineup[i])
  const changed = differs || Object.values(simOut).some(Boolean)
  // What's set in Sleeper, before any change on screen: the "current" in current → proposed.
  const subTotal = sleeperLineup.reduce((sum, id) => {
    const p = id ? players.get(id) : null
    return sum + (p && p.startable ? p.proj : 0)
  }, 0)
  const subWin = opp ? normCdf((subTotal - opp.total) / WIN_SD) : null
  const cmp = useMemo(() => {
    if (!d || !lw) return null
    const m = lw.ok ? lw.value.matchups.find(x => x.sides.some(s => s.rosterId === d.rosterId)) : undefined
    const me = m?.sides.find(s => s.rosterId === d.rosterId) ?? null
    const them = m?.sides.find(s => s.rosterId !== d.rosterId) ?? null
    return compareBases({ me, opp: them, d, win: x => normCdf(x / WIN_SD), submitted: subTotal, proposed: changed ? { you: total, win: winP } : null })
  }, [d, lw, subTotal, changed, total, winP])
  useEffect(() => setSim({ busy: false, text: null }), [total])

  // Suggestions waved off this week: left out of the best swap, listed under Dismissed.
  const waved = useMemo(() => (d ? lineupDismissed(settings ?? {}, leagueId, d.week) : []), [settings, leagueId, d])
  const wavedKeys = useMemo(() => new Set(waved.map(w => w.key)), [waved])
  // A dismissed "he can't play" or "empty slot" (from This week) also quiets the swap that fixes it.
  const waivedSwap = (s: Swap) =>
    wavedKeys.has(swapKey(s.inId, s.outId)) || (s.outId ? wavedKeys.has(`bad:${s.outId}`) : wavedKeys.has(`empty:${d?.slots[s.slot]?.slot}`))

  // Best single swap: a bench player into slot i, directly or by moving slot j's starter to i.
  const best = useMemo((): Swap | null => {
    if (!d) return null
    let top: Swap | null = null
    const consider = (s: Swap) => {
      if (s.gain >= d.minGain && (!top || s.gain > top.gain) && !waivedSwap(s)) top = s
    }
    for (const b of bench) {
      if (b.locked || benchOnly(b) || proj(b) <= 0) continue
      lineup.forEach((_, i) => {
        if (!movable(i)) return
        const out = at(i)
        const gain = proj(b) - proj(out)
        if (eligible(d.slots[i].slot, b)) consider({ slot: i, inId: b.id, outId: out?.id ?? null, hop: null, gain })
        lineup.forEach((_, j) => {
          const mover = at(j)
          if (j === i || !movable(j) || !mover || !eligible(d.slots[j].slot, b) || !eligible(d.slots[i].slot, mover)) return
          consider({ slot: i, inId: b.id, outId: out?.id ?? null, hop: { from: j, to: i }, gain })
        })
      })
    }
    return top as Swap | null
  }, [d, lineup, simOut, wavedKeys]) // eslint-disable-line react-hooks/exhaustive-deps

  const dismissSwap = (s: Swap) => {
    if (!d || !leagueId || !settings) return
    const label = `Start ${players.get(s.inId)?.name ?? 'him'} over ${s.outId ? players.get(s.outId)?.name ?? 'him' : 'an empty slot'} for +${s.gain.toFixed(1)}.`
    void setSettings({ dismissedLineup: dismissLineup(settings, [{ leagueId, week: d.week, key: swapKey(s.inId, s.outId), label }]) })
  }
  const restore = (w: LineupDismissal) => {
    if (leagueId && settings) void setSettings({ dismissedLineup: restoreLineup(settings, leagueId, w.week, [w.key]) })
  }
  /** A dismissed suggestion, said with today's (possibly hidden) names; the saved words only as a fallback. */
  const describe = (w: LineupDismissal) => {
    const [kind, rest] = [w.key.slice(0, w.key.indexOf(':')), w.key.slice(w.key.indexOf(':') + 1)]
    const nm = (id: string) => players.get(id)?.name
    if (kind === 'swap') {
      const [i, o] = rest.split('>')
      if (nm(i) && (o === 'empty' || nm(o))) return `Start ${nm(i)} over ${o === 'empty' ? 'an empty slot' : nm(o)}.`
    } else if (kind === 'bad' && nm(rest)) return `${nm(rest)} in your lineup: ${players.get(rest)!.flag || 'flagged'}.`
    else if (kind === 'empty') return `Empty ${d?.slots.find(s => s.slot === rest)?.label ?? rest} slot.`
    return hide ? 'A suggestion for a player no longer on your roster.' : w.label
  }

  const applySwap = (s: Swap) => {
    setSel(null)
    setLineup(L => {
      const n = [...L]
      if (s.hop) {
        n[s.hop.to] = n[s.hop.from]
        n[s.hop.from] = s.inId
      } else n[s.slot] = s.inId
      return n
    })
  }

  // ---- tap to swap ----
  const selFrom = sel ? lineup.indexOf(sel) : -1
  const selP = sel ? players.get(sel) : undefined
  const starterOk = (i: number) => {
    if (!d || !sel || !selP || lineup[i] === sel || !movable(i)) return false
    if (!eligible(d.slots[i].slot, selP)) return false
    return selFrom < 0 || eligible(d.slots[selFrom].slot, at(i))
  }
  const benchOk = (p: SSPlayer) => !!d && selFrom >= 0 && !p.locked && !benchOnly(p) && eligible(d.slots[selFrom].slot, p)

  const tapStarter = (i: number) => {
    const p = at(i)
    if (!editing) return void (p && openPlayer(p.id, p.name))
    if (sel && p?.id === sel) return setSel(null)
    if (sel && starterOk(i)) {
      setLineup(L => {
        const n = [...L]
        if (selFrom >= 0) n[selFrom] = n[i]
        n[i] = sel
        return n
      })
      return setSel(null)
    }
    // Locked players can still be selected to sim them out; they just can't move.
    if (p) setSel(p.id)
  }
  const tapBench = (p: SSPlayer) => {
    if (!editing) return openPlayer(p.id, p.name)
    if (sel === p.id) return setSel(null)
    if (sel && benchOk(p)) {
      setLineup(L => {
        const n = [...L]
        n[selFrom] = p.id
        return n
      })
      return setSel(null)
    }
    if (!p.locked && !benchOnly(p)) setSel(p.id)
  }

  // Push the lineup on screen. Slots left as Sleeper had them keep Sleeper's own id, so a K / DEF /
  // IDP starter Monte can't name is never blanked.
  const sendLineup = async () => {
    if (!d || push.busy) return
    const expected = sent?.starters ?? d.starters
    const starters = lineup.map((id, i) => (id === sleeperLineup[i] ? expected[i] ?? '0' : id ?? '0'))
    setPush({ busy: true, error: null, note: null })
    const r = await monte.setLineup({ leagueId: leagueId!, rosterId: d.rosterId, week: d.week, expected, starters })
    if (r.ok) {
      setSent({ lineup: [...lineup], starters })
      setPush({ busy: false, error: null, note: r.value.mismatch })
      return showToast('Lineup set in Sleeper')
    }
    setPush({ busy: false, error: r.error, note: null })
    if (r.needsConnect)
      openSheet(
        <View style={{ gap: 14 }}>
          <T v="title">Connect Sleeper</T>
          <SleeperConnect
            onDone={() => {
              closeSheet()
              void sendLineup()
            }}
          />
        </View>,
      )
  }

  const runSim = () => {
    if (!opp || sim.busy) return
    setSim({ busy: true, text: null })
    const n = settings?.sims ?? 1000
    setTimeout(() => {
      const wins = simWins(total - opp.total, n)
      setSim({ busy: false, text: `Won ${num(wins)} of ${num(n)} (${winLabel(wins / n)})` })
    }, 60)
  }

  if (!sheet) return <NeedsSheet />

  const name = (id: string | null) => (id ? players.get(id)?.name ?? '' : 'an empty slot')
  const wpColor = winP == null ? t.ink : winP > 0.6 ? t.pos : winP < 0.4 ? t.neg : t.warn
  const selIsStarter = selFrom >= 0
  const hint = !sel
    ? 'Tap a player to move him'
    : selIsStarter
    ? movable(selFrom)
      ? `Swapping ${name(sel)}. Tap a highlighted player.`
      : `${name(sel)} is locked for this week.`
    : `Moving ${name(sel)}. Tap a highlighted slot.`
  const setLabel = push.busy ? 'Setting…' : 'Set in Sleeper'
  // The board: the league's live score once anyone has played; until then this lineup's projection.
  const started = !!live.me && !!live.opp && hasKickedOff([live.me, live.opp])
  // Every starter on both sides is done: a result, with nothing left to simulate.
  const over = !!live.me && !!live.opp && isFinal([live.me, live.opp])
  const mine = context?.rosters.find(r => r.roster_id === context.myRosterId)
  const theirs = context?.rosters.find(r => r.roster_id === (live.opp?.rosterId ?? opp?.rosterId))
  const rec = (r: typeof mine) => (r ? `${r.wins}-${r.losses}` : undefined)
  const board: { you: BoardSide; them: BoardSide | null } =
    started && live.me && live.opp
      ? {
          you: { name: 'You', record: rec(mine), score: live.me.points.toFixed(1), sub: over ? 'Final' : `on pace ${live.me.projected.toFixed(1)}`, win: over ? null : live.me.winPct },
          them: { name: opp?.name ?? live.opp.team, record: rec(theirs), score: live.opp.points.toFixed(1), sub: over ? 'Final' : `on pace ${live.opp.projected.toFixed(1)}`, win: over ? null : live.opp.winPct },
        }
      : {
          you: { name: 'You', record: rec(mine), score: total.toFixed(1), sub: 'projected', win: winP },
          them: opp ? { name: opp.name, record: rec(theirs), score: opp.total.toFixed(1), sub: 'projected', win: winP != null ? 1 - winP : null } : null,
        }
  // Nothing to apply and nothing unsent: the week's status is a line in the hero, not a card.
  const quiet = !best && !differs

  const body = (
    <>
      {res && !res.ok && <ErrorBox message={res.error} onRetry={load} />}
      {!res && <Loading label="Reading this week's boards…" />}
      {d && content()}
    </>
  )
  if (embedded) return <View style={{ gap: 12 }}>{body}</View>
  return (
    <ScrollView
      ref={scroll}
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 28, gap: 12 }}
      refreshControl={
        <RefreshControl
          refreshing={busy && !!res}
          onRefresh={() => {
            load()
            live.load()
          }}
          tintColor={t.mute}
          colors={[t.acc]}
        />
      }
    >
      {body}
    </ScrollView>
  )

  function content() {
    if (!d) return null
    return (
        <>
          {!embedded && <Scoreboard you={board.you} them={board.them} />}

          {best ? (
            <Strip text={`Start ${name(best.inId)} over ${name(best.outId)} for +${best.gain.toFixed(1)}`} action="Apply" onPress={() => applySwap(best)} onDismiss={() => dismissSwap(best)} />
          ) : differs && guest ? (
            <Notice tone="acc" message="This lineup isn’t the one in Sleeper. Pass it on: Monte only sets your own." />
          ) : differs ? (
            <Strip text="Your changes aren't in Sleeper yet." action={setLabel} disabled={push.busy} onPress={sendLineup} />
          ) : null}
          {best && differs && !guest && (
            <Row style={{ paddingHorizontal: 4 }}>
              <T v="small" c="mute" style={{ flex: 1 }}>
                Your changes aren't in Sleeper yet.
              </T>
              <Btn kind="link" label={setLabel} disabled={push.busy} onPress={sendLineup} />
            </Row>
          )}
          {push.error && <ErrorBox message={push.error} onRetry={sendLineup} />}
          {push.note && <Notice message={push.note} />}

          {/* The Starters heading carries the hint, and the selection's actions once someone is picked up. */}
          <Row gap={10} style={{ paddingTop: 4, minHeight: 40 }}>
            {!sel && <T v="title" size={22}>Starters</T>}
            <T v={sel ? 'semi' : 'small'} size={sel ? 14 : undefined} color={sel ? t.acc : t.mute} style={{ flex: 1, textAlign: sel ? 'left' : 'right' }}>
              {editing ? hint : ''}
            </T>
            {!sel && (
              <Btn
                size="sm"
                kind={editing ? 'primary' : 'secondary'}
                bg={t.surf}
                label={onDone ? (differs ? 'Discard' : 'Done') : editing ? 'Done' : 'Edit lineup'}
                onPress={() => {
                  if (onDone) return onDone()
                  setEditing(e => !e)
                  setSel(null)
                }}
              />
            )}
            {sel && selIsStarter && (
              <Btn kind="link" label={simOut[sel] ? 'Undo sim out' : 'Sim out'} onPress={() => setSimOut(m => ({ ...m, [sel]: !m[sel] }))} />
            )}
            {sel && <Btn kind="link" label="Cancel" onPress={() => setSel(null)} />}
          </Row>

          {d.slots.map((s, i) => {
            const p = at(i)
            const on = !!p && p.id === sel
            const cand = !on && starterOk(i)
            return (
              <PlayerCard
                key={`s${i}`}
                badge={s.label}
                starter
                p={p}
                live={p ? livePlayer.get(p.id) : undefined}
                games={live.games}
                proj={p ? proj(p).toFixed(1) : '—'}
                out={!!p && !!simOut[p.id]}
                cue={cand ? (selIsStarter ? 'Swap in' : 'Put here') : ''}
                state={on ? 'on' : cand ? 'cand' : sel ? 'dim' : 'idle'}
                onPress={() => tapStarter(i)}
              />
            )
          })}
          <Section title="Bench" style={{ paddingTop: 12 }} />
          {bench.map(p => {
            const on = p.id === sel
            const cand = !!sel && benchOk(p)
            return (
              <PlayerCard
                key={p.id}
                badge={p.flag === 'Taxi' ? 'TX' : p.flag === 'IR' ? 'IR' : p.pos}
                p={p}
                live={livePlayer.get(p.id)}
                games={live.games}
                proj={p.startable ? p.proj.toFixed(1) : '—'}
                out={false}
                cue={cand ? 'Swap in' : ''}
                state={on ? 'on' : cand ? 'cand' : sel ? 'dim' : 'idle'}
                onPress={() => tapBench(p)}
              />
            )
          })}

          <Card gap={6} pad={14} style={{ marginTop: 12 }}>
            <T v="label">
              Week {d.week}
              {over ? ' · final' : ''}
              {started ? ` · before kickoff the sheet had it ${total.toFixed(1)}${opp ? ` to ${opp.total.toFixed(1)}` : ''}${winP != null ? `, ${winLabel(winP)} to win` : ''}` : ' · projected off the sheet'}
            </T>
            {changed && (
              <T v="small" c="ink2" num>
                In Sleeper {subTotal.toFixed(1)}
                {subWin != null ? ` (${winLabel(subWin)})` : ''} → proposed {total.toFixed(1)}
                {winP != null ? ` (${winLabel(winP)})` : ''}
              </T>
            )}
            <T v="small" c="mute">
              {basisLabel({ lineup: changed ? 'proposed' : 'submitted', source: 'monte', you: total, opp: opp?.total ?? null, win: winP, played: 0 })}
            </T>
            <Row gap={14} wrap style={{ marginTop: 4, rowGap: 4 }}>
              {/* the result is words beside the button, not the button's own label */}
              {opp && !over && <Btn size="sm" label={sim.busy ? 'Simulating…' : sim.text ? 'Run again' : `Run ${num(settings?.sims ?? 1000)} sims`} onPress={runSim} />}
              {opp && !over && !!sim.text && (
                <T v="smallSemi" num>
                  {sim.text}
                </T>
              )}
              <View style={{ flex: 1 }} />
              {changed && (
                <Btn
                  kind="link"
                  label="Reset"
                  onPress={() => {
                    setLineup(sleeperLineup)
                    setSimOut({})
                    setSel(null)
                  }}
                />
              )}
              <Btn kind="link" label={cmpOpen ? 'Hide comparison' : 'Compare with Matchups'} onPress={() => setCmpOpen(o => !o)} />
            </Row>
            {cmpOpen && <ProjCompare here="lineup" c={cmp} note={lw && !lw.ok ? `Couldn’t read League: ${lw.error}` : null} />}
            {quiet && <Note tone="pos" message={`${waved.length ? 'No other suggestions this week.' : 'Lineup is optimal for this week.'}${opp && total < opp.total ? " You're the underdog on paper." : ''}`} />}
            {staleSheetNote(d.sheet.modifiedAt) && <Note message={staleSheetNote(d.sheet.modifiedAt)!} />}
            {d.warnings.map(w => (
              <Note key={w} message={w} />
            ))}
          </Card>
          {waved.length > 0 && (
            <View style={{ gap: 6, paddingTop: 12 }}>
              <T v="label">Dismissed this week · {waved.length}</T>
              {waved.map(w => (
                <Row key={w.key} gap={12} style={{ paddingVertical: 10, paddingHorizontal: 14, borderRadius: 6, backgroundColor: t.surf }}>
                  <T v="small" c="mute" style={{ flex: 1 }}>
                    {describe(w)}
                  </T>
                  <Btn kind="link" label="Restore" onPress={() => restore(w)} />
                </Row>
              ))}
            </View>
          )}

          <About title="Where these numbers come from">
            Ranks from {sheetName(d.sheet.name, hide)} › Week {d.boardWeek ?? '?'}. Proj is the sheet's rank mapped to the points per game that rank scored last season in this league's
            scoring. The order is the signal; totals are approximate. Pull down to refresh.
          </About>
        </>
    )
  }
}

/** The suggestion strip: an ink block with one line and one action, and maybe a Dismiss. */
function Strip({ text, action, onPress, disabled, onDismiss }: { text: string; action: string; onPress: () => void; disabled?: boolean; onDismiss?: () => void }) {
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 14, paddingRight: 12, borderRadius: 6, backgroundColor: t.ink }}>
      <View style={{ flex: 1, gap: 1 }}>
        <T v="label" color="#B23A0C">
          Monte says
        </T>
        <T v="bold" color={t.bg}>
          {text}
        </T>
      </View>
      {onDismiss && <Btn kind="link" size="sm" label="Dismiss" onPress={onDismiss} />}
      <Btn kind="primary" size="sm" label={action} onPress={onPress} disabled={disabled} style={{ minHeight: 40 }} />
    </View>
  )
}

/** A starter or bench player as a portrait block, with the tap-to-swap states. Once his game has
 *  started the big number is his points and the projection drops to the small line. With no
 *  projection (he can't start, or the board doesn't rank him) the slot holds a quiet dash and no
 *  "proj" label. */
function PlayerCard(props: {
  badge: string
  starter?: boolean
  p: SSPlayer | null
  live?: MatchPlayer
  games: Record<string, import('@monte/core/nflLive').NflScore>
  proj: string
  out: boolean
  cue: string
  state: 'idle' | 'on' | 'cand' | 'dim'
  onPress: () => void
}) {
  const { p } = props
  const tag = p && tagOf(p)
  const game = gameLine(p?.team, props.games)
  const played = !!props.live && (props.live.state === 'live' || props.live.state === 'done')
  const noProj = !p || props.proj === '—' || props.live?.state === 'bye'
  // He's done and had no part in it (inactive, or on IR): a dash, not 0.0.
  const sat = played && props.live!.points === 0 && noProj
  const line = p ? [game.text || [p.team, p.matchup].filter(Boolean).join(' '), p.rankLabel].filter(Boolean).join(' · ') : 'Tap a bench player to fill it'
  return (
    <PlayerBlock
      id={p?.id ?? null}
      team={p?.team ?? null}
      badge={props.badge.replace('SUPER_FLEX', 'SF').replace(/^(REC_|WRRB_)?FLEX$/, 'FLX')}
      height={props.starter ? 66 : 60}
      state={props.state}
      onPress={props.onPress}
      accessibilityLabel={p ? p.name : `Empty ${props.badge}`}
      name={
        p ? (
          <>
            <T v="bold" size={16} c={props.starter ? 'ink' : 'ink2'} lines={1} style={{ flexShrink: 1 }}>
              {p.name}
            </T>
            {props.out ? <Tag label="Sim out" tone="bad" /> : tag && tag.label !== 'Locked' && <Tag label={tag.label} tone={tag.tone} />}
          </>
        ) : (
          <T v="bold" size={16} c="mute">
            Empty
          </T>
        )
      }
      line={line}
      live={game.live}
      onLine={game.game ? () => openGame(game.game!) : undefined}
      big={sat || (!played && noProj) ? '–' : played ? props.live!.points.toFixed(1) : props.proj}
      dimBig={!played || sat}
      small={noProj ? '' : played ? `proj ${props.proj}` : 'proj'}
      cue={props.cue}
    />
  )
}
