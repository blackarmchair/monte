// The radar: what your league-mates just did in their OTHER leagues that bears on this one. Someone
// who traded for a player you hold is a buyer for yours; someone who traded away a player they also
// hold here may move him again; a free agent here whom several of them just picked up elsewhere is
// worth a look before your waivers run. Read from the dossiers already in hand, so it costs nothing.
import type { Alert } from '../alerts'
import type { InboxItem } from '../inbox'
import type { Dossier } from './dossier'
import type { LeagueRef } from './events'

export type RadarItem = {
  /** names the exact event, so it is shown and alerted once */
  key: string
  kind: 'bought' | 'sold' | 'added'
  at: number
  /** the league-mates behind it, as rosters in this league */
  rids: number[]
  player: { id: string; name: string; pos: string; team: string }
  title: string
  detail: string
}

const DAY_MS = 86_400_000
/** A trade elsewhere is news for a week; a pickup, until the next waiver run or so. */
export const RADAR_TRADE_DAYS = 7
export const RADAR_ADD_DAYS = 4
/** One league-mate adding a free agent elsewhere is noise; two is a signal. */
const ADD_MIN = 2
const RADAR_LIMIT = 6

const when = (at: number, now: number) => {
  const d = Math.floor((now - at) / DAY_MS)
  return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : `${d} days ago`
}
const format = (l: LeagueRef) => `${l.teams}-team ${l.superflex ? 'superflex' : '1QB'} league`

export function buildRadar(o: {
  /** the open league: what happened in it isn't radar */
  leagueId: string
  managers: Array<{ rid: number; name: string; dossier: Dossier }>
  myPlayers: Set<string>
  /** who holds each rostered player in this league */
  holder: Map<string, number>
  now?: number
}): RadarItem[] {
  const now = o.now ?? Date.now()
  const out: RadarItem[] = []
  const adds = new Map<string, { player: RadarItem['player']; rids: Set<number>; names: string[]; at: number }>()
  for (const m of o.managers) {
    for (const t of m.dossier.trades) {
      if (now - t.at > RADAR_TRADE_DAYS * DAY_MS) break // newest first
      if (!t.league.dynasty || t.league.id === o.leagueId || t.at > now) continue
      for (const a of t.got)
        if (a.kind === 'player' && o.myPlayers.has(a.id))
          out.push({
            key: `radar:bought:${t.id}:${a.id}`,
            kind: 'bought',
            at: t.at,
            rids: [m.rid],
            player: { id: a.id, name: a.name, pos: a.pos, team: a.team },
            title: `${m.name} just traded for ${a.name} elsewhere`,
            detail: `${when(t.at, now)}, in a ${format(t.league)}. You have him here: ${m.name} is a buyer`,
          })
      for (const a of t.gave)
        if (a.kind === 'player' && o.holder.get(a.id) === m.rid)
          out.push({
            key: `radar:sold:${t.id}:${a.id}`,
            kind: 'sold',
            at: t.at,
            rids: [m.rid],
            player: { id: a.id, name: a.name, pos: a.pos, team: a.team },
            title: `${m.name} just traded ${a.name} away elsewhere`,
            detail: `${when(t.at, now)}, in a ${format(t.league)}. They hold him here too, and may move him again`,
          })
    }
    for (const a of m.dossier.recentAdds ?? []) {
      if (now - a.at > RADAR_ADD_DAYS * DAY_MS || a.at > now || a.league.id === o.leagueId || o.holder.has(a.id)) continue
      const g = adds.get(a.id) ?? { player: { id: a.id, name: a.name, pos: a.pos, team: a.team }, rids: new Set<number>(), names: [], at: 0 }
      if (!g.rids.has(m.rid)) g.names.push(m.name)
      g.rids.add(m.rid)
      g.at = Math.max(g.at, a.at)
      adds.set(a.id, g)
    }
  }
  for (const [id, g] of adds)
    if (g.rids.size >= ADD_MIN)
      out.push({
        // One per player per pickup window, however many of them pile on.
        key: `radar:added:${id}:${Math.floor(g.at / (RADAR_ADD_DAYS * DAY_MS))}`,
        kind: 'added',
        at: g.at,
        rids: [...g.rids],
        player: g.player,
        title: `${g.rids.size} league-mates picked up ${g.player.name} elsewhere`,
        detail: `${g.names.slice(0, 3).join(', ')}${g.names.length > 3 ? ' and others' : ''}, most recently ${when(g.at, now).toLowerCase()}. He is unrostered here`,
      })
  const seen = new Set<string>()
  return out
    .sort((a, b) => b.at - a.at)
    .filter(i => !seen.has(i.key) && !!seen.add(i.key))
    .slice(0, RADAR_LIMIT)
}

/** Radar items as "This week" notes: each opens the player, where the trade and claim actions are. */
export const radarInbox = (items: RadarItem[]): InboxItem[] =>
  items.map(i => ({
    id: i.key,
    tone: 'note',
    title: i.title,
    detail: i.detail,
    action: { kind: 'player', id: i.player.id, name: i.player.name },
    face: { kind: 'player', id: i.player.id, name: i.player.name, team: i.player.team },
    cta: i.kind === 'bought' ? 'Shop him' : i.kind === 'sold' ? 'Trade for him' : 'Look at him',
  }))

/** The ones worth interrupting for: a league-mate just bought a player you hold. */
export const radarAlerts = (items: RadarItem[], leagueId: string): Alert[] =>
  items.filter(i => i.kind === 'bought').map(i => ({ key: i.key, leagueId, title: `A buyer for ${i.player.name}`, body: `${i.title}. ${i.detail}.` }))

/** The open league's radar, from whichever of its managers' dossiers are in. Names come from `context`, so Hide names holds. */
export function leagueRadar(
  context: { league: { league_id: string }; myRosterId: number | null; rosters: Array<{ roster_id: number; owner_id: string | null; display_name: string; players: string[] }> },
  scouts: Record<string, Dossier>,
  now?: number,
): RadarItem[] {
  const mine = context.rosters.find(r => r.roster_id === context.myRosterId)
  const managers = context.rosters.flatMap(r => (r !== mine && r.owner_id && scouts[r.owner_id] ? [{ rid: r.roster_id, name: r.display_name, dossier: scouts[r.owner_id] }] : []))
  if (!managers.length) return []
  const holder = new Map(context.rosters.flatMap(r => r.players.map(p => [p, r.roster_id] as [string, number])))
  return buildRadar({ leagueId: context.league.league_id, managers, myPlayers: new Set(mine?.players ?? []), holder, now })
}
