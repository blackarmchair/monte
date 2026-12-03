// Does scouting predict anything? Each manager's most recent trades are hidden, the reads are
// rebuilt from only what came before, and each read is scored on the hidden trades against a
// baseline that knows nothing about that manager: another manager's list, or the managers the
// read didn't flag. A read that can't beat its baseline has no business moving a price.
//
// Only reads that can be rebuilt as of a past date are tested: the ones made from trades. What a
// manager holds today can't be wound back, so "held on several teams" is not tested here, only
// "traded for in more than one league".
import type { Dossier } from './dossier'
import type { ScoutTrade } from './events'

export type BacktestCheck = {
  key: 'guys' | 'fades' | 'consolidate' | 'picks' | 'sends' | 'premium' | 'bids'
  title: string
  /** what the read claims, in a sentence */
  claim: string
  /** hidden trades the claim was scored on */
  n: number
  /** how often it came true for the managers it was made about, and for the baseline (shares; for `premium`, edges) */
  rate: number
  baseline: number
  verdict: 'holds' | 'weak' | 'fails' | 'too few'
  /** the result in words */
  result: string
}
export type Backtest = { managers: number; trades: number; hiddenDays: number; checks: BacktestCheck[] }

const DAY_MS = 86_400_000
export const HIDDEN_DAYS = 90
/** Fewer hidden trades than this and a check says nothing either way. */
const MIN_N = 20
/** Trades before the cutoff a manager needs for a habit (shape, sending) to be called. */
const MIN_TRAIN = 6
/** The share of fewer-pieces-back trades that flags a consolidator here. At 0.5 almost nobody qualifies. */
const CONSOLIDATES = 0.4

const pct = (x: number) => `${Math.round(x * 100)}%`
const isPlayer = (a: ScoutTrade['got'][number]): a is Extract<ScoutTrade['got'][number], { kind: 'player' }> => a.kind === 'player'

/** Players traded for (`got`) or away (`gave`) in two or more leagues, net of the other direction: theirGuys / theirFades, from trades alone. */
function repeats(trades: ScoutTrade[], side: 'got' | 'gave'): Set<string> {
  const other = side === 'got' ? 'gave' : 'got'
  const tally = (s: 'got' | 'gave') => {
    const m = new Map<string, Set<string>>()
    for (const t of trades) for (const a of t[s]) if (isPlayer(a)) (m.get(a.id) ?? m.set(a.id, new Set()).get(a.id)!).add(t.league.name || t.league.id)
    return m
  }
  const mine = tally(side)
  const against = tally(other)
  return new Set([...mine].filter(([id, ls]) => ls.size >= 2 && ls.size > (against.get(id)?.size ?? 0)).map(([id]) => id))
}

const share = (xs: boolean[]) => (xs.length ? xs.filter(Boolean).length / xs.length : 0)
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0
}

/** A list read (their guys, their fades): hits with a manager's own list against hits with everyone else's. */
function listCheck(ms: Manager[], side: 'got' | 'gave', key: 'guys' | 'fades', title: string, claim: string): BacktestCheck {
  const withList = ms.filter(m => m[key].size > 0 && m.test.length > 0)
  const hit = (t: ScoutTrade, list: Set<string>) => t[side].some(a => isPlayer(a) && list.has(a.id))
  const own: boolean[] = []
  const others: boolean[] = []
  for (const m of withList)
    for (const t of m.test) {
      own.push(hit(t, m[key]))
      for (const o of withList) if (o !== m) others.push(hit(t, o[key]))
    }
  const rate = share(own)
  const baseline = share(others)
  const lift = baseline > 0 ? rate / baseline : rate > 0 ? Infinity : 1
  const verdict = own.length < MIN_N || withList.length < 2 ? 'too few' : lift >= 1.5 ? 'holds' : lift >= 1.15 ? 'weak' : 'fails'
  const verb = side === 'got' ? 'brought in' : 'sent away'
  return {
    key,
    title,
    claim,
    n: own.length,
    rate,
    baseline,
    verdict,
    result: `${pct(rate)} of their hidden trades ${verb} a player on their own list; another manager's list matched ${pct(baseline)} of the time${Number.isFinite(lift) && baseline > 0 ? ` (${lift.toFixed(1)}×)` : ''}.`,
  }
}

/** A habit read: how often the flagged managers then did it, against the managers who weren't flagged. */
function habitCheck(o: { key: BacktestCheck['key']; title: string; claim: string; flagged: Manager[]; rest: Manager[]; did: (t: ScoutTrade) => boolean | null; what: string }): BacktestCheck {
  const outcomes = (ms: Manager[]) => ms.flatMap(m => m.test.map(o.did).filter((x): x is boolean => x != null))
  const a = outcomes(o.flagged)
  const b = outcomes(o.rest)
  const rate = share(a)
  const baseline = share(b)
  const gap = rate - baseline
  const verdict = a.length < MIN_N || b.length < MIN_N ? 'too few' : gap >= 0.1 ? 'holds' : gap >= 0.04 ? 'weak' : 'fails'
  return { key: o.key, title: o.title, claim: o.claim, n: a.length, rate, baseline, verdict, result: `Managers flagged for it ${o.what} in ${pct(rate)} of their hidden trades; the rest did in ${pct(baseline)}.` }
}

type Manager = { train: ScoutTrade[]; test: ScoutTrade[]; guys: Set<string>; fades: Set<string>; edges: Record<string, number> }

export function backtest(dossiers: Dossier[], o: { now?: number; hiddenDays?: number } = {}): Backtest {
  const now = o.now ?? Date.now()
  const hiddenDays = o.hiddenDays ?? HIDDEN_DAYS
  const cut = now - hiddenDays * DAY_MS
  const ms: Manager[] = dossiers.map(d => {
    const dyn = d.trades.filter(t => t.league.dynasty)
    const train = dyn.filter(t => t.at < cut)
    return { train, test: dyn.filter(t => t.at >= cut && t.at <= now), guys: repeats(train, 'got'), fades: repeats(train, 'gave'), edges: d.prices?.edges ?? {} }
  })
  const habit = (flag: (train: ScoutTrade[]) => boolean | null) => {
    const called = ms.map(m => ({ m, f: m.train.length >= MIN_TRAIN ? flag(m.train) : null })).filter(x => x.f != null)
    return { flagged: called.filter(x => x.f).map(x => x.m), rest: called.filter(x => !x.f).map(x => x.m) }
  }
  const consolidated = (t: ScoutTrade) => t.got.length < t.gave.length
  const pickNet = (t: ScoutTrade) => t.got.filter(a => a.kind === 'pick').length - t.gave.filter(a => a.kind === 'pick').length
  const avg = (ts: ScoutTrade[], f: (t: ScoutTrade) => number) => ts.reduce((s, t) => s + f(t), 0) / Math.max(1, ts.length)
  const sentShare = (ts: ScoutTrade[]) => {
    const known = ts.filter(t => t.proposed != null)
    return known.length >= MIN_TRAIN ? share(known.map(t => !!t.proposed)) : null
  }

  // What their guys cost them: the edge on hidden trades that brought one in, against their other hidden trades.
  const guyEdges: number[] = []
  const otherEdges: number[] = []
  for (const m of ms)
    for (const t of m.test) {
      const e = m.edges[t.id]
      if (e == null) continue
      ;(t.got.some(a => isPlayer(a) && m.guys.has(a.id)) ? guyEdges : otherEdges).push(e)
    }
  const gEdge = median(guyEdges)
  const oEdge = median(otherEdges)
  const premium: BacktestCheck = {
    key: 'premium',
    title: 'They pay up for their guys',
    claim: 'A trade that brings in a player they have chased before costs them more, at market value, than their other trades.',
    n: guyEdges.length,
    rate: gEdge,
    baseline: oEdge,
    verdict: guyEdges.length < MIN_N || otherEdges.length < MIN_N ? 'too few' : oEdge - gEdge >= 0.05 ? 'holds' : oEdge - gEdge >= 0.02 ? 'weak' : 'fails',
    result: `Their typical edge was ${Math.round(gEdge * 100)}% on hidden trades for one of their guys, and ${Math.round(oEdge * 100)}% on their others.`,
  }

  // Bidding: managers whose earlier bids ran above the room's typical bid, on whether their hidden bids did too.
  const bidders = dossiers.map(d => {
    const real = (d.faab?.bids ?? []).filter(([, p]) => p > 0.01)
    return { before: real.filter(([at]) => at < cut).map(([, p]) => p), after: real.filter(([at]) => at >= cut && at <= now).map(([, p]) => p) }
  })
  const line = median(bidders.flatMap(b => b.before))
  const called = bidders.filter(b => b.before.length >= MIN_TRAIN)
  const highHits = called.filter(b => median(b.before) > line).flatMap(b => b.after.map(p => p > line))
  const lowHits = called.filter(b => median(b.before) <= line).flatMap(b => b.after.map(p => p > line))
  const bids: BacktestCheck = {
    key: 'bids',
    title: 'Big bidders',
    claim: 'A manager whose waiver bids ran above the room’s typical bid keeps bidding above it.',
    n: highHits.length,
    rate: share(highHits),
    baseline: share(lowHits),
    verdict: highHits.length < MIN_N || lowHits.length < MIN_N ? 'too few' : share(highHits) - share(lowHits) >= 0.1 ? 'holds' : share(highHits) - share(lowHits) >= 0.04 ? 'weak' : 'fails',
    result: `Managers flagged for it bid over the room's typical ${pct(line)} of a budget in ${pct(share(highHits))} of their hidden bids; the rest did in ${pct(share(lowHits))}.`,
  }

  return {
    managers: ms.filter(m => m.test.length > 0).length,
    trades: ms.reduce((s, m) => s + m.test.length, 0),
    hiddenDays,
    checks: [
      listCheck(ms, 'got', 'guys', 'Their guys', 'A player they have traded for in more than one league is one they will trade for again.'),
      listCheck(ms, 'gave', 'fades', 'Their fades', 'A player they have traded away in more than one league is one they will trade away again.'),
      premium,
      habitCheck({ key: 'consolidate', title: 'Consolidators', claim: 'A manager who usually comes away with fewer pieces keeps doing it.', ...habit(tr => share(tr.map(consolidated)) >= CONSOLIDATES), did: consolidated, what: 'came away with fewer pieces' }),
      habitCheck({ key: 'picks', title: 'Pick buyers', claim: 'A manager who gains picks trade after trade keeps gaining them.', ...habit(tr => avg(tr, pickNet) >= 0.4), did: t => pickNet(t) > 0, what: 'gained picks' }),
      bids,
      habitCheck({ key: 'sends', title: 'Who sends the offer', claim: 'A manager who sends most of the offers in their trades keeps sending them.', ...habit(tr => { const s = sentShare(tr); return s == null ? null : s >= 0.65 }), did: t => t.proposed, what: 'sent the offer' }),
    ],
  }
}
