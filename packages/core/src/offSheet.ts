// Players the rankings sheet doesn't list. The Players screen is the sheet's board, so without
// these a player the sheet leaves off (a deep stash, a new signing, anyone below its last row)
// couldn't be found at all. Two kinds are added under the board: everyone rostered in this league
// who isn't on it, always; and, while searching, anyone else in Sleeper whose name matches.
import type { Asset } from './tradeMath'
import type { PlayerHit } from './types'

export type OffSheetRow = {
  id: string
  name: string
  pos: string
  team: string
  /** the roster holding him in this league; null for a free agent */
  owner: number | null
  injury: string
  age: number | null
  /** his trade asset when he is rostered here (valued by the market alone) */
  asset: Asset | null
}

/** A search shorter than this asks Sleeper for nothing (see service.searchPlayers). */
export const SEARCH_MIN = 2

export function offSheetRows(o: {
  /** Sleeper ids on the board being shown */
  onBoard: Set<string>
  /** this league's rostered players as trade assets */
  assets: Asset[]
  /** Sleeper's matches for the search, best first */
  hits: PlayerHit[]
  /** player id -> roster, for a hit who is rostered but not an asset */
  ownerOf: Map<string, number>
  pos: string
  who: 'all' | 'fa'
  q: string
}): OffSheetRow[] {
  const q = o.q.trim().toLowerCase()
  const keep = (x: { name: string; pos: string }, owner: number | null) => (o.pos === 'All' || x.pos === o.pos) && (o.who !== 'fa' || owner == null) && (!q || x.name.toLowerCase().includes(q))
  const out = new Map<string, OffSheetRow>()
  const rostered = o.assets
    .filter(a => a.kind === 'player' && a.owner > 0 && !o.onBoard.has(a.id) && keep(a, a.owner))
    // the market's order, since the sheet has none for them
    .sort((a, b) => (b.market ?? 0) - (a.market ?? 0) || a.name.localeCompare(b.name))
  for (const a of rostered) out.set(a.id, { id: a.id, name: a.name, pos: a.pos, team: a.team, owner: a.owner, injury: a.injury ?? '', age: a.age, asset: a })
  // The service matches loosely (no accents or suffixes), so its hits are kept as they come.
  if (q.length >= SEARCH_MIN)
    for (const h of o.hits) {
      const owner = o.ownerOf.get(h.id) ?? null
      if (out.has(h.id) || o.onBoard.has(h.id) || (o.pos !== 'All' && h.pos !== o.pos) || (o.who === 'fa' && owner != null)) continue
      out.set(h.id, { id: h.id, name: h.name, pos: h.pos, team: h.team, owner, injury: h.injury, age: null, asset: null })
    }
  return [...out.values()]
}
