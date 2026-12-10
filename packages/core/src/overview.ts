// League Overview data: every roster valued off the user's rankings workbook, plus pick
// ownership for the next three drafts and the best free agents. Ranks/tiers are derived in the
// renderer, where the pick-odds sim result is available to price picks and rate starters.
import { leagueScore } from './leagueWeek'
import { fileName } from './paths'
import type { Book } from './xlsx'
import { FUTURE_DISCOUNT, findBoard, matchBoard, posRanks, rookieCurve, UNRANKED, userAvatar, type Meta } from './values'
import type { OverviewData, OvPick, OvPlayer, OvSlot } from './types'
import { expectedPPG, positionBaselines, type Played } from './starterQuality'

const SKILL = new Set(['QB', 'RB', 'WR', 'TE'])
const OFF_LINEUP = new Set(['BN', 'IR', 'TAXI'])

export async function buildOverview(opts: {
  book: Book
  league: any
  rosters: any[]
  users: any[]
  traded: any[]
  meta: Meta
  /** NFL team -> week -> game status, and the current regular-season week, to flag byes; null when unknown */
  byes?: { week: number; games: Record<string, Record<number, string>> } | null
  /** this season's stats so far (in season only), for each player's points per game */
  stats?: Record<string, Record<string, number>>
  /** this season's stats whenever it has been played (playoffs and a finished season too), for starter quality; defaults to `stats` */
  formStats?: Record<string, Record<string, number>>
  /** last season's stats, to steady this season's rates and to stand in before any games are played */
  lastStats?: Record<string, Record<string, number>>
}): Promise<OverviewData> {
  const { league, rosters, users, traded, meta, byes, stats, lastStats } = opts
  const formStats = opts.formStats ?? stats
  const scoring: Record<string, number> = league.scoring_settings ?? {}
  const ppgOf = (id: string) => {
    const s = stats?.[id]
    return s && (s.gp ?? 0) > 0 ? leagueScore(s, scoring) / s.gp : null
  }
  // What each player scores a game when healthy, in this league's scoring (see starterQuality.ts).
  const playedIn = (src: Record<string, Record<string, number>> | undefined, id: string): Played | null => {
    const s = src?.[id]
    return s && (s.gp ?? 0) > 0 ? { points: leagueScore(s, scoring), games: s.gp } : null
  }
  const posOf = (id: string) => {
    const p = meta[id]
    return p ? (SKILL.has(p.position) ? p.position : (p.fantasy_positions ?? []).find((f: string) => SKILL.has(f))) : undefined
  }
  const haveScores = !!formStats || !!lastStats
  // The typical rostered player at each position: this season's once it is under way, else last season's.
  const everyone = rosters.flatMap(r => (r.players ?? []) as string[])
  const baselineFrom = (src: typeof formStats) => positionBaselines(everyone.flatMap(id => (posOf(id) ? [{ pos: posOf(id) as string, played: playedIn(src, id) }] : [])))
  const nowBase = baselineFrom(formStats)
  const baselines = Object.keys(nowBase).length ? nowBase : baselineFrom(lastStats)
  const expOf = (id: string, pos: string) => expectedPPG(playedIn(formStats, id), playedIn(lastStats, id), baselines[pos] ?? null)
  const onBye = (team: string | undefined) => !!byes && !!team && !!byes.games[team] && !byes.games[team][byes.week]
  const { wb, modifiedAt } = opts.book
  const board = findBoard(wb)

  const rostered = new Set<string>(rosters.flatMap(r => r.players ?? []))
  const { values, unmatched } = matchBoard(board, meta, rostered)
  const posRankAt = posRanks(board)

  const player = (id: string, r?: any): OvPlayer | null => {
    const p = meta[id]
    if (!p) return null
    const pos = SKILL.has(p.position) ? p.position : (p.fantasy_positions ?? []).find((f: string) => SKILL.has(f))
    if (!pos) return null
    const v = values.get(id)
    return {
      id,
      name: p.full_name ?? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim(),
      pos,
      team: p.team ?? 'FA',
      age: typeof p.age === 'number' ? p.age : null,
      rank: v?.rank ?? null,
      posRank: v?.rank != null ? posRankAt.get(v.rank) ?? null : null,
      // Whole numbers per player, as Dynasty Daddy stores them, so position totals match DD's.
      value: v ? Math.round(v.value) : UNRANKED,
      starter: !!r?.starters?.includes(id),
      taxi: !!r?.taxi?.includes(id),
      ir: !!r?.reserve?.includes(id),
      injury: p.injury_status ?? '',
      bye: onBye(p.team),
      ...(stats ? { ppg: ppgOf(id) } : {}),
      ...(haveScores ? { exp: expOf(id, pos) } : {}),
    }
  }

  // Sleeper's starters array runs in roster_positions order with BN / IR / TAXI left out, "0" for
  // an empty slot: the lineup exactly as its own team page draws it.
  const slots = ((league.roster_positions ?? []) as string[]).filter(p => !OFF_LINEUP.has(p))
  const lineup = (r: any): OvSlot[] =>
    slots.map((slot, i) => {
      const id = r.starters?.[i]
      if (!id || id === '0') return { slot, id: null }
      const p = meta[id]
      const pos = p?.position ?? ''
      if (SKILL.has(pos) || (p?.fantasy_positions ?? []).some((f: string) => SKILL.has(f))) return { slot, id }
      return { slot, id, name: p ? (pos === 'DEF' ? `${p.team ?? id} D/ST` : p.full_name ?? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()) : id, pos }
    })

  const userOf = new Map(users.map(u => [u.user_id, u]))
  const teams = rosters.map(r => {
    const u = userOf.get(r.owner_id)
    return {
      roster_id: r.roster_id,
      display_name: u?.display_name ?? `Roster ${r.roster_id}`,
      team_name: u?.metadata?.team_name || u?.display_name || `Roster ${r.roster_id}`,
      avatar: userAvatar(u),
      wins: Number(r.settings?.wins ?? 0),
      losses: Number(r.settings?.losses ?? 0),
      ties: Number(r.settings?.ties ?? 0),
      pf: Number(r.settings?.fpts ?? 0) + Number(r.settings?.fpts_decimal ?? 0) / 100,
      players: (r.players ?? [])
        .map((id: string) => player(id, r))
        .filter((p: OvPlayer | null): p is OvPlayer => !!p)
        .sort((a: OvPlayer, b: OvPlayer) => b.value - a.value),
      lineup: lineup(r),
    }
  })

  // Pick ownership for the next three drafts (Sleeper tracks traded picks that far out).
  const season = Number(league.season)
  const first = league.status === 'pre_draft' ? season : season + 1
  const rounds = Number(league.settings?.draft_rounds) || 3
  const owner = new Map<string, number>()
  for (let s = first; s < first + 3; s++)
    for (const r of rosters) for (let rd = 1; rd <= rounds; rd++) owner.set(`${s}:${rd}:${r.roster_id}`, r.roster_id)
  for (const t of traded) {
    const k = `${t.season}:${t.round}:${t.roster_id}`
    if (owner.has(k)) owner.set(k, t.owner_id)
  }
  const picks: OvPick[] = [...owner.entries()].map(([k, o]) => {
    const [s, rd, orig] = k.split(':')
    return { season: s, round: Number(rd), originalRosterId: Number(orig), ownerRosterId: o }
  })

  // Free agents: ranked players on no roster, best first.
  const freeAgents: OverviewData['freeAgents'] = { QB: [], RB: [], WR: [], TE: [] }
  for (const [id] of [...values.entries()].sort((a, b) => b[1].value - a[1].value)) {
    if (rostered.has(id) || !meta[id]?.active) continue
    const p = player(id)
    if (p && freeAgents[p.pos].length < 5) freeAgents[p.pos].push(p)
  }

  return {
    sheet: {
      name: fileName(opts.book.path),
      tab: board.tab,
      column: board.column,
      modifiedAt,
      ranked: values.size,
      unmatched,
    },
    season: String(first),
    teams,
    picks,
    freeAgents,
    pickCurve: rookieCurve(values, meta),
    // Index 0 is the NEXT draft, in season too, the same as the Trade screen's pick prices (see
    // trades.ts): a 2027 pick during the 2026 season is worth its class, not a year-out discount.
    discount: FUTURE_DISCOUNT.concat(Array(3).fill(FUTURE_DISCOUNT[FUTURE_DISCOUNT.length - 1])),
    builtAt: new Date().toISOString(),
  }
}
