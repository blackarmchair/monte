// What one manager did, as plain events: each completed trade from their side of the table, each
// roster move, and what they hold now. Every scouting signal is a pure function of these.
import type { LeagueBlob, SlimLeague } from './crawl'

/** Sleeper's player table, as much of it as scouting reads. */
export type ScoutMeta = Record<string, { full_name?: string; first_name?: string; last_name?: string; position?: string; team?: string | null; age?: number | null; birth_date?: string | null; years_exp?: number | null } | undefined>

export type ScoutAsset =
  | { kind: 'player'; id: string; name: string; pos: string; team: string; /** at the time of the trade */ age: number | null }
  | { kind: 'pick'; season: string; round: number; /** seasons ahead of the trade's own */ yearsOut: number }

export type LeagueRef = Pick<SlimLeague, 'id' | 'name' | 'season' | 'teams' | 'dynasty' | 'superflex' | 'tePremium'>

/** A waiver claim with a bid on it, won or lost. `pct` is the bid as a share of a team's FAAB for the season. */
export type ScoutClaim = { league: LeagueRef; at: number; id: string; bid: number; pct: number; won: boolean }
/** A rookie-draft pick of theirs. */
export type ScoutPick = { league: LeagueRef; season: string; no: number; round: number; id: string }

export type ScoutTrade = {
  id: string
  league: LeagueRef
  /** when it was accepted */
  at: number
  /** when this manager acted: sent it, if they proposed; accepted it, if they answered */
  actedAt: number
  /** did this manager send the offer; null when Sleeper doesn't say */
  proposed: boolean | null
  counter: boolean
  /** hours the offer sat before it was accepted */
  lagHours: number | null
  got: ScoutAsset[]
  gave: ScoutAsset[]
  /** the other managers in it (user ids) */
  partners: string[]
}

export type ScoutMove = { league: LeagueRef; at: number; kind: 'add' | 'drop'; id: string }

/** A team this manager runs this season, with the rest of its league for comparison. */
export type ScoutHold = { league: LeagueRef; players: string[]; others: string[][]; wins: number; losses: number; coOwned: boolean }

export type ScoutEvents = {
  trades: ScoutTrade[]
  moves: ScoutMove[]
  holds: ScoutHold[]
  leagueSeasons: number
  claims: ScoutClaim[]
  picks: ScoutPick[]
  /** every pick in the rookie drafts they took part in, by position: what the room took, to compare theirs with */
  draftBase: Record<string, number>
}

const SKILL = new Set(['QB', 'RB', 'WR', 'TE'])
const YEAR_MS = 365.25 * 24 * 3600 * 1000

export const playerName = (id: string, p: ScoutMeta[string]) => (p?.full_name ?? `${p?.first_name ?? ''} ${p?.last_name ?? ''}`.trim()) || id

/** His age on a given day, from his birth date; Sleeper's current age when that's missing. */
export function ageAt(p: ScoutMeta[string], at: number): number | null {
  const born = p?.birth_date ? Date.parse(p.birth_date) : NaN
  if (Number.isFinite(born)) return Math.round(((at - born) / YEAR_MS) * 10) / 10
  return p?.age ?? null
}

const ref = (l: SlimLeague): LeagueRef => ({ id: l.id, name: l.name, season: l.season, teams: l.teams, dynasty: l.dynasty, superflex: l.superflex, tePremium: l.tePremium })

export function buildEvents(userId: string, blobs: LeagueBlob[], meta: ScoutMeta, season: string): ScoutEvents {
  const trades: ScoutTrade[] = []
  const moves: ScoutMove[] = []
  const holds: ScoutHold[] = []
  const claims: ScoutClaim[] = []
  const picks: ScoutPick[] = []
  const draftBase: Record<string, number> = {}
  for (const b of blobs) {
    const me = b.rosters.find(r => r.owner === userId || r.co.includes(userId))
    if (!me) continue
    const league = ref(b.league)
    const ownerOf = new Map(b.rosters.map(r => [r.rid, r.owner]))
    if (b.league.season === season)
      holds.push({ league, players: me.players, others: b.rosters.filter(r => r.rid !== me.rid).map(r => r.players), wins: me.wins, losses: me.losses, coOwned: me.co.length > 0 })
    for (const d of b.drafts ?? []) {
      const mine = d.picks.filter(p => p.by === userId || (p.by != null && (p.by === me.owner || me.co.includes(p.by))))
      if (!mine.length) continue
      for (const p of mine) picks.push({ league, season: d.season, no: p.no, round: p.round, id: p.pid })
      for (const p of d.picks) {
        const pos = meta[p.pid]?.position
        if (pos && SKILL.has(pos)) draftBase[pos] = (draftBase[pos] ?? 0) + 1
      }
    }
    for (const t of b.tx) {
      // A bid says how they value a pickup whether or not it won.
      if (t.type === 'waiver' && t.bid != null && b.league.faab)
        for (const [id, rid] of Object.entries(t.adds)) if (rid === me.rid) claims.push({ league, at: t.updated || t.created, id, bid: t.bid, pct: t.bid / b.league.faab, won: t.status === 'complete' })
      if (t.status !== 'complete') continue
      const at = t.updated || t.created
      if (t.type !== 'trade') {
        for (const [id, rid] of Object.entries(t.adds)) if (rid === me.rid) moves.push({ league, at, kind: 'add', id })
        for (const [id, rid] of Object.entries(t.drops)) if (rid === me.rid) moves.push({ league, at, kind: 'drop', id })
        continue
      }
      if (!t.rosters.includes(me.rid)) continue
      const player = (id: string): ScoutAsset => {
        const p = meta[id]
        return { kind: 'player', id, name: playerName(id, p), pos: p?.position ?? '', team: p?.team ?? '', age: ageAt(p, at) }
      }
      const pick = (p: { season: string; round: number }): ScoutAsset => ({ kind: 'pick', season: p.season, round: p.round, yearsOut: Math.max(0, Number(p.season) - Number(b.league.season)) })
      const got = [...Object.entries(t.adds).filter(([, rid]) => rid === me.rid).map(([id]) => player(id)), ...t.picks.filter(p => p.to === me.rid).map(pick)]
      const gave = [...Object.entries(t.drops).filter(([, rid]) => rid === me.rid).map(([id]) => player(id)), ...t.picks.filter(p => p.from === me.rid).map(pick)]
      // A trade that moved only FAAB to or from them has nothing to read.
      if (!got.length && !gave.length) continue
      const proposed = t.creator ? t.creator === userId || me.co.includes(t.creator) || (me.owner != null && t.creator === me.owner) : null
      trades.push({
        id: t.id,
        league,
        at,
        actedAt: proposed && t.created ? t.created : at,
        proposed,
        counter: t.counter,
        lagHours: t.created && t.updated > t.created ? Math.round(((t.updated - t.created) / 3.6e6) * 10) / 10 : null,
        got,
        gave,
        partners: t.rosters.filter(r => r !== me.rid).map(r => ownerOf.get(r)).filter((u): u is string => !!u),
      })
    }
  }
  trades.sort((a, b) => b.at - a.at)
  moves.sort((a, b) => b.at - a.at)
  claims.sort((a, b) => b.at - a.at)
  return { trades, moves, holds, leagueSeasons: blobs.length, claims, picks, draftBase }
}

export const isSkill = (pos: string | undefined) => !!pos && SKILL.has(pos)
