// A league's playoffs as Sleeper has them: the bracket (who plays whom each round, who has a bye,
// who advanced), the placement games, and the consolation bracket under it. Sleeper serves both
// brackets all season, filled in from the standings as they are, so before the playoffs start this
// is the bracket "if the season ended today". Scores come from each round's weeks of matchups.
//
// Sleeper's rows: { r: round, m: game, t1, t2: roster ids (null until known), t1_from / t2_from:
// { w: game } or { l: game } (the winner or loser of an earlier game), w, l: roster ids once it is
// played, p: the place the game decides (1 = that bracket's final) }.

export type BracketSlot = {
  /** null until the game that feeds this slot is played */
  rosterId: number | null
  /** where the team comes from while it isn't known: the winner or the loser of an earlier game */
  from: { game: number; winner: boolean } | null
  /** points over the round's weeks; null before the round starts */
  points: number | null
}

export type BracketGame = {
  id: number
  round: number
  sides: [BracketSlot, BracketSlot]
  winner: number | null
  /** "Championship", "3rd place", "5th place"; null for a game on the way there */
  title: string | null
}

export type PlayoffRound = {
  round: number
  /** "Round 1", "Semifinals", "Championship": with byes the first round isn't a full quarterfinal, so it is numbered */
  title: string
  weeks: number[]
  games: BracketGame[]
}

export type Playoffs = {
  /** the first playoff week; 0 when the league has none */
  startWeek: number
  /** how many teams make it */
  teams: number
  /** 'ahead': not started, so the bracket is the standings as they are; 'on'; 'done' */
  state: 'ahead' | 'on' | 'done'
  /** roster id -> seed, for the teams in the playoffs */
  seeds: Record<number, number>
  /** teams that sit out the first round */
  byes: number[]
  rounds: PlayoffRound[]
  /** the bracket for teams that missed the playoffs; empty when the league has none */
  consolation: PlayoffRound[]
  champion: number | null
}

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th', '13th', '14th', '15th', '16th']
const place = (n: number) => `${ORDINAL[n] ?? `${n}th`} place`

/** The weeks each round is played over: one each, a two-week championship (1), or two weeks a round (2). */
export function roundWeeks(startWeek: number, roundType: number, round: number, rounds: number): number[] {
  if (roundType === 2) return [startWeek + 2 * (round - 1), startWeek + 2 * (round - 1) + 1]
  const first = startWeek + round - 1
  return roundType === 1 && round === rounds ? [first, first + 1] : [first]
}

/** Seeds as Sleeper ranks teams: by wins (a tie is half a win), then points for. */
export function playoffSeeds(rosters: any[], teams: number): Record<number, number> {
  const wins = (r: any) => Number(r.settings?.wins ?? 0) + Number(r.settings?.ties ?? 0) / 2
  const pf = (r: any) => Number(r.settings?.fpts ?? 0) + Number(r.settings?.fpts_decimal ?? 0) / 100
  const order = [...rosters].sort((a, b) => wins(b) - wins(a) || pf(b) - pf(a))
  return Object.fromEntries(order.slice(0, teams).map((r, i) => [r.roster_id, i + 1]))
}

function toRounds(rows: any[], o: { startWeek: number; roundType: number; week: number; points: Record<number, Record<number, number>>; placeOffset: number; main: boolean }): PlayoffRound[] {
  const count = Math.max(0, ...rows.map(r => Number(r.r) || 0))
  const out: PlayoffRound[] = []
  for (let round = 1; round <= count; round++) {
    const weeks = roundWeeks(o.startWeek, o.roundType, round, count)
    const started = o.week >= weeks[0]
    const score = (rid: number | null) => (rid == null || !started ? null : Math.round(weeks.reduce((s, w) => s + (o.points[w]?.[rid] ?? 0), 0) * 100) / 100)
    const slot = (rid: unknown, from: any): BracketSlot => {
      const id = rid == null ? null : Number(rid)
      return { rosterId: id, from: id == null && from ? (from.w != null ? { game: Number(from.w), winner: true } : from.l != null ? { game: Number(from.l), winner: false } : null) : null, points: score(id) }
    }
    const games = rows
      .filter(r => Number(r.r) === round)
      .sort((a, b) => Number(a.m) - Number(b.m))
      .map((r): BracketGame => ({
        id: Number(r.m),
        round,
        sides: [slot(r.t1, r.t1_from), slot(r.t2, r.t2_from)],
        winner: r.w == null ? null : Number(r.w),
        title: r.p == null ? null : o.main && Number(r.p) === 1 ? 'Championship' : place(Number(r.p) + o.placeOffset),
      }))
    const title = !o.main ? `Round ${round}` : round === count ? 'Championship' : round === count - 1 ? 'Semifinals' : `Round ${round}`
    out.push({ round, title, weeks, games })
  }
  return out
}

export function buildPlayoffs(o: {
  league: any
  rosters: any[]
  winners: any[]
  losers: any[]
  /** week -> roster id -> points, for the playoff weeks read so far */
  points: Record<number, Record<number, number>>
  /** the NFL week Sleeper is showing */
  week: number
}): Playoffs {
  const s = o.league?.settings ?? {}
  const startWeek = Number(s.playoff_week_start) || 0
  const teams = Number(s.playoff_teams) || 0
  const roundType = Number(s.playoff_round_type) || 0
  const winners = Array.isArray(o.winners) ? o.winners : []
  const losers = Array.isArray(o.losers) ? o.losers : []
  const common = { startWeek, roundType, week: o.week, points: o.points }
  const rounds = toRounds(winners, { ...common, placeOffset: 0, main: true })
  // The consolation bracket plays for the places under the playoff teams.
  const consolation = toRounds(losers, { ...common, placeOffset: teams, main: false })
  const seeds = playoffSeeds(o.rosters, teams)
  const first = new Set((rounds[0]?.games ?? []).flatMap(g => g.sides.map(x => x.rosterId)))
  const final = rounds.at(-1)?.games.find(g => g.title === 'Championship')
  const champion = final?.winner ?? null
  const over = o.league?.status === 'complete' || champion != null
  return {
    startWeek,
    teams,
    state: !startWeek || !rounds.length || o.week < startWeek ? (over ? 'done' : 'ahead') : over ? 'done' : 'on',
    seeds,
    byes: Object.keys(seeds).map(Number).filter(rid => !first.has(rid)).sort((a, b) => seeds[a] - seeds[b]),
    rounds,
    consolation,
    champion,
  }
}

/** Where one team stands, in a sentence for the top of the screen. */
export function playoffLine(p: Playoffs, rid: number | null, name: (rid: number) => string): string {
  if (!p.startWeek || !p.rounds.length) return 'This league has no playoffs set up.'
  if (p.state === 'done') return p.champion != null ? (p.champion === rid ? 'You won the championship.' : `${name(p.champion)} won the championship.`) : 'The playoffs are over.'
  const seed = rid == null ? undefined : p.seeds[rid]
  const games = p.rounds.flatMap(r => r.games.map(g => ({ g, r })))
  // His game still to be decided, earliest round first.
  const next = rid == null ? undefined : games.find(({ g }) => g.winner == null && g.sides.some(x => x.rosterId === rid))
  const versus = (g: BracketGame) => {
    const other = g.sides.find(x => x.rosterId !== rid)
    return other?.rosterId != null ? name(other.rosterId) : other?.from ? `the ${other.from.winner ? 'winner' : 'loser'} of game ${other.from.game}` : 'a team still to be decided'
  }
  if (p.state === 'ahead') {
    const lead = `Playoffs start week ${p.startWeek}, and the top ${p.teams} make them.`
    if (rid == null) return lead
    if (seed == null) return `${lead} As it stands you miss out.`
    if (p.byes.includes(rid)) return `${lead} As it stands you’re the #${seed} seed, with a first-round bye.`
    return `${lead} As it stands you’re the #${seed} seed${next ? ` and open against ${versus(next.g)}` : ''}.`
  }
  if (rid == null || seed == null) return rid == null ? 'The playoffs are on.' : 'The playoffs are on without you this year.'
  if (!next) return 'You’re out of the title race.'
  const what = next.g.title ?? next.r.title
  return next.g.title && next.g.title !== 'Championship' ? `You play ${versus(next.g)} for ${next.g.title.replace(' place', '')}.` : `You play ${versus(next.g)} in the ${what === 'Championship' ? 'championship' : what.toLowerCase()}.`
}
