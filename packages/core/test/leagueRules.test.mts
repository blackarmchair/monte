// League settings in words: the summary line, the roster, and every stat that scores.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildLeagueRules, receptionName, scoringSections, startersLine } from '../src/leagueRules.ts'

const LEAGUE = {
  season: '2026',
  total_rosters: 10,
  roster_positions: ['QB', 'RB', 'RB', 'WR', 'WR', 'WR', 'TE', 'FLEX', 'SUPER_FLEX', 'BN', 'BN', 'BN'],
  settings: { type: 2, waiver_type: 2, waiver_budget: 100, waiver_bid_min: 0, daily_waivers: 0, waiver_clear_days: 1, trade_deadline: 13, trade_review_days: 1, veto_votes_needed: 5, pick_trading: 1, playoff_teams: 6, playoff_week_start: 15, playoff_round_type: 0, playoff_seed_type: 0, reserve_slots: 3, reserve_allow_out: 0, taxi_slots: 4, taxi_years: 3, taxi_allow_vets: 1, draft_rounds: 3 },
  scoring_settings: { rec: 1, bonus_rec_te: 0.5, pass_yd: 0.04, pass_td: 4, pass_int: -2, rush_yd: 0.1, fum: 0, idp_tkl_solo: 1.5, mystery_stat: 2 },
}
const rowOf = (title: string, label: string, r = buildLeagueRules(LEAGUE)) => [...r.sections, ...r.scoring].find(s => s.title === title)?.rows.find(x => x.label === label)?.value

describe('league rules', () => {
  it('sums the league up in a line', () => assert.deepEqual(buildLeagueRules(LEAGUE).summary, ['10-team', 'Dynasty', 'Superflex', 'PPR', '0.5 TE premium']))
  it('counts the lineup in the league’s order', () => assert.equal(startersLine(LEAGUE.roster_positions), '1 QB · 2 RB · 3 WR · 1 TE · 1 Flex · 1 Superflex'))
  it('names the reception formats', () => assert.deepEqual([1, 0.5, 0, 0.25].map(receptionName), ['PPR', 'Half PPR', 'Standard (no points per catch)', '0.25 per catch']))
  it('spells out the format, roster, waivers, trades and playoffs', () => {
    assert.equal(rowOf('League', 'TE premium'), '+0.5 per TE catch (1.5 in all)')
    assert.equal(rowOf('League', 'Rookie draft'), '3 rounds')
    assert.equal(rowOf('Roster', 'Roster size'), '12 (9 starting, 3 on the bench)')
    assert.equal(rowOf('Roster', 'IR also takes'), 'Only players tagged IR')
    assert.equal(rowOf('Roster', 'Taxi eligibility'), "A player's first 3 seasons")
    assert.equal(rowOf('Waivers', 'Type'), 'FAAB bidding')
    assert.equal(rowOf('Waivers', 'Budget'), '$100 a season')
    assert.equal(rowOf('Trades', 'Deadline'), 'After week 13')
    assert.equal(rowOf('Trades', 'Votes to veto'), '5')
    assert.equal(rowOf('Playoffs', 'Teams'), '6 of 10')
  })
  it('leaves out what a league does not have', () => {
    const r = buildLeagueRules({ total_rosters: 12, roster_positions: ['QB', 'BN'], settings: { type: 0, waiver_type: 0, trade_deadline: 99, trade_review_days: 0 }, scoring_settings: { rec: 0 } })
    assert.deepEqual(r.summary, ['12-team', 'Redraft', '1QB', 'Standard'])
    assert.equal(rowOf('Waivers', 'Budget', r), undefined)
    assert.equal(rowOf('Trades', 'Deadline', r), 'None')
    assert.equal(rowOf('Trades', 'Votes to veto', r), undefined)
    assert.equal(rowOf('Roster', 'Taxi squad', r), 'None')
    assert.equal(rowOf('Roster', 'Veterans on taxi', r), undefined)
    assert.deepEqual(r.scoring, [])
  })
  it('survives a league with nothing in it', () => assert.doesNotThrow(() => buildLeagueRules({})))
})

describe('scoring', () => {
  const s = scoringSections(LEAGUE.scoring_settings)
  it('groups what scores and drops what is worth nothing', () => assert.deepEqual(s.map(x => x.title), ['Passing', 'Rushing', 'Receiving', 'IDP', 'Other']))
  it('drops IDP scoring from a league summary without IDP slots', () => assert.deepEqual(buildLeagueRules(LEAGUE).scoring.map(x => x.title), ['Passing', 'Rushing', 'Receiving', 'Other']))
  it('reads yardage as yards per point, and the rest signed', () => {
    assert.deepEqual(s[0].rows, [{ label: 'Passing yards', value: '1 per 25 yards' }, { label: 'Passing TD', value: '+4' }, { label: 'Interception thrown', value: '−2' }])
    assert.equal(s[1].rows[0].value, '1 per 10 yards')
  })
  it('hides kicker, defense and IDP scoring in a league that rosters none', () => {
    const all = { xpm: 1, sack: 1, def_st_td: 6, st_td: 6, idp_sack: 2, rec: 1 }
    assert.deepEqual(scoringSections(all, ['QB', 'BN']).map(x => [x.title, x.rows.length]), [['Receiving', 1], ['Special teams', 1]])
    assert.deepEqual(scoringSections(all, ['QB', 'K', 'DEF', 'LB']).map(x => x.title), ['Receiving', 'Kicking', 'Team defense', 'Special teams', 'IDP'])
  })
  it('still shows a stat it has no words for', () => {
    assert.deepEqual(s[3].rows, [{ label: 'Tkl solo', value: '+1.5' }])
    assert.deepEqual(s[4].rows, [{ label: 'Mystery stat', value: '+2' }])
  })
})
