// Lineup: this week's lineup off the sheet's weekly boards. Your game as the scoreboard (live points
// once anyone has played, the projection until then) and the best swap on top, then your starters
// and bench as portrait blocks beside your opponent's starters and the league's other games. Click a player to select
// him, then a highlighted slot or player to swap; click him again to cancel. Set in Sleeper sends
// the lineup on screen. It is My team's first tab: `head` is that page's tab row.
import { sheetName } from '@shared/names'
import { staleSheetNote } from '@shared/inbox'
import { dismissLineup, lineupDismissed, restoreLineup, swapKey, type LineupDismissal } from '@shared/dismiss'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { hasKickedOff, isFinal, winLabel, type LeagueWeek, type MatchPlayer } from '@shared/leagueWeek'
import { gameLine, type NflScore } from '@shared/nflLive'
import { AroundLeague, OpponentBlock, PlayerBlock, Scoreboard, useMyMatchup, type BoardSide } from './Scoreboard'
import { basisLabel, compareBases } from '@shared/projBasis'
import type { Result, SSPlayer, StartSitData } from '@shared/types'
import { anonStartSit } from './names'
import { useApp } from './store'
import { ConnectModal } from './SleeperSend'
import { BasisLine, ProjCompare } from './ProjCompare'
import { Btn, ErrorBox, Link, Loading, NeedsSheet, Notice, num, Tag, TeamAvatar } from './ui'
import { benchOnly, ELIG, eligible, normCdf, tagOf, WIN_SD, type Swap } from '@shared/startSitLogic'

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

/** What was last set in Sleeper from here. Sleeper's REST read is cached, so a Refresh right after
 *  a push can still show the old lineup; this is the baseline until the next load. */
type Sent = { lineup: Array<string | null>; starters: string[] }

export default function Lineup({ head }: { head?: ReactNode }) {
  const { context, settings, setSettings, settingsSaved, dataVersion, sheet, hide, showToast, guest, openPlayer, openGame } = useApp()
  // The league's live read of the same game: scores, each starter's points, every NFL game by team.
  const live = useMyMatchup()
  const livePlayer = useMemo(() => {
    const m = new Map<string, MatchPlayer>()
    for (const p of [...(live.me?.starters ?? []), ...(live.me?.bench ?? [])]) m.set(p.id, p)
    return m
  }, [live.me])
  const leagueId = context?.league.league_id
  const [res, setRes] = useState<Result<StartSitData> | null>(null)
  const [busy, setBusy] = useState(false)
  const [lineup, setLineup] = useState<Array<string | null>>([])
  const [simOut, setSimOut] = useState<Record<string, boolean>>({})
  /** the player picked up for a swap */
  const [sel, setSel] = useState<string | null>(null)
  const [sim, setSim] = useState<{ busy: boolean; text: string | null }>({ busy: false, text: null })
  const [sent, setSent] = useState<Sent | null>(null)
  const [push, setPush] = useState<{ busy: boolean; error: string | null; note: string | null }>({ busy: false, error: null, note: null })
  const [connect, setConnect] = useState<{ error: string | null } | null>(null)
  // Matchups' read of the same game, fetched when the comparison opens.
  const [cmpOpen, setCmpOpen] = useState(false)
  const [lw, setLw] = useState<Result<LeagueWeek> | null>(null)
  useEffect(() => {
    if (cmpOpen && !lw && leagueId) void window.monte.leagueWeek(leagueId).then(setLw)
  }, [cmpOpen, lw, leagueId])

  const load = () => {
    if (!leagueId || !settings.userId || !sheet) return
    setBusy(true)
    void window.monte.startSit(leagueId, settings.userId).then(r => {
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
  useEffect(load, [leagueId, settings.userId, dataVersion, !!sheet]) // eslint-disable-line react-hooks/exhaustive-deps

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
  const waved = useMemo(() => (d ? lineupDismissed(settings, leagueId, d.week) : []), [settings, leagueId, d])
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
    if (!d || !leagueId) return
    const label = `Start ${players.get(s.inId)?.name ?? 'him'} over ${s.outId ? players.get(s.outId)?.name ?? 'him' : 'an empty slot'} for +${s.gain.toFixed(1)}.`
    void setSettings({ dismissedLineup: dismissLineup(settings, [{ leagueId, week: d.week, key: swapKey(s.inId, s.outId), label }]) })
  }
  const restore = (w: LineupDismissal) => leagueId && void setSettings({ dismissedLineup: restoreLineup(settings, leagueId, w.week, [w.key]) })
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

  // ---- click to swap ----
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
    const r = await window.monte.setLineup({ leagueId: leagueId!, rosterId: d.rosterId, week: d.week, expected, starters })
    if (r.ok) {
      setSent({ lineup: [...lineup], starters })
      setPush({ busy: false, error: null, note: r.value.mismatch })
      return showToast('Lineup set in Sleeper')
    }
    setPush({ busy: false, error: r.needsConnect ? null : r.error, note: null })
    if (r.needsConnect) {
      // a refused token was dropped in main; keep the app's settings in step
      settingsSaved(await window.monte.getSettings())
      setConnect({ error: r.error === 'Connect Sleeper first.' ? null : r.error })
    }
  }

  const runSim = () => {
    if (!opp || sim.busy) return
    setSim({ busy: true, text: null })
    const n = settings.sims ?? 1000
    window.setTimeout(() => {
      const wins = simWins(total - opp.total, n)
      setSim({ busy: false, text: `Won ${num(wins)} of ${num(n)} sims (${winLabel(wins / n)})` })
    }, 30)
  }

  if (!sheet)
    return (
      <div className="page stack" style={{ gap: 20 }}>
        {head}
        <NeedsSheet />
      </div>
    )

  const name = (id: string | null) => (id ? players.get(id)?.name ?? '' : 'an empty slot')
  const wpColor = winP == null ? 'var(--ink)' : winP > 0.6 ? 'var(--pos)' : winP < 0.4 ? 'var(--neg)' : 'var(--warn)'
  const selIsStarter = selFrom >= 0
  const hint = !sel
    ? 'Click a player, then click where they should go.'
    : selIsStarter
    ? movable(selFrom)
      ? `Swapping ${name(sel)}. Click a highlighted player.`
      : `${name(sel)} is locked for this week.`
    : `Moving ${name(sel)}. Click a highlighted slot.`
  const setLabel = push.busy ? 'Setting…' : 'Set in Sleeper'
  // The board: the league's live score once anyone has played; until then this lineup's projection.
  const started = !!live.me && !!live.opp && hasKickedOff([live.me, live.opp])
  // Every starter on both sides is done: the week reads as a result, with nothing left to set or simulate.
  const over = !!live.me && !!live.opp && isFinal([live.me, live.opp])
  const mine = context?.rosters.find(r => r.roster_id === context.myRosterId)
  const theirs = context?.rosters.find(r => r.roster_id === (live.opp?.rosterId ?? opp?.rosterId))
  const rec = (r: typeof mine) => (r ? `${r.wins}-${r.losses}` : undefined)
  // In guest mode the lineup on show is the friend's.
  const who = guest ? (hide ? 'A friend' : guest.name) : 'You'
  const board: { you: BoardSide; them: BoardSide | null } =
    started && live.me && live.opp
      ? {
          you: { name: who, record: rec(mine), score: live.me.points.toFixed(1), sub: over ? 'Final' : `on pace for ${live.me.projected.toFixed(1)}`, win: over ? null : live.me.winPct },
          them: { name: opp?.name ?? live.opp.team, record: rec(theirs), score: live.opp.points.toFixed(1), sub: over ? 'Final' : `on pace for ${live.opp.projected.toFixed(1)}`, win: over ? null : live.opp.winPct },
        }
      : {
          you: { name: who, record: rec(mine), score: total.toFixed(1), sub: 'projected', win: winP },
          them: opp ? { name: opp.name, record: rec(theirs), score: opp.total.toFixed(1), sub: 'projected', win: winP != null ? 1 - winP : null } : null,
        }

  return (
    <div className="page stack" style={{ gap: 20 }}>
      {head}
      {res && !res.ok && <ErrorBox message={res.error} onRetry={load} />}
      {!res && <Loading label="Reading this week's boards…" />}
      {connect && (
        <ConnectModal
          why="Monte sets your lineup with your Sleeper session. Connect once and Set in Sleeper sends the lineup on screen."
          error={connect.error}
          onClose={() => setConnect(null)}
          onDone={s => {
            settingsSaved(s)
            setConnect(null)
            void sendLineup()
          }}
        />
      )}

      {d && (
        <>
          <Scoreboard you={board.you} them={board.them} />
          {/* The change to make sits beside the tools; an optimal lineup is a status line instead. */}
          <div style={{ display: 'grid', gridTemplateColumns: best || differs || changed ? 'minmax(0,1fr) minmax(0,1fr)' : 'minmax(0,1fr)', gap: 16 }}>
            <div className="card row" style={{ justifyContent: 'space-between', gap: 16, padding: '14px 18px' }}>
              <div className="stack" style={{ gap: 4, minWidth: 0 }}>
                <span className="label">
                  Week {d.week}
                  {over ? ' · final' : ''}
                  {started ? ` · before kickoff the sheet had it ${total.toFixed(1)}${opp ? ` to ${opp.total.toFixed(1)}` : ''}${winP != null ? `, ${winLabel(winP)} to win` : ''}` : ' · projected off the sheet'}
                </span>
                {changed && (
                  <span className="sub num">
                    In Sleeper {subTotal.toFixed(1)}
                    {subWin != null ? ` (${winLabel(subWin)})` : ''} → {total.toFixed(1)}
                    {winP != null ? ` (${winLabel(winP)})` : ''}
                  </span>
                )}
                <BasisLine
                  label={basisLabel({ lineup: changed ? 'proposed' : 'submitted', source: 'monte', you: total, opp: opp?.total ?? null, win: winP, played: 0 })}
                  open={cmpOpen}
                  onToggle={() => setCmpOpen(o => !o)}
                  other="League"
                />
              </div>
              {/* The result is words beside the button, not the button's own label. */}
              {opp && !over && (
                <span className="row" style={{ gap: 12, flex: 'none' }}>
                  {sim.text && <span className="num" style={{ fontWeight: 700 }}>{sim.text}</span>}
                  <Btn size="sm" label={sim.busy ? 'Simulating…' : sim.text ? 'Run again' : `Run ${num(settings.sims ?? 1000)} sims`} onClick={runSim} />
                </span>
              )}
            </div>
            {(best || differs || changed) && (
            <div className="card stack" style={{ background: best || differs ? 'var(--ink)' : 'var(--surf)', color: best || differs ? 'var(--bg)' : 'var(--ink)', justifyContent: 'center', gap: 10, padding: '14px 18px' }}>
              <span style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.3, textWrap: 'pretty' }}>
                {best
                  ? `Start ${name(best.inId)} over ${name(best.outId)} for +${best.gain.toFixed(1)} pts.`
                  : differs
                  ? guest
                    ? 'This lineup isn’t the one in Sleeper. Pass it on: Monte only sets your own.'
                    : "Your changes aren't in Sleeper yet."
                  : `${waved.length ? 'No other suggestions this week.' : 'Your lineup is optimal for this week.'}${opp && total < opp.total ? " You're the underdog on paper." : ''}`}
              </span>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {best && <Btn kind="primary" label="Apply swap" onClick={() => applySwap(best)} style={{ minHeight: 42 }} />}
                {best && <Link label="Dismiss" onClick={() => dismissSwap(best)} />}
                {differs && !guest && <Btn kind={best ? 'secondary' : 'primary'} label={setLabel} disabled={push.busy} onClick={sendLineup} style={{ minHeight: 42 }} />}
                {changed && (
                  <Link
                    label="Reset"
                    onClick={() => {
                      setLineup(sleeperLineup)
                      setSimOut({})
                      setSel(null)
                    }}
                  />
                )}
              </div>
            </div>
            )}
          </div>
          {!best && !differs && !changed && !over && (
            <Notice tone="pos" message={`${waved.length ? 'No other suggestions this week.' : 'Your lineup is optimal for this week.'}${opp && total < opp.total ? " You're the underdog on paper." : ''}`} />
          )}
          {cmpOpen && (
            <ProjCompare
              here="lineup"
              c={cmp}
              note={lw && !lw.ok ? `Couldn’t read League: ${lw.error}` : null}
            />
          )}
          {push.error && <ErrorBox message={push.error} onRetry={sendLineup} />}
          {push.note && <Notice message={push.note} />}
          {staleSheetNote(d.sheet.modifiedAt) && <Notice message={staleSheetNote(d.sheet.modifiedAt)!} />}
          {d.warnings.map(w => (
            <Notice key={w} message={w} />
          ))}

          {!over && (
            <div className="row" style={{ gap: 14, minHeight: 32 }}>
              <span style={{ fontSize: 14, color: sel ? 'var(--acc)' : 'var(--mute)' }}>{hint}</span>
              {sel && selIsStarter && <Link label={simOut[sel] ? 'Undo sim out' : 'Sim out'} onClick={() => setSimOut(m => ({ ...m, [sel]: !m[sel] }))} />}
              {sel && <Link label="Cancel" onClick={() => setSel(null)} />}
            </div>
          )}

          {/* Yours on the left, theirs on the right, facing each other across a rule; starters level with starters, bench with bench. */}
          <div style={{ display: 'grid', gridTemplateColumns: live.opp ? 'minmax(0,1fr) minmax(0,1fr)' : 'minmax(0,1fr)', alignItems: 'start' }}>
            <div className="stack" style={{ gap: 8, paddingRight: live.opp ? 20 : 0 }}>
              <div className="row" style={{ gap: 10, minHeight: 40 }}>
                {mine && <TeamAvatar rid={mine.roster_id} name="You" size={34} />}
                <span className="title-l">{guest ? 'Lineup' : 'Your lineup'}</span>
              </div>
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
                    onClick={() => (over ? p && openPlayer(p.id, p.name) : tapStarter(i))}
                  />
                )
              })}
              <span className="title-l" style={{ fontSize: 20, color: 'var(--mute)', padding: '14px 0 2px' }}>
                {guest ? 'Bench' : 'Your bench'}
              </span>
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
                    onClick={() => (over ? openPlayer(p.id, p.name) : tapBench(p))}
                  />
                )
              })}
            </div>
            {live.opp && (
              <div className="stack" style={{ gap: 8, paddingLeft: 20, borderLeft: '2px solid var(--surf2)' }}>
                <div className="row" style={{ gap: 10, minHeight: 40, flexDirection: 'row-reverse' }}>
                  <TeamAvatar rid={live.opp.rosterId} name={opp?.name ?? live.opp.team} size={34} src={hide ? null : live.opp.avatar} />
                  <span className="title-l trunc" style={{ textAlign: 'right' }}>
                    {opp?.name ?? live.opp.team}
                  </span>
                  <span className="label" style={{ flex: 1 }}>
                    Opponent
                  </span>
                </div>
                {live.opp.starters.map((p, i) => (
                  <OpponentBlock key={`${p.id}|${i}`} p={p} games={live.games} onOpen={openPlayer} onGame={openGame} />
                ))}
                <span className="title-l" style={{ fontSize: 20, color: 'var(--mute)', padding: '14px 0 2px', textAlign: 'right' }}>
                  Their bench
                </span>
                {(live.opp.bench ?? []).map(p => (
                  <OpponentBlock key={p.id} p={p} games={live.games} onOpen={openPlayer} onGame={openGame} bench />
                ))}
              </div>
            )}
          </div>
          <AroundLeague others={live.others} hide={hide} />

          {waved.length > 0 && (
            <section className="stack" style={{ gap: 6 }}>
              <span className="label">Dismissed this week · {waved.length}</span>
              {waved.map(w => (
                <div key={w.key} className="row" style={{ gap: 14, padding: '8px 14px', borderRadius: 6, background: 'var(--surf)' }}>
                  <span className="small mute" style={{ flex: 1, minWidth: 0 }}>
                    {describe(w)}
                  </span>
                  <Link label="Restore" onClick={() => restore(w)} />
                </div>
              ))}
            </section>
          )}

          <div className="row" style={{ gap: 16, alignItems: 'flex-start' }}>
            <span className="small mute" style={{ flex: 1, maxWidth: 820 }}>
              Ranks from {sheetName(d.sheet.name, hide)} › Week {d.boardWeek ?? '?'}. Proj is the sheet's rank mapped to the points per game that rank scored last season in this league's
              scoring. The order is the signal; totals are approximate.
            </span>
            <Btn size="sm" label={busy ? 'Refreshing…' : 'Refresh'} disabled={busy} onClick={load} bg="var(--surf)" />
          </div>
        </>
      )}
    </div>
  )
}

/** A starter or bench player as a portrait block, with the click-to-swap states. Once his game has
 *  started the big number is his points and the projection drops to the small figure beside it.
 *  With no projection (he can't start, or the board doesn't rank him) the slot holds a quiet dash
 *  and no "proj" label. */
function PlayerCard(props: {
  badge: string
  starter?: boolean
  p: SSPlayer | null
  live?: MatchPlayer
  games: Record<string, NflScore>
  proj: string
  out: boolean
  cue: string
  state: 'idle' | 'on' | 'cand' | 'dim'
  onClick: () => void
}) {
  const { openGame } = useApp()
  const { p } = props
  const tag = p && tagOf(p)
  const game = gameLine(p?.team, props.games)
  const played = !!props.live && (props.live.state === 'live' || props.live.state === 'done')
  const noProj = !p || props.proj === '—' || props.live?.state === 'bye'
  // He's done and had no part in it (inactive, or on IR): a dash, not 0.0.
  const sat = played && props.live!.points === 0 && noProj
  return (
    <PlayerBlock
      id={p?.id ?? null}
      team={p?.team ?? null}
      badge={props.badge.replace('SUPER_FLEX', 'SF').replace(/^(REC_|WRRB_)?FLEX$/, 'FLX')}
      height={props.starter ? 58 : 52}
      state={props.state}
      onClick={props.onClick}
      title={p ? p.flag || undefined : undefined}
      name={
        p ? (
          <>
            <span className="trunc" style={{ fontWeight: 700, color: props.starter ? 'var(--ink)' : 'var(--ink2)' }}>
              {p.name}
            </span>
            {props.out ? <Tag label="Sim out" tone="bad" /> : tag && tag.label !== 'Locked' && <Tag label={tag.label} tone={tag.tone} />}
          </>
        ) : (
          <span className="mute" style={{ fontWeight: 700 }}>
            Empty
          </span>
        )
      }
      line={p ? [game.text || [p.team, p.matchup].filter(Boolean).join(' '), p.rankLabel].filter(Boolean).join(' · ') : 'Click a bench player to fill it'}
      live={game.live}
      onLine={game.game ? () => openGame(game.game!.id) : undefined}
      big={sat || (!played && noProj) ? '–' : played ? props.live!.points.toFixed(1) : props.proj}
      dimBig={!played || sat}
      small={noProj ? '' : played ? `proj ${props.proj}` : 'proj'}
      cue={props.cue}
    />
  )
}
