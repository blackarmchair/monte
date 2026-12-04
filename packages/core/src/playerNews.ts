// A player's recent news, from the feed behind Sleeper's own player cards: blurbs Sleeper collects
// from RotoWire, FantasyPros, RotoBaller and the like, each a headline, what happened, and often a
// fantasy read. The query is public (no session).
// Source: github.com/Filip-Kin/sleeper-graphql (schema.graphql: get_player_news).

export type NewsItem = {
  /** stable within a player's feed */
  id: string
  title: string
  /** what happened */
  body: string
  /** the outlet's fantasy read; '' when it gave none */
  analysis: string
  /** who wrote it, for display: "RotoWire" */
  source: string
  /** the full story; null when the feed has no link */
  url: string | null
  /** epoch ms */
  published: number
}

export const playerNewsQuery = (playerId: string, limit = 25) => ({
  operationName: 'get_player_news',
  variables: {},
  query: `query get_player_news { get_player_news(sport: "nfl", player_id: ${JSON.stringify(playerId)}, limit: ${limit}) { metadata player_id published source source_key sport } }`,
})

const SOURCES: Record<string, string> = {
  rotowire: 'RotoWire',
  fantasy_pros: 'FantasyPros',
  rotoballer: 'RotoBaller',
  sleeper: 'Sleeper',
  twitter: 'X',
  espn: 'ESPN',
  nfl: 'NFL',
}
const sourceLabel = (s: string) => SOURCES[s] ?? s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')

/** The feed's rows as news items, newest first; rows with nothing to read are dropped. */
export function slimNews(raw: unknown): NewsItem[] {
  if (!Array.isArray(raw)) return []
  const out: NewsItem[] = []
  const seen = new Set<string>()
  for (const r of raw) {
    const m = r?.metadata ?? {}
    const title = text(m.title)
    const body = text(m.description)
    if (!title && !body) continue
    const source = text(r.source)
    const id = `${source}:${text(r.source_key) || r.published}`
    if (seen.has(id)) continue
    seen.add(id)
    const url = text(m.url)
    out.push({
      id,
      title: title || body,
      body: title ? body : '',
      analysis: text(m.analysis),
      source: source ? sourceLabel(source) : '',
      url: /^https?:\/\//i.test(url) ? url : null,
      published: Number(r.published) || 0,
    })
  }
  return out.sort((a, b) => b.published - a.published)
}

/** "12m ago", "5h ago", "3d ago", then the date. */
export function newsAge(published: number, now = Date.now()): string {
  const min = Math.max(0, Math.floor((now - published) / 60000))
  if (min < 1) return 'just now'
  if (min < 60) return `${min}m ago`
  if (min < 24 * 60) return `${Math.floor(min / 60)}h ago`
  if (min < 7 * 24 * 60) return `${Math.floor(min / 1440)}d ago`
  const d = new Date(published)
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
}
