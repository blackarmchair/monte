// Sleeper's trade block: the players a manager has marked as available. Like lineups and offers
// (see sleeperLineup, sleeperTrade) this is the undocumented GraphQL its own apps use.
//
// Reading needs no session. league_players lists every player with league-scoped settings; a
// blocked one carries `otb`, the roster id that listed him, and `otb_added_at`. Sleeper doesn't
// clear the flag when he changes hands, so he is on the block only while `otb` is still the roster
// that holds him. Picks are listed the same way under ids like "1,2026,10" and are left out here.
//
// Writing is add_league_player_trade_block / remove_league_player_trade_block with the session
// token. Sleeper only lets you list your own players ("Sorry, we were not able to take this asset
// off the trade block." otherwise). Both verified live on 2026-12-04: the reply and the next
// league_players read showed the change at once.
//
// Source for the names: github.com/Filip-Kin/sleeper-graphql (docs/mutations.md, listed untested).
import { gql } from './sleeperLineup'
import { SLEEPER_GRAPHQL, SLEEPER_READ_MS } from './sleeperTrade'

export type BlockWrite = { leagueId: string; playerId: string; /** true lists him, false takes him off */ on: boolean }

const READ = `query block($league_id: Snowflake!) { league_players(league_id: $league_id) { player_id settings } }`
const ADD = `mutation block($player_id: String!, $league_id: Snowflake!) {
  add_league_player_trade_block(player_id: $player_id, league_id: $league_id) { player_id settings }
}`
const REMOVE = `mutation block($player_id: String!, $league_id: Snowflake!) {
  remove_league_player_trade_block(player_id: $player_id, league_id: $league_id) { player_id settings }
}`

/** The players on a trade block, given who holds whom: only a listing by the current holder counts. */
export function blockedIds(rows: Array<{ player_id?: unknown; settings?: any }> | null | undefined, rosters: Array<{ roster_id: number; players?: string[] | null }>): string[] {
  const holder = new Map<string, number>()
  for (const r of rosters) for (const id of r.players ?? []) holder.set(id, r.roster_id)
  return (rows ?? []).flatMap(r => {
    const id = String(r.player_id ?? '')
    const by = Number(r.settings?.otb)
    return Number.isFinite(by) && holder.get(id) === by ? [id] : []
  })
}

/** Every roster's trade block in a league, as player ids. Sent with no session: Sleeper answers
 *  this one for anyone, and refuses an empty authorization header. */
export async function readTradeBlock(leagueId: string, rosters: Array<{ roster_id: number; players?: string[] | null }>, fetchFn: typeof fetch = fetch): Promise<string[]> {
  const res = await fetchFn(SLEEPER_GRAPHQL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'Monte (dynasty desk)' },
    body: JSON.stringify({ query: READ, variables: { league_id: leagueId } }),
    signal: AbortSignal.timeout(SLEEPER_READ_MS),
  })
  if (!res.ok) throw new Error(`Sleeper answered HTTP ${res.status}`)
  const body = (await res.json()) as { data?: { league_players?: any[] | null } }
  return blockedIds(body.data?.league_players, rosters)
}

/** List one of your players on the trade block, or take him off. Throws SleeperAuthError when Sleeper refuses the token. */
export async function setTradeBlock(w: BlockWrite, token: string, fetchFn: typeof fetch = fetch): Promise<{ on: boolean }> {
  const data = await gql<Record<string, { settings?: any } | null>>(
    w.on ? ADD : REMOVE,
    { player_id: w.playerId, league_id: w.leagueId },
    token,
    fetchFn,
    "Sleeper didn't answer in time. The trade block may still have changed, so check it before trying again.",
  )
  const row = data[w.on ? 'add_league_player_trade_block' : 'remove_league_player_trade_block']
  if (!row) throw new Error('Sleeper accepted the request but returned nothing.')
  return { on: row.settings?.otb != null }
}
