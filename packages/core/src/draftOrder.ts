// How a league orders its next draft. Sleeper has no setting for it, so it is kept per league in
// Monte's settings and handed to the pick-odds engine: the two groups (teams that miss the
// playoffs, then playoff teams) are each ordered by their own rule. The default is what Monte
// always did: lowest max points for first in both groups.
import type { DraftOrderRule, Settings } from './types'

export const DEFAULT_DRAFT_ORDER: DraftOrderRule = { nonPlayoff: 'maxpf', playoff: 'maxpf', sameRound: 'maxpf' }

/** The league's rule: what was saved for it, filled out with the defaults. */
export function draftOrderFor(settings: Pick<Settings, 'draftOrder'> | null | undefined, leagueId: string | null | undefined): DraftOrderRule {
  return { ...DEFAULT_DRAFT_ORDER, ...(leagueId ? settings?.draftOrder?.[leagueId] : undefined) }
}

/** Same order? `sameRound` only counts when playoff teams pick in order of elimination. */
export function sameDraftOrder(a: Partial<DraftOrderRule> | undefined, b: Partial<DraftOrderRule> | undefined): boolean {
  const x = { ...DEFAULT_DRAFT_ORDER, ...a }
  const y = { ...DEFAULT_DRAFT_ORDER, ...b }
  return x.nonPlayoff === y.nonPlayoff && x.playoff === y.playoff && (x.playoff !== 'bracket' || x.sameRound === y.sameRound)
}

/** A short, file-safe tag for cache keys: equal for rules that give the same order. */
export function draftOrderKey(rule: Partial<DraftOrderRule> | undefined): string {
  const r = { ...DEFAULT_DRAFT_ORDER, ...rule }
  return `${r.nonPlayoff}-${r.playoff}${r.playoff === 'bracket' ? `-${r.sameRound}` : ''}`
}

/** The choices, in the order the options popup lists them. */
export const NON_PLAYOFF_OPTIONS: Array<{ value: DraftOrderRule['nonPlayoff']; label: string; hint: string }> = [
  { value: 'maxpf', label: 'Max points for', hint: 'The lowest max points for picks first.' },
  { value: 'record', label: 'Record', hint: 'The worst record picks first; points for breaks ties.' },
]
export const PLAYOFF_OPTIONS: Array<{ value: DraftOrderRule['playoff']; label: string; hint: string }> = [
  { value: 'bracket', label: 'Elimination', hint: 'The first team out picks first and the champion picks last. Monte plays the bracket out in every sim.' },
  { value: 'maxpf', label: 'Max points for', hint: 'The lowest max points for picks first, whatever happens in the playoffs.' },
  { value: 'record', label: 'Record', hint: 'The lowest seed picks first, whatever happens in the playoffs.' },
]
export const SAME_ROUND_OPTIONS: Array<{ value: DraftOrderRule['sameRound']; label: string; hint: string }> = [
  { value: 'maxpf', label: 'Max points for', hint: 'Of the teams out in a round, the lowest max points for picks first.' },
  { value: 'seed', label: 'Seed', hint: 'Of the teams out in a round, the lowest seed picks first.' },
  { value: 'games', label: 'Placement games', hint: 'They play on for 3rd, 5th and so on, as Sleeper schedules it; the loser picks first.' },
]

const GROUP: Record<DraftOrderRule['nonPlayoff'] | DraftOrderRule['playoff'], string> = {
  maxpf: 'by reverse max points for',
  record: 'by reverse record',
  bracket: 'in order of elimination',
}
const TIE: Record<DraftOrderRule['sameRound'], string> = {
  maxpf: 'teams out in the same round by reverse max points for',
  seed: 'teams out in the same round by reverse seed',
  games: 'teams out in the same round by their placement game',
}

/** One sentence for under the projected order, e.g. "Draft order: non-playoff teams by reverse max points for, then playoff teams in order of elimination (…)." */
export function describeDraftOrder(rule: Partial<DraftOrderRule> | undefined): string {
  const r = { ...DEFAULT_DRAFT_ORDER, ...rule }
  if (r.playoff !== 'bracket' && r.playoff === r.nonPlayoff) return `Draft order: non-playoff teams ${GROUP[r.nonPlayoff]}, then playoff teams the same way.`
  return `Draft order: non-playoff teams ${GROUP[r.nonPlayoff]}, then playoff teams ${GROUP[r.playoff]}${r.playoff === 'bracket' ? ` (${TIE[r.sameRound]})` : ''}.`
}

const SHORT: Record<DraftOrderRule['nonPlayoff'] | DraftOrderRule['playoff'], string> = { maxpf: 'max PF', record: 'record', bracket: 'elimination' }

/** The rule in a few words, for the row that opens the options: "Max PF, then elimination". */
export function draftOrderSummary(rule: Partial<DraftOrderRule> | undefined): string {
  const r = { ...DEFAULT_DRAFT_ORDER, ...rule }
  const s = r.nonPlayoff === r.playoff ? `${SHORT[r.nonPlayoff]} throughout` : `${SHORT[r.nonPlayoff]}, then ${SHORT[r.playoff]}`
  return s[0].toUpperCase() + s.slice(1)
}

/** Does max points for decide any pick under this rule? When it does, the Picks screen shows each team's. */
export function usesMaxPF(rule: Partial<DraftOrderRule> | undefined): boolean {
  const r = { ...DEFAULT_DRAFT_ORDER, ...rule }
  return r.nonPlayoff === 'maxpf' || r.playoff === 'maxpf' || (r.playoff === 'bracket' && r.sameRound === 'maxpf')
}

/** 1432.56 -> "1,432.56" (dp 2), "1,433" (dp 0). Done by hand: the phone's engine has no locale data. */
export function fmtPF(v: number, dp = 0): string {
  const [whole, frac] = Math.abs(v).toFixed(dp).split('.')
  let out = ''
  for (let i = 0; i < whole.length; i++) out += (i > 0 && (whole.length - i) % 3 === 0 ? ',' : '') + whole[i]
  return (v < 0 ? '−' : '') + out + (frac ? `.${frac}` : '')
}

type MaxPF = { ytdMaxPF: number; rosMaxPF: number; totalMaxPF: number; totalP10: number; totalP90: number }

/** Has the team's max points for stopped moving (the weeks that count are all played)? */
export const maxPFFinal = (t: Pick<MaxPF, 'rosMaxPF'>): boolean => Math.abs(t.rosMaxPF) < 0.005

/** One sentence for a team's panel: "Max points for: 1,432.56 so far, projected 1,820 (likely 1,760–1,880)." */
export function describeMaxPF(t: MaxPF): string {
  if (maxPFFinal(t)) return `Max points for: ${fmtPF(t.ytdMaxPF, 2)}, final.`
  return `Max points for: ${fmtPF(t.ytdMaxPF, 2)} so far, projected ${fmtPF(t.totalMaxPF)} (likely ${fmtPF(t.totalP10)}–${fmtPF(t.totalP90)}).`
}
