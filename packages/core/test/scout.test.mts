import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { crawlManager, createLimiter, slimTx, type LeagueBlob, type ScoutHost, type SlimTx } from '../src/scout/crawl.ts'
import { ageAt, buildEvents, type ScoutMeta } from '../src/scout/events.ts'
import { buildDossier, busyHours, leagueLine, sampleOf, shapeRead, tableRead, theirFades, theirGuys, theirTypes } from '../src/scout/dossier.ts'

const ME = 'u1'
const HOUR = 3.6e6
const meta: ScoutMeta = {
  a: { full_name: 'Alpha Wideout', position: 'WR', team: 'GB', age: 23, birth_date: '2003-06-01', years_exp: 1 },
  b: { full_name: 'Bravo Back', position: 'RB', team: 'DET', age: 27, birth_date: '1999-06-01', years_exp: 5 },
  c: { full_name: 'Charlie Passer', position: 'QB', team: 'GB', age: 25, years_exp: 3 },
  d: { full_name: 'Delta End', position: 'TE', team: 'KC', age: 30, years_exp: 8 },
  k: { full_name: 'Kilo Kicker', position: 'K', team: 'GB', age: 31 },
}

let nextId = 0
const trade = (o: Partial<SlimTx> & { adds?: Record<string, number>; drops?: Record<string, number> }): SlimTx => ({
  id: `t${++nextId}`,
  type: 'trade',
  status: 'complete',
  created: Date.UTC(2026, 9, 1, 20),
  updated: Date.UTC(2026, 9, 1, 22),
  creator: ME,
  rosters: [1, 2],
  adds: {},
  drops: {},
  picks: [],
  bid: null,
  counter: false,
  ...o,
})
const blob = (id: string, o: { season?: string; dynasty?: boolean; mine?: string[]; others?: string[][]; tx?: SlimTx[]; wins?: number; losses?: number; drafts?: LeagueBlob['drafts']; faab?: number | null } = {}): LeagueBlob => ({
  league: { id, name: `League ${id}`, season: o.season ?? '2026', status: 'in_season', teams: 10, dynasty: o.dynasty ?? true, superflex: true, tePremium: 0.5, faab: o.faab ?? null },
  rosters: [
    { rid: 1, owner: ME, co: [], players: o.mine ?? [], wins: o.wins ?? 0, losses: o.losses ?? 0 },
    ...(o.others ?? [[]]).map((players, i) => ({ rid: i + 2, owner: `u${i + 2}`, co: [], players, wins: 0, losses: 0 })),
  ],
  tx: o.tx ?? [],
  drafts: o.drafts ?? [],
  draftsDone: true,
  v: 2,
  throughWeek: 13,
  final: false,
  fetchedAt: '2026-12-01T00:00:00Z',
})
const events = (blobs: LeagueBlob[]) => buildEvents(ME, blobs, meta, '2026')

describe('scout crawl', () => {
  it('keeps trades that went through and claims won or lost, and drops the rest', () => {
    assert.equal(slimTx({ type: 'trade', status: 'pending', transaction_id: 1 }), null)
    assert.equal(slimTx({ type: 'commissioner', status: 'complete', transaction_id: 2 }), null)
    const lost = slimTx({ type: 'waiver', status: 'failed', transaction_id: 3, settings: { waiver_bid: 26 }, adds: { a: 4 } })
    assert.equal(lost?.bid, 26)
    const t = slimTx({ type: 'trade', status: 'complete', transaction_id: 4, creator: 'u9', created: 1, status_updated: 5, settings: { is_counter: 1 }, draft_picks: [{ season: '2027', round: 1, roster_id: 3, owner_id: 1, previous_owner_id: 2 }] })
    assert.deepEqual(t?.picks, [{ season: '2027', round: 1, orig: 3, to: 1, from: 2 }])
    assert.equal(t?.counter, true)
  })

  it('reads a finished season once, re-reads only the latest weeks of this one, and survives a failing league', async () => {
    const store = new Map<string, unknown>()
    const calls: string[] = []
    let now = Date.parse('2026-12-01T00:00:00Z')
    const host: ScoutHost = {
      async get(path) {
        calls.push(path)
        if (path.startsWith('/user/')) {
          const season = path.split('/').pop()
          return (season === '2026' ? [{ league_id: 'L26', season: '2026', status: 'in_season' }, { league_id: 'BAD', season: '2026' }] : season === '2025' ? [{ league_id: 'L25', season: '2025', status: 'complete' }] : []) as any
        }
        if (path.startsWith('/league/BAD/rosters')) throw new Error('boom')
        if (path.endsWith('/rosters')) return [{ roster_id: 1, owner_id: ME, players: ['a'] }] as any
        return [{ type: 'trade', status: 'complete', transaction_id: path, roster_ids: [1, 2] }] as any
      },
      read: async key => (store.get(key) as any) ?? null,
      write: async (key, value) => void store.set(key, value),
      now: () => now,
    }
    const opts = { season: '2026', week: 3, seasonsBack: 1, limit: createLimiter(1000, 6) }
    const first = await crawlManager(host, ME, opts)
    assert.equal(first.blobs.length, 2)
    assert.equal(first.failed, 1)
    assert.equal(first.blobs.find(b => b.league.id === 'L25')!.tx.length, 18)
    assert.equal(first.blobs.find(b => b.league.id === 'L26')!.tx.length, 3)
    // Within the fresh window nothing but the league lists is asked for again.
    calls.length = 0
    await crawlManager(host, ME, opts)
    assert.deepEqual(calls.filter(c => c.includes('/league/') && !c.includes('BAD')), [])
    // Later: last season stays put, this season re-reads its rosters and its newest week on.
    calls.length = 0
    now += 7 * 3600 * 1000
    const later = await crawlManager(host, ME, { ...opts, week: 4 })
    assert.deepEqual(calls.filter(c => c.includes('L25')), [])
    assert.deepEqual(calls.filter(c => c.includes('L26')).sort(), ['/league/L26/rosters', '/league/L26/transactions/3', '/league/L26/transactions/4'])
    assert.equal(later.blobs.find(b => b.league.id === 'L26')!.tx.length, 4)
  })
})

describe('scout events', () => {
  it('reads a trade from the manager’s side: what they got and gave, who sent it, how long it sat', () => {
    const t = trade({ creator: 'u2', adds: { a: 1, b: 2 }, drops: { a: 2, b: 1 }, picks: [{ season: '2028', round: 1, orig: 2, to: 1, from: 2 }] })
    const [e] = events([blob('L', { tx: [t] })]).trades
    assert.deepEqual(e.got.map(a => (a.kind === 'player' ? a.name : `${a.season} R${a.round} +${a.yearsOut}`)), ['Alpha Wideout', '2028 R1 +2'])
    assert.deepEqual(e.gave.map(a => a.kind === 'player' && a.name), ['Bravo Back'])
    assert.equal(e.proposed, false)
    assert.equal(e.lagHours, 2)
    assert.equal(e.actedAt, e.at)
    assert.deepEqual(e.partners, ['u2'])
  })

  it('ages a player as of the trade, not today', () => {
    assert.equal(ageAt(meta.a, Date.UTC(2024, 5, 1)), 21)
    assert.equal(ageAt(meta.c, Date.UTC(2024, 5, 1)), 25)
  })

  it('holds only this season’s teams, and other leagues’ trades are left out', () => {
    const ev = events([blob('now', { mine: ['a'] }), blob('then', { season: '2025', mine: ['b'], tx: [trade({ rosters: [2, 3], adds: { a: 2 }, drops: { a: 3 } })] })])
    assert.deepEqual(ev.holds.map(h => h.league.id), ['now'])
    assert.equal(ev.trades.length, 0)
    assert.equal(ev.leagueSeasons, 2)
  })
})

describe('their guys and fades', () => {
  it('needs three teams, or two and a trade to get him', () => {
    const ev = events([
      blob('1', { mine: ['a', 'b', 'k'], tx: [trade({ adds: { b: 1 }, drops: { b: 2 } })] }),
      blob('2', { mine: ['a', 'b', 'k'] }),
      blob('3', { mine: ['a', 'c', 'k'] }),
      blob('4', { mine: ['c'] }),
    ])
    const guys = theirGuys(ev, meta)
    // a: three of four. b: two, one of them traded for. c: two by chance. k: a kicker.
    assert.deepEqual(guys.map(g => [g.name, g.held, g.of, g.tradedFor]), [['Alpha Wideout', 3, 4, 0], ['Bravo Back', 2, 4, 1]])
  })

  it('counts a player traded for in two leagues even if he has since gone', () => {
    const ev = events([blob('1', { tx: [trade({ adds: { d: 1 }, drops: { d: 2 } })] }), blob('2', { tx: [trade({ adds: { d: 1 }, drops: { d: 2 } })] })])
    assert.deepEqual(theirGuys(ev, meta).map(g => [g.name, g.held, g.tradedFor]), [['Delta End', 0, 2]])
  })

  it('a fade is sold in two leagues and barely held; redraft trades say nothing about players', () => {
    const sell = () => trade({ adds: { b: 2 }, drops: { b: 1 } })
    const ev = events([blob('1', { tx: [sell()] }), blob('2', { tx: [sell()] }), blob('3', { dynasty: false, tx: [trade({ adds: { c: 2 }, drops: { c: 1 } })] }), blob('4', { dynasty: false, tx: [trade({ adds: { c: 2 }, drops: { c: 1 } })] })])
    assert.deepEqual(theirFades(ev, meta).map(f => [f.name, f.sold]), [['Bravo Back', 2]])
  })
})

describe('their types', () => {
  it('compares their rosters with the teams around them', () => {
    const others = [['b', 'c', 'd'], ['b', 'c', 'd']]
    const ev = events([blob('1', { mine: ['a', 'a', 'c'], others }), blob('2', { mine: ['a', 'c'], others })])
    const notes = theirTypes(ev, meta)
    assert.ok(notes.some(n => n.title === 'Heavy at WR'))
    assert.ok(notes.some(n => n.title === 'Loads up on rookies and second-years'))
    assert.equal(theirTypes(events([blob('1', { mine: ['a'] })]), meta).length, 0)
  })

  it('spots a favourite NFL team by roster spots', () => {
    const mine = ['a', 'c', 'k'] // k isn't a skill player: two GB spots a team
    const ev = events([1, 2, 3].map(i => blob(String(i), { mine, others: [['b', 'd'], ['b', 'd'], ['b', 'a']] })))
    const note = theirTypes(ev, meta).find(n => n.key === 'team')
    assert.match(note!.title, /Collects GB/)
  })
})

describe('how they trade', () => {
  it('splits sent from answered, and times only the offers they answered', () => {
    const sent = trade({ creator: ME })
    const answered = [2, 4, 9].map(h => trade({ creator: 'u2', created: HOUR, updated: (h + 1) * HOUR }))
    const unknown = trade({ creator: null })
    const ev = events([blob('1', { tx: [sent, ...answered, unknown].map(t => ({ ...t, adds: { a: 1 }, drops: { a: 2 } })) })])
    const t = tableRead(ev.trades)
    assert.equal(t.sample.n, 4)
    assert.equal(t.proposedPct, 0.25)
    assert.equal(t.answerHours, 4)
  })

  it('reads consolidation, picks and age from dynasty trades only', () => {
    const two4one = () => trade({ adds: { a: 1, b: 2, c: 2 }, drops: { a: 2, b: 1, c: 1 } })
    const forPick = () => trade({ adds: { d: 2 }, drops: { d: 1 }, picks: [{ season: '2027', round: 1, orig: 2, to: 1, from: 2 }] })
    const ev = events([blob('1', { tx: [two4one(), two4one(), two4one(), forPick()] }), blob('2', { dynasty: false, tx: [forPick(), forPick()] })])
    const s = shapeRead(ev.trades)
    assert.equal(s.sample.n, 4)
    assert.equal(s.consolidatePct, 0.75)
    assert.equal(s.firstsNet, 1)
    assert.equal(s.ids.pickBuys.length, 1)
    // got a 23-year-old for a 27- and a 25-year-old, three times
    assert.ok(s.ageDelta! < -2)
    assert.equal(s.posNet.WR, 3)
  })

  it('finds the hours they act in only when there is a pattern', () => {
    const at = (h: number) => ({ actedAt: Date.UTC(2026, 0, 1, h) }) as any
    const hourOf = (ms: number) => new Date(ms).getUTCHours()
    assert.deepEqual(busyHours([21, 22, 23, 22, 9, 14].map(at), hourOf), { from: 21, to: 0, share: 4 / 6 })
    assert.equal(busyHours([0, 4, 8, 12, 16, 20].map(at), hourOf), null)
    assert.equal(busyHours([21, 21, 21].map(at), hourOf), null)
  })
})

describe('dossier', () => {
  it('says so when there is little to read', () => {
    const d = buildDossier({ userId: ME, events: events([blob('1', { mine: ['a'] })]), meta, seasons: ['2026'], failed: 0, asOf: 'now' })
    assert.equal(d.archetype.label, 'Quiet')
    assert.match(d.headline, /not much to read/)
  })

  it('keeps the evidence behind a read, without calling consolidating a trait (the backtest found it is not one)', () => {
    const two4one = () => trade({ creator: 'u2', adds: { a: 1, b: 2, c: 2 }, drops: { a: 2, b: 1, c: 1 } })
    const d = buildDossier({ userId: ME, events: events([blob('1', { wins: 9, losses: 3, tx: Array.from({ length: 6 }, two4one) })]), meta, seasons: ['2026'], failed: 0, asOf: 'now' })
    assert.equal(d.archetype.label, 'Dealer')
    assert.doesNotMatch(d.headline, /fewer/)
    assert.equal(d.shape.ids.consolidated.length, 6)
    assert.match(d.headline, /Mostly answers offers/)
    assert.equal(d.posture.contend, 1)
    assert.ok(d.trades.every(t => d.shape.ids.consolidated.includes(t.id)))
  })

  it('samples and league lines', () => {
    assert.equal(sampleOf(2, [3, 6, 12]).label, 'Too few')
    assert.equal(sampleOf(6, [3, 6, 12]).label, 'Fair')
    const l = { id: 'x', name: 'Secret', season: '2025', teams: 12, dynasty: false, superflex: false, tePremium: 0 }
    assert.equal(leagueLine(l, true), '2025 · 12-team · 1QB · redraft')
    assert.match(leagueLine(l, false), /^Secret/)
  })
})

describe('a heavy trader', () => {
  it('is not read as liking or fading a player they both buy and sell', () => {
    const buy = () => trade({ adds: { a: 1 }, drops: { a: 2 } })
    const sell = () => trade({ adds: { a: 2 }, drops: { a: 1 } })
    const ev = events([blob('1', { tx: [buy(), sell()] }), blob('2', { tx: [buy(), sell()] })])
    assert.equal(theirGuys(ev, meta).length, 0)
    assert.equal(theirFades(ev, meta).length, 0)
  })
})

describe('scouting view', () => {
  it('words the tiles, hides what has too little behind it, and speaks to you on your own team', async () => {
    const { mirror, scoutView } = await import('../src/scout/view.ts')
    const two4one = () => trade({ creator: 'u2', adds: { a: 1, b: 2, c: 2 }, drops: { a: 2, b: 1, c: 1 } })
    const d = buildDossier({ userId: ME, events: events([blob('1', { tx: Array.from({ length: 6 }, two4one) })]), meta, seasons: ['2026', '2025'], failed: 1, asOf: 'now' })
    const v = scoutView(d, { now: Date.UTC(2026, 9, 3) })
    assert.deepEqual(v.table.map(t => t.k), ['Sends the offer', 'Accepts in', 'Trades', 'Last move'])
    assert.equal(v.table[0].v, '0%')
    assert.equal(v.table[1].v, '2 h')
    assert.equal(v.shape[0].k, 'Consolidates')
    assert.equal(v.shape[0].ids!.length, 6)
    assert.match(v.caveats.join(' '), /1 league couldn’t be read/)
    assert.equal(mirror('other themes, then'), 'other themes, then')
    assert.equal(mirror('Their rosters, their trades: they took them.'), 'Your rosters, your trades: you took you.')
    const quiet = scoutView(buildDossier({ userId: ME, events: events([blob('1')]), meta, seasons: ['2026'], failed: 0, asOf: 'now' }))
    assert.deepEqual(quiet.table.map(t => t.k), ['Trades', 'Last move'])
    assert.equal(quiet.shape.length, 0)
  })
})

describe('scouting at the trade table', async () => {
  const { scoutLean, pitch, LEAN } = await import('../src/scout/lean.ts')
  const { demandModel, buyersFor } = await import('../src/strategy.ts')
  const asset = (id: string, o: Record<string, unknown> = {}) => ({ id, kind: 'player', name: meta[id]?.full_name ?? id, pos: meta[id]?.position ?? '', team: meta[id]?.team ?? '', age: meta[id]?.age ?? null, owner: 2, sheet: 5000, val: 5000, market: 5000, ...o }) as any
  const pickAsset = { id: 'pick:2027:1:2', kind: 'pick', name: '2027 1st', pos: 'Picks', team: '', age: null, owner: 2, sheet: 4000, val: 4000, market: 4000 } as any
  // Holds a on three of three, traded for b in two leagues, sold d in two, and buys picks.
  const buyB = () => trade({ creator: 'u2', created: HOUR, updated: 3 * HOUR, adds: { b: 1 }, drops: { b: 2 }, picks: [{ season: '2027', round: 1, orig: 2, to: 1, from: 2 }] })
  const sellD = () => trade({ adds: { d: 2 }, drops: { d: 1 }, picks: [{ season: '2027', round: 2, orig: 2, to: 1, from: 2 }] })
  const d = buildDossier({
    userId: ME,
    events: events([blob('1', { mine: ['a'], tx: [buyB(), sellD(), sellD()] }), blob('2', { mine: ['a'], tx: [buyB(), sellD(), sellD()] }), blob('3', { mine: ['a'] })]),
    meta,
    seasons: ['2026'],
    failed: 0,
    asOf: 'now',
  })

  it('prices their guys up, their fades down, and picks by their habit', () => {
    const lean = scoutLean(d)
    assert.deepEqual(lean(asset('a'), 'Sam').map(p => p.x), [LEAN.guy])
    assert.match(lean(asset('a'), 'Sam')[0].text, /Sam holds him on 3 of 3 teams/)
    assert.deepEqual(lean(asset('b'), 'Sam').map(p => p.x), [LEAN.chased])
    assert.ok(lean(asset('d'), 'Sam')[0].x < 1)
    assert.deepEqual(lean(pickAsset, 'Sam').map(p => p.x), [LEAN.picks])
    assert.deepEqual(lean(asset('c'), 'Sam'), [])
  })

  it('feeds the demand model inside its cap, and ranks who pays most', () => {
    const teams = [1, 2, 3].map(rid => ({ roster_id: rid, name: `T${rid}`, wins: 5, losses: 5, full: false, playoffPct: 0.5, holes: [] }))
    const lean = scoutLean(d)
    const demand = demandModel({ assets: [], teams, phase: 'inSeason', starterLine: {}, teamCount: 3, scout: (a, rid, nm) => (rid === 1 ? lean(a, nm) : []) })
    const a = asset('a', { owner: 2 })
    // The same team situation for both, so the only difference is what scouting adds.
    assert.ok(Math.abs(demand(a, 1).mult / demand(a, 3).mult - LEAN.guy) < 1e-9)
    assert.ok(demand(a, 1).why.some(w => w.startsWith('T1 holds him on 3 of 3 teams (+4%)')))
    assert.equal(buyersFor(a, [1, 2, 3], demand)[0].rid, 1)
    const capped = demandModel({ assets: [], teams, phase: 'inSeason', starterLine: {}, teamCount: 3, scout: () => [{ x: 1.5, text: 'x' }] })
    assert.equal(capped(a, 1).mult, 1.2)
  })

  it('pitches the offer on the table', () => {
    const texts = (give: any[], get: any[]) => pitch(d, { give, get }).map(p => `${p.tone}: ${p.text}`)
    const want = texts([pickAsset], [asset('a')])
    assert.ok(want.some(t => /^warn: Alpha Wideout is one of their guys/.test(t)))
    assert.ok(want.some(t => /^good: They gain picks/.test(t)))
    assert.ok(texts([asset('d')], [asset('c')]).some(t => /^warn: They have traded Delta End away/.test(t)))
    assert.ok(texts([asset('b')], [asset('c')]).some(t => /^good: Bravo Back is one of their guys/.test(t)))
    // With nothing on the table it is how they trade in general.
    assert.ok(texts([], []).some(t => /^note: /.test(t)))
  })
})

describe('radar', async () => {
  const { buildRadar, radarAlerts, radarInbox } = await import('../src/scout/radar.ts')
  const { slimMarketTrades } = await import('../src/marketTrades.ts')
  const NOW = Date.UTC(2026, 9, 10)
  const DAY = 24 * HOUR
  const at = (daysAgo: number) => ({ created: NOW - daysAgo * DAY - HOUR, updated: NOW - daysAgo * DAY })
  const dossierOf = (blobs: LeagueBlob[]) => buildDossier({ userId: ME, events: events(blobs), meta, seasons: ['2026'], failed: 0, asOf: 'now', now: NOW })
  const add = (id: string, daysAgo: number): SlimTx => ({ ...trade({ ...at(daysAgo) }), type: 'free_agent', adds: { [id]: 1 }, rosters: [1] })

  it('flags a buyer for a player you hold and a seller of one they hold here, from other leagues only', () => {
    const d = dossierOf([
      blob('other', { tx: [trade({ ...at(2), adds: { a: 1, d: 2 }, drops: { a: 2, d: 1 } }), trade({ ...at(20), adds: { b: 1 }, drops: { b: 2 } })] }),
      blob('here', { tx: [trade({ ...at(1), adds: { c: 1 }, drops: { c: 2 } })] }),
    ])
    const items = buildRadar({ leagueId: 'here', managers: [{ rid: 4, name: 'Sam', dossier: d }], myPlayers: new Set(['a', 'b', 'c']), holder: new Map([['a', 9], ['d', 4]]), now: NOW })
    // a: bought two days ago elsewhere. d: sold then, and Sam has him here. b: too old. c: this league.
    assert.deepEqual(items.map(i => [i.kind, i.player.name]), [['bought', 'Alpha Wideout'], ['sold', 'Delta End']])
    assert.match(items[0].title, /Sam just traded for Alpha Wideout elsewhere/)
    assert.match(items[0].detail, /2 days ago, in a 10-team superflex league\. You have him here: Sam is a buyer$/)
    assert.deepEqual(radarAlerts(items, 'here').map(a => a.title), ['A buyer for Alpha Wideout'])
    assert.deepEqual(radarInbox(items).map(i => [i.tone, i.cta, i.action.kind]), [['note', 'Shop him', 'player'], ['note', 'Trade for him', 'player']])
  })

  it('wants two league-mates on a free agent before saying so, and only while he is unrostered here', () => {
    const one = dossierOf([blob('x', { tx: [add('a', 1), add('k', 1)] })])
    const two = dossierOf([blob('y', { tx: [add('a', 2), add('b', 9)] })])
    const managers = [{ rid: 4, name: 'Sam', dossier: one }, { rid: 5, name: 'Pat', dossier: two }]
    const items = buildRadar({ leagueId: 'here', managers, myPlayers: new Set(), holder: new Map(), now: NOW })
    assert.deepEqual(items.map(i => [i.kind, i.player.name, i.rids]), [['added', 'Alpha Wideout', [4, 5]]])
    assert.match(items[0].detail, /Sam, Pat, most recently yesterday\. He is unrostered here$/)
    assert.equal(buildRadar({ leagueId: 'here', managers, myPlayers: new Set(), holder: new Map([['a', 7]]), now: NOW }).length, 0)
    assert.equal(buildRadar({ leagueId: 'here', managers: managers.slice(0, 1), myPlayers: new Set(), holder: new Map(), now: NOW }).length, 0)
  })

  it('reads a player’s FantasyCalc trades, newest first, and his value history', async () => {
    const { valueHistory } = await import('../src/marketTrades.ts')
    const payload = {
      historicalValues: [{ date: '01/02/2026', value: 3600 }, { date: '01/01/2026', value: 3656 }],
      impliedValues: [
        { date: '11/30/2026', value: 4057.4, side1: 'Him', side2: '2027 Pick 1.08, 2027 Pick 2.12' },
        { date: '12/02/2026', value: 3900, side1: 'Him, Other', side2: 'Back' },
        { date: '12/01/2026', value: 0, side1: 'Him', side2: '' },
      ],
    }
    assert.deepEqual(slimMarketTrades(payload), [
      { date: '2026-12-02', with: ['Him', 'Other'], for: ['Back'], implied: 3900 },
      { date: '2026-11-30', with: ['Him'], for: ['2027 Pick 1.08', '2027 Pick 2.12'], implied: 4057 },
    ])
    assert.deepEqual(valueHistory(payload), [{ date: '2026-01-01', value: 3656 }, { date: '2026-01-02', value: 3600 }])
    assert.deepEqual(slimMarketTrades(null), [])
  })
})

describe('prices', async () => {
  const { priceTrade, priceRead, historyLookup, tradesToPrice, priceKey, PRICE_GAMMA } = await import('../src/scout/prices.ts')
  const { eff } = await import('../src/tradeMath.ts')
  const { scoutLean, pitch } = await import('../src/scout/lean.ts')
  const { scoutView } = await import('../src/scout/view.ts')
  const day = (d: number) => ({ created: Date.UTC(2026, 5, d) - HOUR, updated: Date.UTC(2026, 5, d) })
  // a is worth 6,000 until June 10 and 3,000 after; b 3,000; c 2,000; the 2027 1st 3,000.
  const values: Record<string, (d: string) => number | null> = {
    a: historyLookup([{ date: '2026-06-10', value: 3000 }, { date: '2026-01-01', value: 6000 }]),
    b: () => 3000,
    c: () => 2000,
    FP_2027_1: () => 3000,
  }
  const valueAt = (key: string, d: string) => (key === 'k' ? 0 : values[key]?.(d) ?? null)

  it('looks a value up as of the day, not as of today', () => {
    assert.equal(values.a('2026-06-09'), 6000)
    assert.equal(values.a('2026-06-10'), 3000)
    assert.equal(historyLookup([{ date: '2026-03-01', value: 5 }])('2026-02-28'), null)
  })

  it('prices each side in effective value on the day, and leaves a trade with an unknown asset out', () => {
    const [t] = events([blob('1', { tx: [trade({ ...day(5), adds: { a: 1, b: 2, c: 2 }, drops: { a: 2, b: 1, c: 1 } })] })]).trades
    const p = priceTrade(t, valueAt)!
    // One 6,000 player for a 3,000 and a 2,000: well ahead, since a star beats a bundle.
    assert.equal(Math.round(p.got), Math.round(eff(6000, PRICE_GAMMA)))
    assert.equal(Math.round(p.gave), Math.round(eff(3000, PRICE_GAMMA) + eff(2000, PRICE_GAMMA)))
    assert.ok(p.edge > 0.3)
    const [later] = events([blob('1', { tx: [trade({ ...day(20), adds: { a: 1, b: 2, c: 2 }, drops: { a: 2, b: 1, c: 1 } })] })]).trades
    assert.ok(priceTrade(later, valueAt)!.edge < 0)
    const [unknown] = events([blob('1', { tx: [trade({ ...day(5), adds: { a: 1, d: 2 }, drops: { a: 2, d: 1 } })] })]).trades
    assert.equal(priceTrade(unknown, valueAt), null)
    const [dump] = events([blob('1', { tx: [trade({ ...day(5), adds: { a: 1, k: 2 }, drops: { a: 2, k: 1 } })] })]).trades
    assert.equal(priceTrade(dump, valueAt), null)
    assert.equal(priceKey({ kind: 'pick', season: '2027', round: 1, yearsOut: 1 }), 'FP_2027_1')
  })

  it('only prices this year’s dynasty trades with something on both sides', () => {
    const ev = events([
      blob('1', { tx: [trade({ ...day(5), adds: { a: 1, b: 2 }, drops: { a: 2, b: 1 } }), trade({ created: Date.UTC(2025, 5, 1), updated: Date.UTC(2025, 5, 2), adds: { a: 1, b: 2 }, drops: { a: 2, b: 1 } })] }),
      blob('2', { dynasty: false, tx: [trade({ ...day(6), adds: { a: 1, b: 2 }, drops: { a: 2, b: 1 } })] }),
    ])
    assert.equal(tradesToPrice(ev.trades, '2026').length, 1)
  })

  // Eight trades this year: a (one of their guys) bought each time for more than he was worth then, all of them behind.
  const overpay = (d: number) => trade({ ...day(d), creator: 'u2', adds: { a: 1, b: 2, c: 2 }, drops: { a: 2, b: 1, c: 1 }, picks: [{ season: '2027', round: 1, orig: 1, to: 2, from: 1 }] })
  const d = buildDossier({
    userId: ME,
    events: events([blob('1', { mine: ['a'], tx: [overpay(20), overpay(21)] }), blob('2', { mine: ['a'], tx: [overpay(22), overpay(23)] }), blob('3', { mine: ['a'], tx: [overpay(24), overpay(25), overpay(26), overpay(27)] })]),
    meta,
    seasons: ['2026'],
    failed: 0,
    asOf: 'now',
    now: Date.UTC(2026, 9, 1),
    valueAt: (key, dd) => valueAt(key, dd),
  })

  it('reads how they do against the market, and what their guys cost them', () => {
    const p = d.prices!
    assert.equal(p.sample.n, 8)
    assert.equal(p.losePct, 1)
    assert.equal(p.winPct, 0)
    assert.ok(p.medianEdge < -0.3)
    assert.equal(p.guyPremium!.n, 8)
    assert.equal(priceRead([], [], []), null)
    const tiles = scoutView(d).prices
    assert.deepEqual(tiles.map(t => t.k), ['Came out ahead', 'Came out behind', 'Typical edge', 'From the market', 'For their guys'])
    assert.equal(tiles[1].v, '100%')
  })

  it('sizes the lean for their guys by what they actually paid, within limits, and says so in the pitch', () => {
    const [part] = scoutLean(d)({ id: 'a', kind: 'player', name: 'Alpha Wideout', pos: 'WR', team: 'GB', age: 23, owner: 2, sheet: 1, val: 1, market: 1 } as any, 'Sam')
    assert.equal(part.x, 1.12)
    assert.match(part.text, /has paid \d+% over the market for their guys/)
    assert.ok(pitch(d, { give: [], get: [] }).some(x => x.tone === 'good' && /Gave up market value in 100%/.test(x.text)))
  })

  it('has no price read without prices', () => {
    assert.equal(buildDossier({ userId: ME, events: events([blob('1')]), meta, seasons: ['2026'], failed: 0, asOf: 'now' }).prices, null)
  })
})

describe('backtest', async () => {
  const { backtest } = await import('../src/scout/backtest.ts')
  const NOW = Date.UTC(2026, 9, 30)
  const DAY = 24 * HOUR
  const when = (daysAgo: number) => ({ created: NOW - daysAgo * DAY - HOUR, updated: NOW - daysAgo * DAY })
  const buy = (id: string, daysAgo: number, o: Partial<SlimTx> = {}) => trade({ ...when(daysAgo), adds: { [id]: 1 }, drops: {}, picks: [{ season: '2027', round: 3, orig: 1, to: 2, from: 1 }], ...o })
  const dossierOf = (blobs: LeagueBlob[]) => buildDossier({ userId: ME, events: events(blobs), meta, seasons: ['2026'], failed: 0, asOf: 'now', now: NOW })
  // Sam chased a in two leagues long ago; Pat chased b. Then, inside the hidden window, each bought their own again, many times.
  const chaser = (id: string) => dossierOf([blob('1', { tx: [buy(id, 300), ...Array.from({ length: 12 }, (_, i) => buy(id, 10 + i))] }), blob('2', { tx: [buy(id, 200)] })])

  it('scores a read on trades it never saw, against another manager’s list', () => {
    const b = backtest([chaser('a'), chaser('b')], { now: NOW })
    assert.equal(b.trades, 24)
    assert.equal(b.managers, 2)
    const guys = b.checks.find(c => c.key === 'guys')!
    assert.equal(guys.n, 24)
    assert.equal(guys.rate, 1)
    assert.equal(guys.baseline, 0)
    assert.equal(guys.verdict, 'holds')
  })

  it('does not let the hidden trades into the read', () => {
    // Bought only inside the hidden window: nothing to go on beforehand, so no list and nothing scored.
    const fresh = (id: string) => dossierOf([blob('1', { tx: Array.from({ length: 12 }, (_, i) => buy(id, 10 + i)) }), blob('2', { tx: [buy(id, 20)] })])
    const guys = backtest([fresh('a'), fresh('b')], { now: NOW }).checks.find(c => c.key === 'guys')!
    assert.equal(guys.n, 0)
    assert.equal(guys.verdict, 'too few')
  })

  it('says a habit fails when the flagged managers do it no more than the rest', () => {
    // Both give picks in every hidden trade; only one gained picks beforehand.
    const gainer = (daysAgo: number) => trade({ ...when(daysAgo), adds: { a: 2 }, drops: { a: 1 }, picks: [{ season: '2027', round: 1, orig: 2, to: 1, from: 2 }] })
    const flagged = dossierOf([blob('1', { tx: [...Array.from({ length: 6 }, (_, i) => gainer(200 + i)), ...Array.from({ length: 25 }, (_, i) => buy('b', 5 + i))] })])
    const rest = dossierOf([blob('1', { tx: [...Array.from({ length: 6 }, (_, i) => buy('c', 200 + i)), ...Array.from({ length: 25 }, (_, i) => buy('b', 5 + i))] })])
    const picks = backtest([flagged, rest], { now: NOW }).checks.find(c => c.key === 'picks')!
    assert.equal(picks.n, 25)
    assert.equal(picks.verdict, 'fails')
    assert.equal(backtest([], { now: NOW }).checks.every(c => c.verdict === 'too few'), true)
  })
})

describe('waiver and draft habits', async () => {
  const { bidGuide, draftRead, faabRead } = await import('../src/scout/habits.ts')
  const { scoutView } = await import('../src/scout/view.ts')
  const claim = (id: string, bid: number, won = true, daysAgo = 5): SlimTx => ({ ...trade({ created: NOW_H - daysAgo * 24 * HOUR, updated: NOW_H - daysAgo * 24 * HOUR }), type: 'waiver', status: won ? 'complete' : 'failed', adds: { [id]: 1 }, rosters: [1], bid })
  const NOW_H = Date.UTC(2026, 9, 30)

  it('reads bids won and lost as shares of the budget, leaving throwaways out of the typical bid', () => {
    // A $200 league: RB bids of 10, 20, 30 (one lost), a WR at 4, and two $1 throwaways.
    const tx = [claim('b', 20), claim('b', 40, false), claim('b', 60), claim('a', 8), claim('c', 1), claim('d', 1)]
    const ev = events([blob('1', { faab: 200, tx }), blob('2', { faab: null, tx: [claim('b', 99)] })])
    assert.equal(ev.claims.length, 6)
    const f = faabRead(ev.claims, meta)!
    assert.equal(f.sample.n, 6)
    assert.equal(f.medianPct, 0.2)
    assert.equal(f.highPct, 0.3)
    assert.equal(Math.round(f.winPct * 6), 5)
    assert.equal(Math.round(f.tokenPct * 6), 2)
    assert.deepEqual(f.byPos.RB, { n: 3, median: 0.2, high: 0.3 })
    assert.equal(f.byPos.WR, undefined)
    assert.equal(faabRead(ev.claims.slice(0, 4), meta), null)
  })

  it('turns league-mates’ habits into dollars in this league', () => {
    const f = (median: number, high: number, rb?: [number, number]) => ({ sample: { level: 2, label: 'Fair', n: 20 }, medianPct: median, highPct: high, winPct: 0.5, tokenPct: 0, byPos: rb ? { RB: { n: 5, median: rb[0], high: rb[1] } } : {}, bids: [] }) as any
    const g = bidGuide([{ name: 'Sam', faab: f(0.05, 0.1, [0.2, 0.35]) }, { name: 'Pat', faab: f(0.08, 0.15) }, { name: 'New', faab: null }], 'RB', 100)!
    assert.equal(g.n, 2)
    assert.deepEqual([g.low, g.high], [8, 20])
    assert.deepEqual(g.top, { name: 'Sam', typical: 20, high: 35 })
    assert.match(g.lines[0], /2 league-mates typically bid \$8–\$20 on a RB/)
    assert.match(g.lines[1], /Sam bids most: usually \$20, and \$35 or more one time in five\. \$36 beats their usual high/)
    assert.equal(bidGuide([{ name: 'New', faab: null }], 'RB', 100), null)
  })

  it('reads rookie picks against the drafts they were in, and names the latest class', () => {
    const pick = (no: number, by: string, pid: string) => ({ no, round: 1, by, pid })
    // Two drafts in 2026 (took a both times, and c), one in 2025 (took a). The room took RBs and TEs.
    const d26 = (id: string) => ({ id, season: '2026', rounds: 4, picks: [pick(1, ME, 'a'), pick(2, 'u2', 'b'), pick(3, 'u3', 'd'), pick(4, 'u2', 'b')] })
    const ev = events([
      blob('1', { drafts: [d26('d1')] }),
      blob('2', { drafts: [{ ...d26('d2'), picks: [...d26('d2').picks, pick(5, ME, 'c')] }] }),
      blob('3', { season: '2025', drafts: [{ id: 'd3', season: '2025', rounds: 4, picks: [pick(1, ME, 'a'), pick(2, 'u2', 'b')] }] }),
      blob('4', { drafts: [{ id: 'd4', season: '2026', rounds: 4, picks: [pick(1, 'u2', 'b')] }] }),
    ])
    assert.equal(ev.picks.length, 4)
    const r = draftRead(ev.picks, ev.draftBase, meta)!
    assert.equal(r.sample.n, 4)
    assert.deepEqual(r.leans[0], { pos: 'WR', lean: 1, mine: 0.75, base: 3 / 11 })
    assert.equal(r.latest!.season, '2026')
    assert.deepEqual(r.latest!.picks.map(p => [p.name, p.times]), [['Alpha Wideout', 2], ['Charlie Passer', 1]])
    assert.equal(draftRead(ev.picks.slice(0, 3), ev.draftBase, meta), null)
  })

  it('shows on the dossier and its view', () => {
    const tx = Array.from({ length: 6 }, () => claim('b', 30))
    const d = buildDossier({ userId: ME, events: events([blob('1', { faab: 100, tx })]), meta, seasons: ['2026'], failed: 0, asOf: 'now' })
    assert.equal(d.faab!.medianPct, 0.3)
    assert.equal(d.draft, null)
    const v = scoutView(d)
    assert.deepEqual(v.waivers.map(t => [t.k, t.v]), [['Typical bid', '30%'], ['A high bid', '30%'], ['Claims won', '100%']])
    assert.deepEqual(v.draft, [])
  })
})

describe('scout crawl, drafts and older records', () => {
  it('reads a dynasty league’s finished rookie drafts once, skips startups, and re-reads a record saved before drafts were kept', async () => {
    const store = new Map<string, unknown>()
    const calls: string[] = []
    const host: ScoutHost = {
      async get(path) {
        calls.push(path)
        if (path.startsWith('/user/')) return (path.endsWith('/2026') ? [{ league_id: 'D', season: '2026', status: 'in_season', settings: { type: 2, waiver_type: 2, waiver_budget: 200 } }] : []) as any
        if (path.endsWith('/rosters')) return [{ roster_id: 1, owner_id: ME, players: [] }] as any
        if (path.endsWith('/drafts')) return [{ draft_id: 'rook', season: '2026', status: 'complete', settings: { rounds: 4 } }, { draft_id: 'start', season: '2026', status: 'complete', settings: { rounds: 26 } }] as any
        if (path === '/draft/rook/picks') return [{ pick_no: 1, round: 1, picked_by: ME, player_id: 'a' }] as any
        return [] as any
      },
      read: async key => (store.get(key) as any) ?? null,
      write: async (key, value) => void store.set(key, value),
      now: () => Date.parse('2026-12-01T00:00:00Z'),
    }
    const opts = { season: '2026', week: 2, seasonsBack: 0, limit: createLimiter(1000, 6) }
    const [b] = (await crawlManager(host, ME, opts)).blobs
    assert.equal(b.league.faab, 200)
    assert.deepEqual(b.drafts, [{ id: 'rook', season: '2026', rounds: 4, picks: [{ no: 1, round: 1, by: ME, pid: 'a' }] }])
    assert.equal(calls.includes('/draft/start/picks'), false)
    // Forced again: the drafts are settled, so only rosters and weeks are asked for.
    calls.length = 0
    await crawlManager(host, ME, { ...opts, force: true })
    assert.equal(calls.some(c => c.includes('draft')), false)
    // A record from before drafts were kept is read again in full.
    const key = [...store.keys()].find(k => k.startsWith('scout_lg_'))!
    store.set(key, { ...(store.get(key) as object), v: 1, final: true })
    calls.length = 0
    await crawlManager(host, ME, opts)
    assert.ok(calls.includes('/league/D/drafts'))
  })
})
