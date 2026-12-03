// Scouting's backtest on live data: every manager in one league, their last 90 days of trades
// hidden, each read scored on them. Uses (and fills) a cache folder, e.g. the app's own.
// node --no-warnings --experimental-strip-types --import ./scripts/ts-resolve.mjs scripts/scout-backtest.mts <leagueId> <cacheDir> [hiddenDays]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createMonteService, DEFAULT_SETTINGS } from '../packages/core/src/service.ts'
import { backtest } from '../packages/core/src/scout/backtest.ts'

const [leagueId, cacheDir, hidden = '90'] = process.argv.slice(2)
mkdirSync(cacheDir, { recursive: true })
const service = createMonteService({
  settings: async () => DEFAULT_SETTINGS,
  cacheRead: async key => (existsSync(join(cacheDir, key)) ? readFileSync(join(cacheDir, key), 'utf8') : null),
  cacheWrite: async (key, data) => writeFileSync(join(cacheDir, key), data),
  loadBook: async () => {
    throw new Error('no sheet')
  },
  runEngine: async () => {
    throw new Error('no engine')
  },
})
const rosters: any[] = await (await fetch(`https://api.sleeper.app/v1/league/${leagueId}/rosters`)).json()
const dossiers = []
for (const r of rosters) {
  if (!r.owner_id) continue
  try {
    const d = await service.scout(r.owner_id)
    dossiers.push(d)
    console.log(`roster ${String(r.roster_id).padStart(2)}: ${String(d.counts.trades).padStart(4)} trades, ${d.prices ? `${d.prices.sample.n} priced` : 'none priced'}, ${d.faab ? `${d.faab.sample.n} bids (typical ${Math.round(d.faab.medianPct * 100)}%, high ${Math.round(d.faab.highPct * 100)}%)` : 'no bids'}, ${d.draft ? `${d.draft.sample.n} rookie picks${d.draft.leans.map(l => ` ${l.lean > 0 ? '+' : '-'}${l.pos}`).join('')}` : 'no rookie picks'}`)
  } catch (e) {
    console.log(`roster ${r.roster_id}: failed (${e instanceof Error ? e.message : e})`)
  }
}
for (const days of hidden.split(',').map(Number)) {
  const b = backtest(dossiers, { hiddenDays: days })
  console.log(`\n=== last ${b.hiddenDays} days hidden: ${b.trades} trades by ${b.managers} managers`)
  for (const c of b.checks) console.log(`${c.verdict.toUpperCase().padEnd(8)} ${c.title} (n=${c.n})\n         ${c.result}`)
}
