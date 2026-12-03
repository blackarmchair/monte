// Scouting against live Sleeper: reads one manager's leagues and prints their dossier.
// node --no-warnings --experimental-strip-types --import ./scripts/ts-resolve.mjs scripts/scout-probe.mts <userId> <players_nfl.json> <cacheDir> [seasonsBack]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crawlManager, createLimiter, type ScoutHost } from '../packages/core/src/scout/crawl.ts'
import { buildEvents } from '../packages/core/src/scout/events.ts'
import { assetLabel, buildDossier, busyHours, leagueLine, sampleDots } from '../packages/core/src/scout/dossier.ts'

const [userId, playersPath, cacheDir, back = '2'] = process.argv.slice(2)
mkdirSync(cacheDir, { recursive: true })
const raw = JSON.parse(readFileSync(playersPath, 'utf8'))
const meta = raw.players ?? raw
let calls = 0
const host: ScoutHost = {
  async get(path) {
    calls++
    const res = await fetch(`https://api.sleeper.app/v1${path}`)
    if (!res.ok) throw new Error(`${path} ${res.status}`)
    return res.json()
  },
  async read(key) {
    const f = join(cacheDir, key)
    return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
  },
  async write(key, value) {
    writeFileSync(join(cacheDir, key), JSON.stringify(value))
  },
  now: () => Date.now(),
}
const state: any = await (await fetch('https://api.sleeper.app/v1/state/nfl')).json()
const season = String(state.league_season || state.season)
const started = Date.now()
const crawl = await crawlManager(host, userId, { season, week: Number(state.display_week || state.week) || 1, seasonsBack: Number(back), limit: createLimiter() })
const d = buildDossier({ userId, events: buildEvents(userId, crawl.blobs, meta, season), meta, seasons: crawl.seasons, failed: crawl.failed, asOf: new Date().toISOString() })
console.log(`${calls} calls in ${((Date.now() - started) / 1000).toFixed(1)}s · ${crawl.blobs.length} league-seasons · ${crawl.failed} failed`)
console.log(`\n[${d.archetype.label}] ${d.archetype.why}\n${d.headline}`)
console.log('\ncounts', d.counts, 'coOwned', d.coOwned)
console.log('table', sampleDots(d.table.sample), { proposed: d.table.proposedPct, counter: d.table.counterPct, answerHours: d.table.answerHours }, 'busy', busyHours(d.trades))
console.log('shape', sampleDots(d.shape.sample), { consolidate: d.shape.consolidatePct, spread: d.shape.spreadPct, picksNet: d.shape.picksNet, firstsNet: d.shape.firstsNet, ageDelta: d.shape.ageDelta, posNet: d.shape.posNet })
console.log('activity', d.activity.tradesPerLeagueSeason.toFixed(2), 'per league-season; last move', d.activity.lastMoveAt && new Date(d.activity.lastMoveAt).toISOString().slice(0, 10))
console.log('posture', d.posture.contend, 'contend', d.posture.middle, 'middle', d.posture.rebuild, 'rebuild')
console.log('\nguys')
for (const g of d.guys) console.log(`  ${g.name.padEnd(24)} ${g.pos} held ${g.held}/${g.of} tradedFor ${g.tradedFor}`)
console.log('fades')
for (const f of d.fades) console.log(`  ${f.name.padEnd(24)} ${f.pos} sold in ${f.sold}, held ${f.held}`)
console.log('types')
for (const t of d.types) console.log(`  ${t.title}: ${t.detail}`)
console.log('\nlatest trades')
for (const t of d.trades.slice(0, 5))
  console.log(`  ${new Date(t.at).toISOString().slice(0, 10)} ${leagueLine(t.league, true)} ${t.proposed == null ? '?' : t.proposed ? 'sent' : 'answered'} lag ${t.lagHours}h\n    got ${t.got.map(assetLabel).join(', ') || '—'}\n    gave ${t.gave.map(assetLabel).join(', ') || '—'}`)
