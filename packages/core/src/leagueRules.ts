// A league's settings as Sleeper holds them, put into words: format, roster, scoring, waivers,
// trades, playoffs. Read-only, from the public league object. Only what Monte can name with
// confidence is shown: a setting whose values aren't understood is left out, not guessed at.

export type RuleRow = { label: string; value: string }
export type RuleSection = { title: string; rows: RuleRow[] }
export type LeagueRules = {
  /** the league in a line: "10-team · Dynasty · Superflex · PPR · 0.5 TE premium" */
  summary: string[]
  /** format, roster, waivers, trades, playoffs */
  sections: RuleSection[]
  /** every stat that scores, by group */
  scoring: RuleSection[]
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
/** 0.5, 6, 0.04: no trailing zeros, at most three places */
const plain = (v: number) => String(Math.round(v * 1000) / 1000)
const signed = (v: number) => `${v < 0 ? '−' : '+'}${plain(Math.abs(v))}`
const plural = (v: number, one: string, many = `${one}s`) => `${v} ${v === 1 ? one : many}`
const yes = (v: unknown) => (n(v) ? 'Yes' : 'No')

const SLOT: Record<string, string> = {
  SUPER_FLEX: 'Superflex',
  FLEX: 'Flex',
  REC_FLEX: 'WR/TE flex',
  WRRB_FLEX: 'RB/WR flex',
  IDP_FLEX: 'IDP flex',
  DEF: 'D/ST',
}
const OFF_FIELD = new Set(['BN', 'IR', 'TAXI'])

/** "1 QB · 2 RB · 3 WR · 1 TE · 1 Flex · 1 Superflex", in the league's own order */
export function startersLine(positions: string[]): string {
  const count = new Map<string, number>()
  for (const p of positions) if (!OFF_FIELD.has(p)) count.set(p, (count.get(p) ?? 0) + 1)
  return [...count].map(([p, c]) => `${c} ${SLOT[p] ?? p}`).join(' · ')
}

/** What a catch is worth, as the format's usual name. */
export function receptionName(rec: number): string {
  return rec === 1 ? 'PPR' : rec === 0.5 ? 'Half PPR' : rec === 0 ? 'Standard (no points per catch)' : `${plain(rec)} per catch`
}

const TYPE = ['Redraft', 'Keeper', 'Dynasty']
const WAIVERS = ['Rolling priority', 'Reverse standings', 'FAAB bidding']
const PLAYOFF_ROUNDS = ['One week per round', 'One week per round, two-week final', 'Two weeks per round']
const IR_TAGS: Array<[string, string]> = [
  ['reserve_allow_out', 'Out'],
  ['reserve_allow_doubtful', 'Doubtful'],
  ['reserve_allow_sus', 'Suspended'],
  ['reserve_allow_na', 'NA'],
  ['reserve_allow_dnr', 'DNR'],
  ['reserve_allow_cov', 'COVID'],
]

// ---- scoring --------------------------------------------------------------------------------

const GROUPS = ['Passing', 'Rushing', 'Receiving', 'Kicking', 'Team defense', 'Special teams', 'IDP', 'Other'] as const
type Group = (typeof GROUPS)[number]

/** Sleeper's stat keys in words. A key not listed still shows, under its own name tidied up. */
const STAT: Record<string, [Group, string]> = {
  pass_yd: ['Passing', 'Passing yards'],
  pass_td: ['Passing', 'Passing TD'],
  pass_int: ['Passing', 'Interception thrown'],
  pass_2pt: ['Passing', '2-pt conversion'],
  pass_att: ['Passing', 'Pass attempt'],
  pass_cmp: ['Passing', 'Completion'],
  pass_inc: ['Passing', 'Incompletion'],
  pass_sack: ['Passing', 'Sack taken'],
  pass_fd: ['Passing', 'Passing first down'],
  pass_cmp_40p: ['Passing', 'Completion of 40+ yards'],
  pass_td_40p: ['Passing', 'Passing TD of 40+ yards'],
  pass_td_50p: ['Passing', 'Passing TD of 50+ yards'],
  pass_int_td: ['Passing', 'Pick-six thrown'],
  bonus_pass_yd_300: ['Passing', '300+ passing yards'],
  bonus_pass_yd_400: ['Passing', '400+ passing yards'],
  bonus_pass_cmp_25: ['Passing', '25+ completions'],
  rush_yd: ['Rushing', 'Rushing yards'],
  rush_td: ['Rushing', 'Rushing TD'],
  rush_2pt: ['Rushing', '2-pt conversion'],
  rush_att: ['Rushing', 'Carry'],
  rush_fd: ['Rushing', 'Rushing first down'],
  rush_40p: ['Rushing', 'Run of 40+ yards'],
  rush_td_40p: ['Rushing', 'Rushing TD of 40+ yards'],
  rush_td_50p: ['Rushing', 'Rushing TD of 50+ yards'],
  bonus_rush_yd_100: ['Rushing', '100+ rushing yards'],
  bonus_rush_yd_200: ['Rushing', '200+ rushing yards'],
  bonus_rush_att_20: ['Rushing', '20+ carries'],
  bonus_rush_rec_yd_100: ['Rushing', '100+ rushing and receiving yards'],
  bonus_rush_rec_yd_200: ['Rushing', '200+ rushing and receiving yards'],
  rec: ['Receiving', 'Reception'],
  bonus_rec_te: ['Receiving', 'Reception by a TE, extra'],
  bonus_rec_rb: ['Receiving', 'Reception by an RB, extra'],
  bonus_rec_wr: ['Receiving', 'Reception by a WR, extra'],
  rec_yd: ['Receiving', 'Receiving yards'],
  rec_td: ['Receiving', 'Receiving TD'],
  rec_2pt: ['Receiving', '2-pt conversion'],
  rec_fd: ['Receiving', 'Receiving first down'],
  bonus_fd_qb: ['Receiving', 'First down by a QB, extra'],
  bonus_fd_rb: ['Receiving', 'First down by an RB, extra'],
  bonus_fd_wr: ['Receiving', 'First down by a WR, extra'],
  bonus_fd_te: ['Receiving', 'First down by a TE, extra'],
  rec_0_4: ['Receiving', 'Catch of 0-4 yards'],
  rec_5_9: ['Receiving', 'Catch of 5-9 yards'],
  rec_10_19: ['Receiving', 'Catch of 10-19 yards'],
  rec_20_29: ['Receiving', 'Catch of 20-29 yards'],
  rec_30_39: ['Receiving', 'Catch of 30-39 yards'],
  rec_40p: ['Receiving', 'Catch of 40+ yards'],
  rec_td_40p: ['Receiving', 'Receiving TD of 40+ yards'],
  rec_td_50p: ['Receiving', 'Receiving TD of 50+ yards'],
  bonus_rec_yd_100: ['Receiving', '100+ receiving yards'],
  bonus_rec_yd_200: ['Receiving', '200+ receiving yards'],
  fgm: ['Kicking', 'Field goal made'],
  fgm_0_19: ['Kicking', 'FG made, 0-19 yards'],
  fgm_20_29: ['Kicking', 'FG made, 20-29 yards'],
  fgm_30_39: ['Kicking', 'FG made, 30-39 yards'],
  fgm_40_49: ['Kicking', 'FG made, 40-49 yards'],
  fgm_50p: ['Kicking', 'FG made, 50+ yards'],
  fgm_50_59: ['Kicking', 'FG made, 50-59 yards'],
  fgm_60p: ['Kicking', 'FG made, 60+ yards'],
  fgm_yds: ['Kicking', 'FG yards'],
  fgmiss: ['Kicking', 'FG missed'],
  fgmiss_0_19: ['Kicking', 'FG missed, 0-19 yards'],
  fgmiss_20_29: ['Kicking', 'FG missed, 20-29 yards'],
  fgmiss_30_39: ['Kicking', 'FG missed, 30-39 yards'],
  fgmiss_40_49: ['Kicking', 'FG missed, 40-49 yards'],
  fgmiss_50p: ['Kicking', 'FG missed, 50+ yards'],
  xpm: ['Kicking', 'Extra point made'],
  xpmiss: ['Kicking', 'Extra point missed'],
  sack: ['Team defense', 'Sack'],
  int: ['Team defense', 'Interception'],
  fum_rec: ['Team defense', 'Fumble recovered'],
  ff: ['Team defense', 'Forced fumble'],
  def_td: ['Team defense', 'Defensive TD'],
  safe: ['Team defense', 'Safety'],
  blk_kick: ['Team defense', 'Blocked kick'],
  def_2pt: ['Team defense', '2-pt return'],
  def_4_and_stop: ['Team defense', 'Fourth-down stop'],
  def_3_and_out: ['Team defense', 'Three and out'],
  pts_allow_0: ['Team defense', '0 points allowed'],
  pts_allow_1_6: ['Team defense', '1-6 points allowed'],
  pts_allow_7_13: ['Team defense', '7-13 points allowed'],
  pts_allow_14_20: ['Team defense', '14-20 points allowed'],
  pts_allow_21_27: ['Team defense', '21-27 points allowed'],
  pts_allow_28_34: ['Team defense', '28-34 points allowed'],
  pts_allow_35p: ['Team defense', '35+ points allowed'],
  pts_allow: ['Team defense', 'Point allowed'],
  yds_allow: ['Team defense', 'Yard allowed'],
  st_td: ['Special teams', 'Return TD (player)'],
  st_ff: ['Special teams', 'Forced fumble (player)'],
  st_fum_rec: ['Special teams', 'Fumble recovered (player)'],
  def_st_td: ['Special teams', 'Return TD (D/ST)'],
  def_st_ff: ['Special teams', 'Forced fumble (D/ST)'],
  def_st_fum_rec: ['Special teams', 'Fumble recovered (D/ST)'],
  kr_yd: ['Special teams', 'Kick return yards'],
  pr_yd: ['Special teams', 'Punt return yards'],
  fum: ['Other', 'Fumble'],
  fum_lost: ['Other', 'Fumble lost'],
  fum_rec_td: ['Other', 'Fumble recovered for a TD'],
}

const PREFIX: Array<[string, Group]> = [
  ['idp_', 'IDP'],
  ['bonus_pass', 'Passing'],
  ['bonus_rush', 'Rushing'],
  ['bonus_rec', 'Receiving'],
  ['pass_', 'Passing'],
  ['rush_', 'Rushing'],
  ['rec_', 'Receiving'],
  ['fg', 'Kicking'],
  ['xp', 'Kicking'],
  ['yds_allow', 'Team defense'],
  ['pts_allow', 'Team defense'],
  ['def_st_', 'Special teams'],
  ['st_', 'Special teams'],
  ['def_', 'Team defense'],
]

/** A key Monte has no words for: "idp_tkl_solo" -> "Tkl solo". */
function tidy(key: string): string {
  const words = key.replace(/^idp_/, '').replace(/_/g, ' ').replace(/(\d+)p\b/, '$1+').replace(/(\d+) (\d+)/, '$1-$2')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Yardage scores by the yard, which reads better as yards per point: 0.04 -> "1 per 25 yards". */
function worth(key: string, v: number): string {
  if (/_yd$|_yds$|^yds_allow$/.test(key) && v !== 0 && Math.abs(v) < 1) {
    const per = 1 / Math.abs(v)
    if (Math.abs(per - Math.round(per)) < 1e-6) return `${v < 0 ? '−1' : '1'} per ${Math.round(per)} yards`
  }
  return signed(v)
}

const IDP_SLOTS = new Set(['DL', 'LB', 'DB', 'DE', 'DT', 'CB', 'S', 'IDP_FLEX'])

/**
 * Every stat that scores anything, grouped, in the order the table above lists them. Sleeper keeps
 * default kicker, team-defense and IDP scoring on leagues that roster none, so with `positions`
 * those groups show only when the league has the slot.
 */
export function scoringSections(scoring: Record<string, unknown>, positions?: string[]): RuleSection[] {
  const has = (test: (p: string) => boolean) => !positions || positions.some(test)
  const kickers = has(p => p === 'K')
  const defenses = has(p => p === 'DEF')
  const idp = has(p => IDP_SLOTS.has(p))
  const order = new Map(Object.keys(STAT).map((k, i) => [k, i]))
  const by = new Map<Group, Array<{ key: string; row: RuleRow }>>()
  for (const [key, raw] of Object.entries(scoring ?? {})) {
    const v = n(raw)
    if (!v) continue
    const known = STAT[key]
    const group = known?.[0] ?? PREFIX.find(([p]) => key.startsWith(p))?.[1] ?? 'Other'
    if ((group === 'Kicking' && !kickers) || (group === 'IDP' && !idp) || ((group === 'Team defense' || key.startsWith('def_st_')) && !defenses)) continue
    const list = by.get(group) ?? []
    list.push({ key, row: { label: known?.[1] ?? tidy(key), value: worth(key, v) } })
    by.set(group, list)
  }
  const rank = (k: string) => order.get(k) ?? 1e6
  return GROUPS.flatMap(g => {
    const list = by.get(g)
    if (!list) return []
    return [{ title: g, rows: list.sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key)).map(x => x.row) }]
  })
}

// ---- the league -----------------------------------------------------------------------------

export function buildLeagueRules(league: any): LeagueRules {
  const s = league?.settings ?? {}
  const scoring: Record<string, unknown> = league?.scoring_settings ?? {}
  const positions: string[] = league?.roster_positions ?? []
  const teams = n(league?.total_rosters) || n(s.num_teams)
  const type = TYPE[n(s.type)] ?? null
  const superflex = positions.includes('SUPER_FLEX') || positions.filter(p => p === 'QB').length > 1
  const rec = n(scoring.rec)
  const tep = n(scoring.bonus_rec_te)
  const bench = positions.filter(p => p === 'BN').length
  const starters = positions.filter(p => !OFF_FIELD.has(p)).length
  const row = (label: string, value: string | null | false | undefined): RuleRow[] => (value ? [{ label, value }] : [])

  const league_: RuleSection = {
    title: 'League',
    rows: [
      ...row('Teams', teams ? String(teams) : null),
      ...row('Format', type),
      ...row('Quarterbacks', superflex ? 'Superflex' : '1QB'),
      ...row('Receptions', receptionName(rec)),
      ...row('TE premium', tep ? `${signed(tep)} per TE catch (${plain(rec + tep)} in all)` : 'None'),
      ...row('Passing TD', scoring.pass_td != null ? `${plain(n(scoring.pass_td))} points` : null),
      ...row('Best ball', n(s.best_ball) ? 'Yes: the best lineup is set for you' : null),
      ...row('League median', n(s.league_average_match) ? 'Yes: a second game each week against the median score' : null),
      ...row('Keepers', n(s.type) === 1 && n(s.max_keepers) ? `Up to ${n(s.max_keepers)}` : null),
      ...row(n(s.type) === 2 ? 'Rookie draft' : 'Draft', n(s.draft_rounds) ? plural(n(s.draft_rounds), 'round') : null),
      ...row('Season', league?.season ? String(league.season) : null),
    ],
  }

  const irSlots = n(s.reserve_slots)
  const irTags = IR_TAGS.filter(([k]) => n(s[k])).map(([, tag]) => tag)
  const taxi = n(s.taxi_slots)
  const roster: RuleSection = {
    title: 'Roster',
    rows: [
      ...row('Starters', startersLine(positions)),
      ...row('Roster size', `${starters + bench} (${starters} starting, ${bench} on the bench)`),
      ...row('IR', irSlots ? plural(irSlots, 'slot') : 'None'),
      ...row('IR also takes', irSlots ? (irTags.length ? irTags.join(', ') : 'Only players tagged IR') : null),
      ...row('Taxi squad', taxi ? plural(taxi, 'slot') : 'None'),
      ...row('Taxi eligibility', taxi && n(s.taxi_years) ? `A player's first ${plural(n(s.taxi_years), 'season')}` : null),
      ...row('Veterans on taxi', taxi ? yes(s.taxi_allow_vets) : null),
    ],
  }

  const wType = n(s.waiver_type)
  const waivers: RuleSection = {
    title: 'Waivers',
    rows: [
      ...row('Type', WAIVERS[wType] ?? null),
      ...row('Budget', wType === 2 ? `$${n(s.waiver_budget)} a season` : null),
      ...row('Minimum bid', wType === 2 ? `$${n(s.waiver_bid_min)}` : null),
      ...row('Runs', n(s.daily_waivers) ? 'Every day' : 'Once a week'),
      ...row('After a drop', s.waiver_clear_days != null ? (n(s.waiver_clear_days) ? `On waivers for ${plural(n(s.waiver_clear_days), 'day')}` : 'A free agent at once') : null),
      ...row('Adds', n(s.disable_adds) ? 'Turned off' : null),
    ],
  }

  const deadline = n(s.trade_deadline)
  const review = n(s.trade_review_days)
  const trades: RuleSection = {
    title: 'Trades',
    rows: [
      ...row('Trading', n(s.disable_trades) ? 'Turned off' : null),
      ...row('Deadline', deadline > 0 && deadline < 99 ? `After week ${deadline}` : 'None'),
      ...row('Review', review ? plural(review, 'day') : 'None: trades go through at once'),
      ...row('Votes to veto', review && n(s.veto_votes_needed) ? String(n(s.veto_votes_needed)) : null),
      ...row('Draft picks', s.pick_trading != null ? (n(s.pick_trading) ? 'Can be traded' : "Can't be traded") : null),
    ],
  }

  const playoffTeams = n(s.playoff_teams)
  const playoffs: RuleSection = {
    title: 'Playoffs',
    rows: [
      ...row('Teams', playoffTeams ? `${playoffTeams}${teams ? ` of ${teams}` : ''}` : null),
      ...row('Start', n(s.playoff_week_start) ? `Week ${n(s.playoff_week_start)}` : null),
      ...row('Rounds', s.playoff_round_type != null ? PLAYOFF_ROUNDS[n(s.playoff_round_type)] ?? null : null),
      ...row('Re-seeding', s.playoff_seed_type != null ? yes(s.playoff_seed_type) : null),
    ],
  }

  return {
    summary: [teams ? `${teams}-team` : '', type ?? '', superflex ? 'Superflex' : '1QB', rec === 1 ? 'PPR' : rec === 0.5 ? 'Half PPR' : rec === 0 ? 'Standard' : `${plain(rec)} PPR`, tep ? `${plain(tep)} TE premium` : ''].filter(Boolean),
    sections: [league_, roster, waivers, trades, playoffs].filter(x => x.rows.length),
    scoring: scoringSections(scoring, positions),
  }
}
