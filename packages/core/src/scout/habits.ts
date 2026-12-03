// Two more reads from a manager's history in every league: how they bid on waivers, and what they
// take in rookie drafts. Sleeper publishes losing claims with their bids, so a bidding habit is
// read from every bid, not only the ones that won.
import { sampleOf, type Sample } from './dossier'
import { isSkill, playerName, type ScoutClaim, type ScoutMeta, type ScoutPick } from './events'

const BIDS: [number, number, number] = [5, 15, 40]
const PICKS: [number, number, number] = [4, 10, 20]
const POS = ['QB', 'RB', 'WR', 'TE']
/** A bid at or under this share of the budget is a throwaway. */
const TOKEN_BID = 0.01
const POS_MIN = 3
const DRAFT_GAP = 0.08

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0
}

export type FaabRead = {
  sample: Sample
  /** their typical bid, and a high one (four in five are under it), as shares of a season's budget */
  medianPct: number
  highPct: number
  /** share of their claims that went through */
  winPct: number
  /** share of their bids that were throwaways */
  tokenPct: number
  byPos: Record<string, { n: number; median: number; high: number }>
  /** every bid as [when, share of budget], newest first (the backtest reads these) */
  bids: Array<[number, number]>
}

/** Null with too few bids to call it a habit. Throwaway bids are counted, then left out of the typical bid. */
export function faabRead(claims: ScoutClaim[], meta: ScoutMeta): FaabRead | null {
  const sample = sampleOf(claims.length, BIDS)
  if (sample.level === 0) return null
  const real = claims.filter(c => c.pct > TOKEN_BID)
  const of = (cs: ScoutClaim[]) => cs.map(c => c.pct)
  const byPos: FaabRead['byPos'] = {}
  for (const p of POS) {
    const cs = real.filter(c => meta[c.id]?.position === p)
    if (cs.length >= POS_MIN) byPos[p] = { n: cs.length, median: quantile(of(cs), 0.5), high: quantile(of(cs), 0.8) }
  }
  return {
    sample,
    medianPct: quantile(of(real), 0.5),
    highPct: quantile(of(real), 0.8),
    winPct: claims.filter(c => c.won).length / claims.length,
    tokenPct: 1 - real.length / claims.length,
    byPos,
    bids: claims.map(c => [c.at, Math.round(c.pct * 1000) / 1000]),
  }
}

export type DraftRead = {
  sample: Sample
  /** positions that make up more (+1) or less (−1) of their rookie picks than of the drafts they were in */
  leans: Array<{ pos: string; lean: 1 | -1; mine: number; base: number }>
  /** the most recent rookie class they drafted: who they took, and in how many leagues */
  latest: { season: string; picks: Array<{ id: string; name: string; pos: string; team: string; times: number }> } | null
}

export function draftRead(picks: ScoutPick[], base: Record<string, number>, meta: ScoutMeta): DraftRead | null {
  const skill = picks.filter(p => isSkill(meta[p.id]?.position))
  const sample = sampleOf(skill.length, PICKS)
  if (sample.level === 0) return null
  const baseN = POS.reduce((s, p) => s + (base[p] ?? 0), 0)
  const leans: DraftRead['leans'] = []
  for (const pos of POS) {
    const mine = skill.filter(p => meta[p.id]?.position === pos).length / skill.length
    const b = baseN ? (base[pos] ?? 0) / baseN : 0
    if (Math.abs(mine - b) >= DRAFT_GAP) leans.push({ pos, lean: mine > b ? 1 : -1, mine, base: b })
  }
  const season = skill.map(p => p.season).sort().pop()
  const times = new Map<string, number>()
  for (const p of skill) if (p.season === season) times.set(p.id, (times.get(p.id) ?? 0) + 1)
  return {
    sample,
    leans: leans.sort((a, b) => Math.abs(b.mine - b.base) - Math.abs(a.mine - a.base)),
    latest: season
      ? {
          season,
          picks: [...times]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([id, n]) => ({ id, name: playerName(id, meta[id]), pos: meta[id]?.position ?? '', team: meta[id]?.team ?? '', times: n })),
        }
      : null,
  }
}

export type BidGuide = {
  /** league-mates with a bidding habit to go on */
  n: number
  /** the range of their typical bids on this position, in this league's dollars */
  low: number
  high: number
  /** the one who usually bids most, with a high bid of theirs */
  top: { name: string; typical: number; high: number }
  lines: string[]
}

/**
 * What it takes to outbid this league's managers on a player at `pos`, from how each bids in
 * every league they play in, scaled to this league's budget. Their habit, not their balance: what
 * each has left to spend isn't known here.
 */
export function bidGuide(rivals: Array<{ name: string; faab: FaabRead | null | undefined }>, pos: string, budget: number): BidGuide | null {
  const rows = rivals
    .flatMap(r => {
      const f = r.faab
      if (!f || f.sample.level === 0) return []
      const at = f.byPos[pos] ?? { median: f.medianPct, high: f.highPct }
      return [{ name: r.name, typical: Math.max(0, Math.round(at.median * budget)), high: Math.max(0, Math.round(at.high * budget)) }]
    })
    .sort((a, b) => b.typical - a.typical || b.high - a.high)
  if (!rows.length) return null
  const top = rows[0]
  const low = rows[rows.length - 1].typical
  const what = POS.includes(pos) ? `a ${pos}` : 'a pickup'
  return {
    n: rows.length,
    low,
    high: top.typical,
    top,
    lines: [
      rows.length === 1 ? `${top.name} typically bids $${top.typical} on ${what}.` : `${rows.length} league-mates typically bid $${low}–$${top.typical} on ${what}.`,
      `${top.name} bids most: usually $${top.typical}, and $${top.high} or more one time in five. $${top.high + 1} beats their usual high.`,
    ],
  }
}
