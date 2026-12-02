// The DM that goes with a trade offer. Sleeper's server doesn't post it: Sleeper's own app sends
// propose_trade and then, about a second later, posts a message in the DM with the partner,
// written as the proposer, with a "trade_dm" card attached. Monte used to skip this, so its offers
// reached people with no DM at all. Third-party tools post the same message with "via <site>" on
// the end; Monte does likewise.
//
// Verified against real messages (a DM read with the user's session, 2026-12-02):
//   text (as stored): "<@aallabastro> has proposed a trade in Hamilton Family FF Leage via <otcffb.com>"
//     That is Sleeper's stored form, not what a client sends: the server finds a plain "@name" and
//     a link in the text, rewrites them to "<@name>" and "<host>" and fills text_map (the mention,
//     the link preview). create_message takes no text_map. Sending the bracketed form (Monte
//     1.7.11) left the brackets showing as plain text.
//   attachment: { type: "trade_dm", data: { league_id, status: "proposed", transaction_id,
//     transactions_by_roster: JSON string, users_in_league_map: JSON string } }
//   transactions_by_roster: per roster id { adds, drops (player objects), added_picks,
//     dropped_picks ({ season, round, roster_id: the pick's original roster }), added_budget,
//     dropped_budget, status, user }
//   dm_type of a one-to-one DM: "single".
// Mutations from github.com/Filip-Kin/sleeper-graphql (schema.graphql): create_message,
// create_dm (attachment data as parallel k_/v_ arrays), get_dm_by_members.
import { gql } from './sleeperLineup'
import type { TradeProposal } from './sleeperTrade'

/** Where "via" points. Sleeper unfurls it into a preview card under the message. */
export const MONTE_LINK = 'https://github.com/blackarmchair/monte'

type SleeperUser = { user_id: string; display_name?: string; avatar?: string | null; is_owner?: boolean | null; metadata?: unknown }

const userCard = (u: SleeperUser, leagueId: string) => ({
  avatar: u.avatar ?? null,
  display_name: u.display_name ?? '',
  is_bot: false,
  is_owner: !!u.is_owner,
  league_id: leagueId,
  metadata: u.metadata ?? {},
  settings: null,
  user_id: String(u.user_id),
})

/** A player as the card shows him, from Sleeper's player table. */
const playerCard = (id: string, meta: Record<string, any>) => {
  const p = meta[id] ?? {}
  return {
    player_id: id,
    first_name: p.first_name ?? '',
    last_name: p.last_name ?? '',
    position: p.position ?? null,
    team: p.team ?? null,
    status: p.status ?? null,
    number: p.number ?? null,
    sport: 'nfl',
    fantasy_positions: p.fantasy_positions ?? (p.position ? [p.position] : []),
    team_abbr: null,
    team_changed_at: null,
    injury_status: p.injury_status ?? null,
    years_exp: p.years_exp ?? null,
    news_updated: p.news_updated ?? null,
  }
}

export type TradeDm = {
  /** the partner's user id, to find or open the DM */
  partnerUserId: string
  myUserId: string
  text: string
  k: string[]
  v: string[]
}

/** The message and card for an offer Sleeper has just stored as `transactionId`. */
export function buildTradeDm(o: {
  proposal: TradeProposal
  transactionId: string
  leagueName: string
  rosters: Array<{ roster_id: number; owner_id?: string | null }>
  users: SleeperUser[]
  players: Record<string, any>
}): TradeDm {
  const t = o.proposal
  const ownerOf = (rid: number) => o.rosters.find(r => r.roster_id === rid)?.owner_id ?? null
  const myUserId = ownerOf(t.myRosterId)
  const partnerUserId = ownerOf(t.partnerRosterId)
  if (!myUserId || !partnerUserId) throw new Error('One of the teams has no manager to message.')
  const userById = new Map(o.users.map(u => [String(u.user_id), u]))
  const me = userById.get(myUserId) ?? { user_id: myUserId }
  const them = userById.get(partnerUserId) ?? { user_id: partnerUserId }
  const picks = (ps: TradeProposal['give']['picks']) => ps.map(p => ({ season: p.season, round: p.round, roster_id: p.originalRosterId }))
  const side = (user: SleeperUser, gets: TradeProposal['give'], gives: TradeProposal['give']) => ({
    adds: gets.players.map(id => playerCard(id, o.players)),
    drops: gives.players.map(id => playerCard(id, o.players)),
    added_picks: picks(gets.picks),
    dropped_picks: picks(gives.picks),
    added_budget: [],
    dropped_budget: [],
    status: 'proposed',
    user: userCard(user, t.leagueId),
  })
  const byRoster = {
    [t.myRosterId]: side(me, t.get, t.give),
    [t.partnerRosterId]: side(them, t.give, t.get),
  }
  const usersMap = Object.fromEntries(o.users.map(u => [String(u.user_id), userCard(u, t.leagueId)]))
  // "<" and ">" are Sleeper's stored markup, so a league name can't carry them in.
  const league = o.leagueName.replace(/[<>]/g, '').trim() || 'your league'
  const name = (me.display_name ?? '').replace(/[<>\s]/g, '')
  const data: Record<string, string> = {
    league_id: t.leagueId,
    status: 'proposed',
    transaction_id: o.transactionId,
    transactions_by_roster: JSON.stringify(byRoster),
    users_in_league_map: JSON.stringify(usersMap),
  }
  return {
    myUserId,
    partnerUserId,
    text: `${name ? `@${name}` : 'A manager'} has proposed a trade in ${league} via ${MONTE_LINK}`,
    k: Object.keys(data),
    v: Object.values(data),
  }
}

const FIND_DM = `query dm($members: [Snowflake]) { get_dm_by_members(members: $members) { dm_id } }`
const POST = `mutation post($parent_id: Snowflake!, $text: String, $client_id: String, $k: [String], $v: [String]) {
  create_message(parent_type: "dm", parent_id: $parent_id, text: $text, client_id: $client_id, attachment_type: "trade_dm", k_attachment_data: $k, v_attachment_data: $v) { message_id }
}`
const OPEN = `mutation open($members: [Snowflake], $text: String, $client_id: String, $k: [String], $v: [String]) {
  create_dm(members: $members, dm_type: "single", message_text: $text, client_id: $client_id, attachment_type: "trade_dm", k_attachment_data: $k, v_attachment_data: $v) { dm_id }
}`

/** Post the trade card in the DM with the partner, opening the DM if there's none yet. */
export async function postTradeDm(dm: TradeDm, token: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const members = [dm.myUserId, dm.partnerUserId]
  const client_id = `monte-${Date.now()}`
  const timeout = "Sleeper didn't answer in time, so the trade's DM may not have gone out."
  const found = await gql<{ get_dm_by_members: { dm_id?: string } | null }>(FIND_DM, { members }, token, fetchFn)
  const dmId = found.get_dm_by_members?.dm_id
  if (dmId) {
    const r = await gql<{ create_message: { message_id?: string } | null }>(POST, { parent_id: String(dmId), text: dm.text, client_id, k: dm.k, v: dm.v }, token, fetchFn, timeout)
    if (!r.create_message?.message_id) throw new Error('Sleeper accepted the DM but returned no message.')
    return
  }
  const r = await gql<{ create_dm: { dm_id?: string } | null }>(OPEN, { members, text: dm.text, client_id, k: dm.k, v: dm.v }, token, fetchFn, timeout)
  if (!r.create_dm?.dm_id) throw new Error('Sleeper accepted the DM but returned no conversation.')
}
