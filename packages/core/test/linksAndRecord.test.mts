// Linked sheets, phone updates and the track record. Nothing here touches the network.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { compareVersions, newerApk } from '../src/appUpdate.ts'
import { lastName } from '../src/names.ts'
import { buildLeagueWeek, canPlace, pickSub, place, withPickOutcomes, type LeagueWeek, type MatchPlayer } from '../src/leagueWeek.ts'
import { OWN_ROSTER_VIEWS, rosterViewFor } from '../src/rosterSort.ts'
import { fetchSheet, sameWorkbook, sheetExportUrl } from '../src/sheetLink.ts'
import { forecastGames, scoreForecasts } from '../src/trackRecord.ts'

describe('sheetExportUrl', () => {
  const id = '1AbC_def-GHIjkl'
  it('turns any view of a sheet into its export address', () => {
    for (const link of [`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`, `https://docs.google.com/spreadsheets/d/${id}/htmlview`, ` https://docs.google.com/spreadsheets/d/${id} `])
      assert.equal(sheetExportUrl(link), `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`)
  })
  it('refuses anything else', () => {
    for (const link of ['', 'not a link', 'https://evil.example/spreadsheets/d/1AbC_def-GHIjkl/edit', 'http://docs.google.com/spreadsheets/d/1AbC_def-GHIjkl/edit', 'https://docs.google.com/document/d/1AbC_def-GHIjkl/edit'])
      assert.equal(sheetExportUrl(link), null)
  })
})

describe('fetchSheet', () => {
  const LINK = 'https://docs.google.com/spreadsheets/d/1AbC_def-GHIjkl/edit'
  const reply = (body: BodyInit, status = 200) => (async () => new Response(body, { status })) as typeof fetch
  const xlsx = new Uint8Array([0x50, 0x4b, 3, 4])

  it('returns a workbook', async () => assert.deepEqual(await fetchSheet(LINK, reply(xlsx)), xlsx))
  it('explains a sign-in page sent as a success', async () => {
    await assert.rejects(fetchSheet(LINK, reply('<!doctype html><title>Sign in</title>')), /viewable by anyone/)
  })
  for (const status of [401, 403, 404]) it(`explains a ${status}`, async () => assert.rejects(fetchSheet(LINK, reply('', status)), /viewable by anyone/))
  it('reports a server error as retryable', async () => assert.rejects(fetchSheet(LINK, reply('', 500)), /answered 500/))
  it('rejects a bad link without fetching', async () => {
    const never = (async () => assert.fail('fetched')) as typeof fetch
    await assert.rejects(fetchSheet('nope', never), /isn't a Google Sheets link/)
  })
  it('reports being offline', async () => {
    const down = (async () => {
      throw new TypeError('offline')
    }) as typeof fetch
    await assert.rejects(fetchSheet(LINK, down), /Couldn't reach Google/)
  })
})

describe('sameWorkbook', () => {
  // A fake unzip: the "bytes" just pick which fake archive this is.
  const u8 = (s: string) => new TextEncoder().encode(s)
  const files: Record<number, Record<string, Uint8Array>> = {
    1: { 'xl/worksheets/sheet1.xml': u8('a'), 'xl/sharedStrings.xml': u8('s'), 'docProps/core.xml': u8('built 10:00') },
    2: { 'xl/worksheets/sheet1.xml': u8('a'), 'xl/sharedStrings.xml': u8('s'), 'docProps/core.xml': u8('built 16:00') },
    3: { 'xl/worksheets/sheet1.xml': u8('b'), 'xl/sharedStrings.xml': u8('s') },
    4: { 'xl/worksheets/sheet1.xml': u8('a'), 'xl/worksheets/sheet2.xml': u8('c'), 'xl/sharedStrings.xml': u8('s') },
    5: { 'docProps/core.xml': u8('x') },
  }
  const same = (a: number, b: number) => sameWorkbook(new Uint8Array([a]), new Uint8Array([b]), bytes => files[bytes[0]])
  it('ignores a rebuilt export of the same data', () => assert.equal(same(1, 2), true))
  it('notices a changed cell', () => assert.equal(same(1, 3), false))
  it('notices a new tab', () => assert.equal(same(1, 4), false))
  it('never calls empty archives the same', () => assert.equal(same(5, 5), false))
})

describe('compareVersions', () => {
  it('compares numerically', () => {
    assert.ok(compareVersions('1.10.0', '1.9.9') > 0)
    assert.ok(compareVersions('1.5.0', '1.5.1') < 0)
    assert.equal(compareVersions('1.5', '1.5.0'), 0)
  })
})

describe('newerApk', () => {
  const url = 'https://github.com/blackarmchair/monte/releases/download/v0.8.0/Monte-1.6.0.apk'
  const release = (name: string, u = url) => ({ assets: [{ name: 'Monte-Setup-0.8.0.exe', browser_download_url: 'https://github.com/x.exe' }, { name, browser_download_url: u }] })
  it('finds a newer build', () => assert.deepEqual(newerApk(release('Monte-1.6.0.apk'), '1.5.0'), { version: '1.6.0', url }))
  it('ignores the same or an older build', () => {
    assert.equal(newerApk(release('Monte-1.5.0.apk'), '1.5.0'), null)
    assert.equal(newerApk(release('Monte-1.4.0.apk'), '1.5.0'), null)
  })
  it('ignores a release with no APK (a desktop-only release)', () => assert.equal(newerApk(release('latest.yml'), '1.5.0'), null))
  it('only sends you to GitHub', () => assert.equal(newerApk(release('Monte-1.6.0.apk', 'https://evil.example/a.apk'), '1.5.0'), null))
  it('survives a bad reply', () => assert.equal(newerApk(null, '1.5.0'), null))
})

describe('scoreForecasts', () => {
  it('has nothing to say with no games', () => {
    assert.deepEqual(scoreForecasts([]), { games: 0, favouriteWins: 0, favouriteGames: 0, brier: null, buckets: [] })
  })
  it('scores a coin flip at 0.25', () => assert.equal(scoreForecasts([{ p: 0.5, won: true }, { p: 0.5, won: false }]).brier, 0.25))
  it('rewards confidence that was right, and punishes it when wrong', () => {
    assert.ok((scoreForecasts([{ p: 0.9, won: true }]).brier ?? 1) < 0.25)
    assert.ok((scoreForecasts([{ p: 0.9, won: false }]).brier ?? 0) > 0.25)
  })
  it('reads each game from the favourite’s side', () => {
    const s = scoreForecasts([{ p: 0.3, won: false }, { p: 0.7, won: false }])
    assert.equal(s.favouriteGames, 2)
    assert.equal(s.favouriteWins, 1)
    assert.deepEqual(s.buckets.map(b => [b.label, b.games, b.actual]), [['70–80%', 2, 0.5]])
  })
  it('does not count a true 50/50 as the favourite, but buckets it', () => {
    const s = scoreForecasts([{ p: 0.5, won: true }])
    assert.equal(s.favouriteGames, 0)
    assert.equal(s.buckets[0].label, '50–60%')
  })
  it('includes a certainty in the top bucket', () => assert.equal(scoreForecasts([{ p: 1, won: true }]).buckets[0].label, '90–100%'))
})

describe('forecastGames', () => {
  const week = (a: number, b: number, p = 0.6) => ({ matchups: [{ sides: [{ points: a, winPct: p }, { points: b, winPct: 1 - p }] }] }) as unknown as LeagueWeek
  it('takes finished games', () => assert.deepEqual(forecastGames(week(120, 100)), [{ p: 0.6, won: true }]))
  it('skips unplayed and tied games', () => {
    assert.deepEqual(forecastGames(week(0, 0)), [])
    assert.deepEqual(forecastGames(week(100, 100)), [])
  })
})

describe('pregame forecasts', () => {
  const league = { scoring_settings: { rec: 1 } }
  const meta = { p1: { position: 'WR', team: 'DAL', first_name: 'A', last_name: 'A' }, p2: { position: 'WR', team: 'SF', first_name: 'B', last_name: 'B' }, gone: { position: 'WR', first_name: 'C', last_name: 'C' } }
  const matchups = [
    { roster_id: 1, matchup_id: 1, starters: ['p1'], players_points: { p1: 2 }, points: 2 },
    { roster_id: 2, matchup_id: 1, starters: ['p2', 'gone'], players_points: { p2: 1, gone: 50 }, points: 51 },
  ]
  const build = (pregame: boolean) =>
    buildLeagueWeek({ league, rosters: [], users: [], matchups, projections: { p1: { rec: 20 }, p2: { rec: 5 } }, schedule: { DAL: { 9: 'complete' }, SF: { 9: 'complete' } }, meta, season: '2026', week: 9, pregame })

  it('uses no results: the favourite is who was projected, even though they lost', () => {
    const [a, b] = build(true).matchups[0].sides
    assert.equal(a.projected, 20)
    assert.equal(b.projected, 5, "a teamless starter's 50 actual points must not leak in")
    assert.ok(a.winPct > 0.5)
  })

  it('keeps the final score for grading', () => {
    assert.deepEqual(forecastGames(build(true)).map(g => g.won), [false])
  })

  it('a live view still banks results', () => assert.ok(build(false).matchups[0].sides[1].projected > 50))
})

describe('placing a player into a starting slot', () => {
  const mk = (id: string, pos: string, off?: 'IR' | 'Taxi') => ({ id, name: id, pos, team: 'KC', points: 0, proj: 1, state: 'pre' as const, ...(off ? { off } : null) })
  const players = new Map([mk('qb', 'QB'), mk('rb', 'RB'), mk('wr', 'WR'), mk('wr2', 'WR'), mk('te', 'TE'), mk('ir', 'RB', 'IR'), mk('k', 'K')].map(p => [p.id, p]))
  const o = { slots: ['QB', 'RB', 'FLEX', 'SUPER_FLEX', 'K'], lineup: ['qb', 'rb', 'wr', '0', '0'], players }
  it('takes a bench player only where his position fits, and never off IR', () => {
    assert.equal(canPlace(o, players.get('wr2')!, 2), true)
    assert.equal(canPlace(o, players.get('wr2')!, 1), false)
    assert.equal(canPlace(o, players.get('te')!, 3), true)
    assert.equal(canPlace(o, players.get('ir')!, 1), false)
    assert.equal(canPlace(o, players.get('k')!, 4), true)
    assert.equal(canPlace(o, players.get('k')!, 2), false)
    assert.deepEqual(place(o.lineup, players.get('wr2')!, 2), ['qb', 'rb', 'wr2', '0', '0'])
  })
  it('swaps two starters only if each fits the other slot', () => {
    assert.equal(canPlace(o, players.get('rb')!, 2), false) // the WR in flex can't play RB
    assert.equal(canPlace(o, players.get('wr')!, 3), true) // into the empty superflex
    assert.deepEqual(place(o.lineup, players.get('wr')!, 3), ['qb', 'rb', '0', 'wr', '0'])
    assert.equal(canPlace(o, players.get('qb')!, 0), false) // already there
  })
  it('leaves anyone whose game has started where he is', () => {
    const live = new Map<string, MatchPlayer>(players)
    live.set('wr', { ...players.get('wr')!, state: 'live' as const })
    live.set('te', { ...players.get('te')!, state: 'done' as const })
    const l = { ...o, players: live }
    assert.equal(canPlace(l, live.get('wr2')!, 2), false) // the flex is playing
    assert.equal(canPlace(l, live.get('wr')!, 3), false) // and can't move to the superflex
    assert.equal(canPlace(l, live.get('te')!, 3), false) // a bench player who already played
    assert.equal(canPlace(l, live.get('wr2')!, 3), true)
  })
})

describe('roster views', () => {
  it('your own roster has no lineup view, and opens on Position instead', () => {
    assert.deepEqual(OWN_ROSTER_VIEWS.map(v => v.value), ['value', 'pos', 'age'])
    assert.equal(rosterViewFor('lineup', true), 'pos')
    assert.equal(rosterViewFor(undefined, true), 'pos')
    assert.equal(rosterViewFor('age', true), 'age')
    assert.equal(rosterViewFor(undefined, false), 'lineup')
    assert.equal(rosterViewFor('value', false), 'value')
  })
})

describe('withPickOutcomes', () => {
  const draft = (o: object) => ({ type: 'snake', season: '2026', status: 'complete', start_time: 100, last_picked: 200, settings: { teams: 2, rounds: 2 }, slot_to_roster_id: { 1: 7, 2: 8 }, ...o })
  const pick = (pick_no: number, player_id: string, last_name: string) => ({ pick_no, player_id, metadata: { first_name: 'A', last_name, position: 'wr', team: 'DAL' } })
  const trade = (created: number, picks: Array<{ season: string; round: number; orig: number }>): any => ({ id: 't', status: 'complete', created, week: 1, creator: null, consenters: [], sides: [{ rosterId: 7, players: [], picks }] })
  // snake: round 2 runs slot 2 then slot 1, so roster 7's 2nd is pick 4
  const startup = { draft: draft({}), picks: [pick(1, 'p1', 'One'), pick(2, 'p2', 'Two'), pick(3, 'p3', 'Three'), pick(4, 'p4', 'Four')] }
  const became = (t: any) => t.sides[0].picks.map((p: any) => p.became?.name ?? null)

  it('names who a traded pick became, by its original roster', () => {
    const [t] = withPickOutcomes([trade(150, [{ season: '2026', round: 2, orig: 7 }, { season: '2026', round: 1, orig: 8 }])], [startup], [])
    assert.deepEqual(became(t), ['A Four', 'A Two'])
    assert.equal(t.sides[0].picks[0].became?.label, '2.02')
    assert.equal(pickSub(t.sides[0].picks[0], true, () => 'x'), 'own pick · became 2.02 A Four')
  })
  it('leaves a future pick, and one not made yet, alone', () => {
    const [t] = withPickOutcomes([trade(150, [{ season: '2027', round: 1, orig: 7 }, { season: '2026', round: 2, orig: 7 }])], [{ ...startup, picks: startup.picks.slice(0, 3) }], [])
    assert.deepEqual(became(t), [null, null])
    assert.equal(pickSub(t.sides[0].picks[0], false, r => `T${r}`), 'via T7')
  })
  it('with two drafts in a season, takes the one still going when the trade was made', () => {
    const rookie = { draft: draft({ start_time: 300, last_picked: 400 }), picks: [pick(1, 'r1', 'Rook')] }
    assert.deepEqual(became(withPickOutcomes([trade(150, [{ season: '2026', round: 1, orig: 7 }])], [rookie, startup], [])[0]), ['A One'])
    assert.deepEqual(became(withPickOutcomes([trade(250, [{ season: '2026', round: 1, orig: 7 }])], [rookie, startup], [])[0]), ['A Rook'])
  })
})

describe('lastName', () => {
  it('keeps a suffix with the name it belongs to', () => {
    assert.equal(lastName('Marvin Harrison Jr.'), 'Harrison Jr.')
    assert.equal(lastName('Kenneth Walker III'), 'Walker III')
    assert.equal(lastName('Justin Jefferson'), 'Jefferson')
  })
})
