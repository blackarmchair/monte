import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildTradeDm, MONTE_LINK } from '../src/sleeperTradeDm.ts'

const proposal = {
  leagueId: '1312463665558978560',
  myRosterId: 2,
  partnerRosterId: 1,
  give: { players: ['11564'], picks: [] },
  get: { players: ['11566', '11729'], picks: [{ season: '2027', round: 1, originalRosterId: 2 }] },
}
const rosters = [
  { roster_id: 1, owner_id: '782322922973954048' },
  { roster_id: 2, owner_id: '604016151634182144' },
]
const users = [
  { user_id: '782322922973954048', display_name: 'aallabastro', avatar: 'a1' },
  { user_id: '604016151634182144', display_name: 'blackarmchair', avatar: 'b2' },
  { user_id: '999', display_name: 'someone' },
]
const players = {
  '11564': { first_name: 'Drake', last_name: 'Maye', position: 'QB', team: 'NE', fantasy_positions: ['QB'], injury_status: 'Out' },
  '11566': { first_name: 'Jayden', last_name: 'Daniels', position: 'QB', team: 'WAS' },
  '11729': { first_name: 'Sione', last_name: 'Vaki', position: 'RB', team: 'DET' },
}
const dm = buildTradeDm({ proposal, transactionId: '1433907841604808704', leagueName: 'Hamilton Family FF Leage', rosters, users, players })
const data = Object.fromEntries(dm.k.map((k, i) => [k, dm.v[i]]))

describe('buildTradeDm', () => {
  it('sends plain @name and link text, for Sleeper to turn into a mention and a preview', () => {
    assert.equal(dm.text, '@blackarmchair has proposed a trade in Hamilton Family FF Leage via https://github.com/blackarmchair/monte')
    assert.equal(MONTE_LINK, 'https://github.com/blackarmchair/monte')
  })
  it('addresses the partner', () => {
    assert.equal(dm.myUserId, '604016151634182144')
    assert.equal(dm.partnerUserId, '782322922973954048')
  })
  it('carries the card fields as strings', () => {
    assert.deepEqual(dm.k, ['league_id', 'status', 'transaction_id', 'transactions_by_roster', 'users_in_league_map'])
    assert.ok(dm.v.every(v => typeof v === 'string'))
    assert.equal(data.status, 'proposed')
  })
  it('puts each side on its roster, players and picks both ways', () => {
    const by = JSON.parse(data.transactions_by_roster)
    assert.deepEqual(by['2'].adds.map((p: any) => p.last_name), ['Daniels', 'Vaki'])
    assert.deepEqual(by['2'].drops.map((p: any) => p.player_id), ['11564'])
    assert.deepEqual(by['1'].adds.map((p: any) => p.player_id), ['11564'])
    assert.deepEqual(by['2'].added_picks, [{ season: '2027', round: 1, roster_id: 2 }])
    assert.deepEqual(by['1'].dropped_picks, [{ season: '2027', round: 1, roster_id: 2 }])
    assert.equal(by['1'].user.display_name, 'aallabastro')
    assert.equal(by['2'].drops[0].injury_status, 'Out')
  })
  it('maps every league member', () => assert.deepEqual(Object.keys(JSON.parse(data.users_in_league_map)).sort(), ['604016151634182144', '782322922973954048', '999']))
  it("keeps Sleeper's markup out of the league name", () =>
    assert.match(buildTradeDm({ proposal, transactionId: '1', leagueName: '<b>Big</b>', rosters, users, players }).text, / in bBig\/b via /))
  it('refuses a team with no manager', () =>
    assert.throws(() => buildTradeDm({ proposal, transactionId: '1', leagueName: 'L', rosters: [{ roster_id: 1, owner_id: null }, rosters[1]], users, players })))
})
