// Starter quality: how good a team's lineup is at full strength, as points a week. It answers "how
// good is this team with everyone healthy and playing to form", so nothing about this week goes in:
// no byes, no injury tags, no matchups, and the lineup is the best one the roster allows, not the
// one that happens to be set.
//
// Each player counts for what he scores a game when he plays: this season's points per game played,
// steadied by last season's so three good weeks don't outrank a proven year. A player hurt all year
// counts at last season's rate; one with no NFL history is steadied by what a typical rostered
// player at his position scores. Before the season there is only last season to go on.

/** The figure in a sentence, for the screens that show it. */
export const STARTERS_NOTE =
  'Starters is each team’s best lineup at full strength, in points a week: everyone healthy and scoring what he usually does, whatever this week’s byes, injuries and set lineup say. A player counts for his points per game played this season, steadied by last season’s.'

/** How many games of the prior a player's own games are weighed against. */
export const PRIOR_GAMES = 4
/** Last season only says much about him if he played at least this much of it. */
export const MIN_PRIOR_GAMES = 4
/** A rostered player needs this many games to count toward his position's typical score. */
const MIN_BASELINE_GAMES = 4

export type Played = { points: number; games: number }

/**
 * Points a game he is expected to score when healthy, or null when nothing is known about him.
 * `baseline`: what a typical rostered player at his position scores a game, used when he has no
 * last season to lean on.
 */
export function expectedPPG(now: Played | null, last: Played | null, baseline: number | null): number | null {
  const prior = last && last.games >= MIN_PRIOR_GAMES ? last.points / last.games : baseline
  if (!now || now.games <= 0) return prior
  if (prior == null) return now.points / now.games
  return (now.points + PRIOR_GAMES * prior) / (now.games + PRIOR_GAMES)
}

/** The middle points-per-game among players with enough games, per position: the typical rostered player. */
export function positionBaselines(players: Array<{ pos: string; played: Played | null }>): Record<string, number> {
  const by: Record<string, number[]> = {}
  for (const p of players) if (p.played && p.played.games >= MIN_BASELINE_GAMES) (by[p.pos] ??= []).push(p.played.points / p.played.games)
  const out: Record<string, number> = {}
  for (const [pos, xs] of Object.entries(by)) {
    xs.sort((a, b) => a - b)
    out[pos] = xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2
  }
  return out
}

// Sleeper's flex slots and who fits them. Dedicated slots are filled first, then the flexes from
// the narrowest to the widest, so a player who fits only one place isn't spent on a wider one.
const FLEX: Record<string, string[]> = { WRRB_FLEX: ['RB', 'WR'], REC_FLEX: ['WR', 'TE'], FLEX: ['RB', 'WR', 'TE'], SUPER_FLEX: ['QB', 'RB', 'WR', 'TE'] }
const FILL_ORDER = ['WRRB_FLEX', 'REC_FLEX', 'FLEX', 'SUPER_FLEX']
const SKILL = new Set(['QB', 'RB', 'WR', 'TE'])

/**
 * The best lineup these players can fill, by expected points: its total and who is in it. Slots
 * that aren't QB / RB / WR / TE or a flex of them (K, DEF, IDP) are left out for every team alike.
 */
export function bestLineup(players: Array<{ id: string; pos: string; exp: number | null | undefined }>, slots: string[]): { total: number; ids: string[] } {
  const pool = players.filter(p => p.exp != null && SKILL.has(p.pos)).sort((a, b) => b.exp! - a.exp!)
  const used = new Set<string>()
  let total = 0
  const take = (fits: (pos: string) => boolean) => {
    const p = pool.find(x => !used.has(x.id) && fits(x.pos))
    if (!p) return
    used.add(p.id)
    total += p.exp!
  }
  for (const s of slots) if (SKILL.has(s)) take(pos => pos === s)
  for (const flex of FILL_ORDER) for (const s of slots) if (s === flex) take(pos => FLEX[flex].includes(pos))
  return { total, ids: [...used] }
}
