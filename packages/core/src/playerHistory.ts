// A player's history in one league: the draft that brought him in, then every trade, claim, add and
// drop that moved him, newest first, back through the league's earlier seasons. Built from Sleeper's
// public transactions and draft picks, a season at a time (a league gets a new id each season, and
// roster slots can change hands between them, so each season names its own teams).

export type PlayerEvent = {
  id: string
  /** ms since epoch; 0 when Sleeper gave no time */
  at: number
  season: string
  kind: 'draft' | 'trade' | 'waiver' | 'free_agent' | 'commissioner'
  /** the roster that got him, with its name that season; null when he was only dropped */
  to: { rosterId: number; name: string } | null
  /** the roster that let him go; null when he came from the pool or the draft */
  from: { rosterId: number; name: string } | null
  /** the winning FAAB bid on a waiver claim; null otherwise, and in a league with no budget */
  bid: number | null
  /** a draft pick as "1.05" */
  pick: string | null
  /** a trade: what the team that let him go got back. An add: who was dropped for him. A drop: who was added in his place. */
  other: string[]
}

/** One season of a league, as Sleeper serves it. */
export type SeasonLog = {
  season: string
  /** every week's transactions */
  transactions: any[]
  /** each draft's picks, with the draft's start time (ms) */
  drafts: Array<{ startedAt: number; picks: any[] }>
  /** roster id -> the team's name that season */
  teamNames: Record<number, string>
  /** this league uses a FAAB budget */
  faab: boolean
}

const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th']
const nameOf = (id: string, meta: Record<string, any>) => {
  const p = meta[id]
  return p ? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || id : id
}
const pad2 = (n: number) => String(n).padStart(2, '0')

/** Everything that moved `playerId` in these seasons, newest first. */
export function playerHistory(playerId: string, seasons: SeasonLog[], meta: Record<string, any>): PlayerEvent[] {
  const out: PlayerEvent[] = []
  for (const s of seasons) {
    const team = (rid: unknown) => (rid == null ? null : { rosterId: Number(rid), name: s.teamNames[Number(rid)] ?? `Roster ${Number(rid)}` })
    const teams = Math.max(1, Object.keys(s.teamNames).length)
    for (const d of s.drafts)
      for (const p of d.picks)
        if (String(p?.player_id) === playerId && p.roster_id != null)
          out.push({
            id: `draft:${s.season}:${p.pick_no}`,
            at: d.startedAt,
            season: s.season,
            kind: 'draft',
            to: team(p.roster_id),
            from: null,
            bid: null,
            pick: `${p.round}.${pad2(Number(p.draft_slot) || ((Number(p.pick_no) - 1) % teams) + 1)}`,
            other: [],
          })
    for (const t of s.transactions) {
      if (t?.status !== 'complete') continue
      const adds = (t.adds ?? {}) as Record<string, number>
      const drops = (t.drops ?? {}) as Record<string, number>
      const to = adds[playerId]
      const from = drops[playerId]
      if (to == null && from == null) continue
      const kind: PlayerEvent['kind'] = t.type === 'trade' ? 'trade' : t.type === 'waiver' ? 'waiver' : t.type === 'commissioner' ? 'commissioner' : 'free_agent'
      const names = (m: Record<string, number>, rid: number | undefined) => Object.entries(m).filter(([id, r]) => id !== playerId && (rid == null || r === rid)).map(([id]) => nameOf(id, meta))
      let other: string[]
      if (kind === 'trade') {
        // What the team that let him go got back: players, picks and FAAB.
        const picks = ((t.draft_picks ?? []) as any[]).filter(p => from != null && Number(p.owner_id) === from).map(p => `${p.season} ${ORD[Number(p.round)] ?? `R${p.round}`}`)
        const cash = ((t.waiver_budget ?? []) as any[]).filter(w => from != null && Number(w.receiver) === from && Number(w.amount) > 0).map(w => `$${w.amount} FAAB`)
        other = [...(from == null ? [] : names(adds, from)), ...picks, ...cash]
      } else other = to != null ? names(drops, to) : names(adds, from)
      out.push({
        id: String(t.transaction_id),
        at: Number(t.status_updated ?? t.created ?? 0),
        season: s.season,
        kind,
        to: team(to),
        from: team(from),
        bid: kind === 'waiver' && to != null && s.faab ? Number(t.settings?.waiver_bid ?? 0) : null,
        pick: null,
        other,
      })
    }
  }
  return out.sort((a, b) => b.at - a.at || Number(b.season) - Number(a.season))
}

/** "Traded to Alpha", "Claimed by Alpha", "Dropped by Beta", "Drafted 1.05 by Alpha". */
export function eventTitle(e: PlayerEvent, teamName: (t: { rosterId: number; name: string }) => string = t => t.name): string {
  const to = e.to ? teamName(e.to) : ''
  const from = e.from ? teamName(e.from) : ''
  if (e.kind === 'draft') return `Drafted ${e.pick ?? ''} by ${to}`.replace('  ', ' ')
  if (e.kind === 'trade') return e.to ? `Traded to ${to}` : `Traded away by ${from}`
  if (!e.to) return `Dropped by ${from}`
  return e.kind === 'waiver' ? `Claimed by ${to}` : e.kind === 'commissioner' ? `Moved to ${to} by the commissioner` : `Added by ${to}`
}

/** The line under the title: where he came from and what went the other way. */
export function eventDetail(e: PlayerEvent, teamName: (t: { rosterId: number; name: string }) => string = t => t.name): string {
  const parts: string[] = []
  if (e.kind === 'trade') {
    if (e.to && e.from) parts.push(`from ${teamName(e.from)}`)
    if (e.other.length) parts.push(`for ${e.other.join(' + ')}`)
  } else if (e.kind !== 'draft') {
    if (e.bid != null) parts.push(`$${e.bid} bid`)
    if (e.other.length) parts.push(e.to ? `dropping ${e.other.join(' + ')}` : `to add ${e.other.join(' + ')}`)
  }
  return parts.join(' · ')
}
