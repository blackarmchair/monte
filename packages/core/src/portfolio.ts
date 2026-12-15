// Your portfolio: every player you hold across your leagues, and in how many of them. The point is
// exposure: a player picked up as a throw-in in league after league adds up to a big bet nobody
// decided to make. Skill positions only; kickers and defences aren't a position anyone is "heavy" in.
export type Spot = 'starter' | 'bench' | 'taxi' | 'ir'

export type PortfolioLeague = {
  leagueId: string
  name: string
  dynasty: boolean
  superflex: boolean
  teams: number
  /** your roster there */
  players: Array<{ id: string; spot: Spot }>
}

export type PortfolioPlayer = {
  id: string
  name: string
  pos: string
  team: string
  age: number | null
  /** his place on your sheet's overall board; null when he isn't on it or there's no sheet */
  rank: number | null
  /** the market's value (FantasyCalc, superflex); null when it has no row or couldn't be read */
  market: number | null
}

export type Portfolio = {
  leagues: PortfolioLeague[]
  players: Record<string, PortfolioPlayer>
  /** leagues that couldn't be read, and so aren't counted */
  failed: number
  asOf: string
}

export const PORTFOLIO_POS = ['QB', 'RB', 'WR', 'TE'] as const
const SKILL = new Set<string>(PORTFOLIO_POS)

/** Where each player on a raw Sleeper roster sits. */
export function rosterSpots(roster: any): Array<{ id: string; spot: Spot }> {
  const ids = (xs: unknown) => new Set(((xs as unknown[] | null | undefined) ?? []).map(String).filter(id => id && id !== '0'))
  const taxi = ids(roster?.taxi)
  const ir = ids(roster?.reserve)
  const starters = ids(roster?.starters)
  return [...ids(roster?.players)].map(id => ({ id, spot: taxi.has(id) ? 'taxi' : ir.has(id) ? 'ir' : starters.has(id) ? 'starter' : 'bench' }))
}

export type PortfolioRow = PortfolioPlayer & {
  /** leagues you hold him in */
  held: number
  /** leagues counted */
  of: number
  /** held / of */
  share: number
  where: Array<{ leagueId: string; spot: Spot }>
}

export type PortfolioView = {
  /** leagues counted */
  of: number
  /** most-held first; ties go to the market's value, then your sheet */
  rows: PortfolioRow[]
  /** roster spots by position, as a count and a share of all of them */
  byPos: Array<{ pos: string; shares: number; pct: number }>
  /** every roster spot counted */
  shares: number
}

/** Held in at least three leagues and at least half of them: a bet big enough to have been a decision. */
export const isHeavy = (r: Pick<PortfolioRow, 'held' | 'share'>) => r.held >= 3 && r.share >= 0.5

export const hasRedraft = (p: Portfolio) => p.leagues.some(l => !l.dynasty) && p.leagues.some(l => l.dynasty)

export function portfolioView(p: Portfolio, opts: { dynastyOnly?: boolean; pos?: string } = {}): PortfolioView {
  const leagues = p.leagues.filter(l => !opts.dynastyOnly || l.dynasty)
  const of = leagues.length
  const where = new Map<string, PortfolioRow['where']>()
  for (const l of leagues)
    for (const x of l.players) {
      if (!SKILL.has(p.players[x.id]?.pos ?? '')) continue
      where.set(x.id, [...(where.get(x.id) ?? []), { leagueId: l.leagueId, spot: x.spot }])
    }
  const all: PortfolioRow[] = [...where].map(([id, w]) => ({ ...p.players[id], held: w.length, of, share: of ? w.length / of : 0, where: w }))
  const shares = all.reduce((n, r) => n + r.held, 0)
  const byPos = PORTFOLIO_POS.map(pos => {
    const n = all.filter(r => r.pos === pos).reduce((s, r) => s + r.held, 0)
    return { pos, shares: n, pct: shares ? n / shares : 0 }
  })
  const rows = all
    .filter(r => !opts.pos || r.pos === opts.pos)
    .sort((a, b) => b.held - a.held || (b.market ?? 0) - (a.market ?? 0) || (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.name.localeCompare(b.name))
  return { of, rows, byPos, shares }
}

/** "5 of 9 leagues · 56%" */
export const shareLine = (r: Pick<PortfolioRow, 'held' | 'of' | 'share'>) => `${r.held} of ${r.of} league${r.of === 1 ? '' : 's'} · ${Math.round(r.share * 100)}%`

const SPOT_WORD: Record<Spot, string> = { starter: 'starting', bench: 'bench', taxi: 'taxi', ir: 'IR' }
export const spotWord = (s: Spot) => SPOT_WORD[s]
