// The trade being built, valued: shared by the Trade screen, the sidebar badge, and every "add to
// trade" elsewhere (Players, the Player page, League). Your side is the sheet (raw or within
// position), theirs the market blended by Market influence; picks are priced over the sim's slot
// odds. The phone's lib/trade.tsx is the same, minus Build's suggestions.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { sheetRankLabel, type Result, type TradeData } from '@shared/types'
import { mineOf, verdictText, type VerdictTone } from '@shared/tradeView'
import { evaluate, findPackages, pickValues, positionRatios, vacuum, type Asset, type Package, type Verdict, type VacuumVerdict } from '@shared/tradeMath'
import { projectedSlots } from '@shared/slots'
import type { TradeTx } from '@shared/leagueWeek'
import { offerSides, offerVerdictText, type OfferSides } from '@shared/offers'
import { buyersFor, avoid, buildIdeas, demandModel, findGives, giveWarnings, heldPick, shortlist, teamMode, type Ideas, type ScoutDemand, type Mode } from '@shared/strategy'
import { pitch as scoutPitch, scoutLean, type Pitch } from '@shared/scout/lean'
import { anonTrades } from './names'
import { EMPTY_TRADE, useApp } from './store'
import { kfmt, ORD } from './ui'

export const POS_GROUPS = ['QB', 'RB', 'WR', 'TE', 'Picks'] as const
/** How many of your assets the deal ideas shop one at a time. */
const SHOP_TOP = 8
/** How many options Build offers for an empty side, and from any one team when no partner is set. */
const SUGGEST = 5
const SUGGEST_PER_TEAM = 2
/** Market influence is saved this long after the slider stops. */
const SAVE_MS = 400

export type Deal = Package & { partner: number; give: Asset[] }
export { assetMeta, marketTag, mineOf, verdictText, type VerdictTone } from '@shared/tradeView'

type Trade = {
  res: Result<TradeData> | null
  d: TradeData | null
  /** a player's number as Settings › Player numbers says: his value (7.8k) or his place on the sheet (#17 · QB3); picks always value */
  num: (a: Asset, fmt?: (v: number) => string) => string
  load: () => void
  assets: Asset[]
  byId: Map<string, Asset>
  me: number | null
  mine: Asset[]
  teamName: (rid: number | null | undefined) => string
  give: Asset[]
  get: Asset[]
  partner: number | null
  count: number
  beta: number
  /** live re-blend; the saved setting follows, debounced */
  setBeta: (v: number) => void
  verdict: Verdict | null
  label: string
  tone: VerdictTone
  /** bodies you take on past a full roster */
  extra: number
  fitWarnings: string[]
  /** why the partner values this trade differently from the market (their team, their needs) */
  theirView: string[]
  /** how to put this offer to the partner, from scouting; null while their dossier isn't read yet */
  pitch: Pitch[] | null
  /** league-mates who pay over the market for this asset, the keenest first */
  buyers: (a: Asset) => Array<{ rid: number; name: string; mult: number; why: string[] }>
  groups: Array<{ g: string; before: number; after: number }>
  toggle: (id: string) => void
  remove: (id: string) => void
  clear: () => void
  /** the offer a send would replace; dropped if the partner changes */
  counter: { transactionId: string; leg: number } | null
  /** an open offer in Monte's terms, with a verdict when every asset has a value */
  readOffer: (tx: TradeTx) => OfferSides & { verdict: Verdict | null; label: string; tone: VerdictTone }
  /** load an offer into Build as a counter, and go there */
  counterOffer: (tx: TradeTx) => void
  /** the same for an offer in any league of yours: switches to it first, then loads the counter once its values are in */
  counterIn: (leagueId: string, tx: TradeTx) => void
  setPartner: (rid: number) => void
  loadDeal: (x: Deal) => void
  /** packages where both sides win, best for you first (empty give = shop your top assets) */
  findDeals: (give: Asset[], perTeam: number, limit: number) => Deal[]
  /** With one side of the trade filled: which side is empty, and options for it (not memoised: call it from a useMemo) */
  getSuggestions: () => { side: 'give' | 'get'; deals: Deal[] } | null
  /** your direction for trade ideas: the override if set, else worked out from record and odds */
  direction: { mode: Mode; auto: { mode: Mode; why: string }; override: Mode | null }
  setMode: (m: Mode | null) => void
  /** Strategy ideas at the current values (not memoised: call it from a useMemo) */
  getIdeas: () => Ideas
  /** Vacuum: any player (rostered or not) or pick, two sides, no teams. Its own trade. */
  vacuumPool: Asset[]
  vac: { a: Asset[]; b: Asset[] }
  vacVerdict: VacuumVerdict | null
  vacAdd: (id: string, side: 'a' | 'b') => void
  vacRemove: (id: string) => void
  vacClear: () => void
}

const Ctx = createContext<Trade | null>(null)

export function useTrade(): Trade {
  const x = useContext(Ctx)
  if (!x) throw new Error('useTrade outside TradeProvider')
  return x
}

export function TradeProvider({ children }: { children: ReactNode }) {
  const { context, settings, setSettings, bbBase: bb, runBB, trade, setTrade, dataVersion, sheet, hide, tradeWith, selectLeague, scouts, wantScout } = useApp()
  const leagueId = context?.league.league_id ?? ''
  const saveTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(saveTimer.current), [])
  const [res, setRes] = useState<Result<TradeData> | null>(null)
  // Market influence re-blends live; the saved setting follows when the slider is released.
  const [beta, setBeta] = useState(settings.marketBeta?.[leagueId] ?? 1)
  const mode = settings.tradeDelta ?? 'raw'

  // The league the values on hand belong to, and an offer waiting for its league's values to be countered.
  const loadedFor = useRef('')
  const pendingCounter = useRef<{ leagueId: string; tx: TradeTx } | null>(null)
  const [counterTick, setCounterTick] = useState(0)

  const load = () => {
    if (!leagueId || !settings.userId || !sheet) return
    setRes(null)
    loadedFor.current = ''
    void window.monte.trades(leagueId, settings.userId).then(r => {
      loadedFor.current = leagueId
      setRes(r)
    })
  }
  useEffect(load, [leagueId, settings.userId, dataVersion, !!sheet]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setBeta(settings.marketBeta?.[leagueId] ?? 1), [leagueId]) // eslint-disable-line react-hooks/exhaustive-deps
  // Picks are priced over the sim's slot odds; start it once per league if nothing has.
  useEffect(() => {
    if (leagueId && sheet && !bb.result && !bb.busy && !bb.error) runBB()
  }, [leagueId, !!sheet]) // eslint-disable-line react-hooks/exhaustive-deps

  const d = useMemo(() => (res?.ok ? (hide ? anonTrades(res.value) : res.value) : null), [res, hide])
  const names = useMemo(() => new Map(d?.teams.map(x => [x.roster_id, x.name])), [d])
  const teamName = (rid: number | null | undefined) => (rid == null ? '' : names.get(rid) ?? `Team #${rid}`)

  // Every asset at this market influence; picks: next draft over the sim, later at round average.
  const assets = useMemo(() => {
    if (!d) return [] as Asset[]
    const blend = (s: number, m: number | null) => (m == null ? s : s + beta * (m - s))
    const dist = new Map(bb.result?.teams.map(x => [x.roster_id, x.slotDist]))
    const slotOf = projectedSlots(bb.result?.teams ?? [])
    const picks: Asset[] = d.picks.map(p => {
      const v = pickValues(d.pickInputs, p.season, p.round, dist.get(p.originalOwner) ?? null)
      const own = p.originalOwner === p.owner
      const slot = p.season === d.pickInputs.season && slotOf.has(p.originalOwner) ? `${p.round}.${String(slotOf.get(p.originalOwner)).padStart(2, '0')}` : null
      return {
        id: `pick:${p.season}:${p.round}:${p.originalOwner}`,
        kind: 'pick',
        name: `${p.season} ${ORD[p.round] ?? `R${p.round}`}${own ? '' : ` · via ${names.get(p.originalOwner) ?? '?'}`}`,
        pos: 'Picks',
        team: '',
        age: null,
        owner: p.owner,
        sheet: v.sheet,
        val: blend(v.sheet, v.market),
        market: v.market,
        season: p.season,
        round: p.round,
        originalOwner: p.originalOwner,
        slot,
      }
    })
    const base = [...d.assets.map(a => ({ ...a, val: blend(a.sheet, a.market) })), ...picks]
    // Within position: keep the sheet's order inside a position, at the market's level for it.
    const ratios = positionRatios(base)
    return base.map(a => ({ ...a, mine: mode === 'relative' ? a.sheet * (ratios[a.pos] ?? 1) : a.sheet }))
  }, [d, bb.result, names, mode, beta])
  const byId = useMemo(() => new Map(assets.map(a => [a.id, a])), [assets])

  // Vacuum: this league's assets plus every free agent the sheet or the market prices. Kept apart from
  // the trade being built, and cleared with the league (pick ids belong to it).
  const vacuumPool = useMemo(() => [...assets, ...(d?.freeAgents ?? [])], [assets, d])
  const vacById = useMemo(() => new Map(vacuumPool.map(a => [a.id, a])), [vacuumPool])
  const [vacIds, setVacIds] = useState<{ a: string[]; b: string[] }>({ a: [], b: [] })
  useEffect(() => setVacIds({ a: [], b: [] }), [leagueId])
  const vac = {
    a: vacIds.a.map(id => vacById.get(id)).filter(Boolean) as Asset[],
    b: vacIds.b.map(id => vacById.get(id)).filter(Boolean) as Asset[],
  }
  const vacVerdict = d && (vac.a.length || vac.b.length) ? vacuum(vac.a, vac.b, d.gamma) : null

  const me = d?.myRosterId ?? null
  const mine = useMemo(() => assets.filter(a => a.owner === me).sort((a, b) => mineOf(b) - mineOf(a)), [assets, me])
  const give = trade.give.map(id => byId.get(id)).filter(Boolean) as Asset[]
  const get = trade.get.map(id => byId.get(id)).filter(Boolean) as Asset[]
  const partner = trade.partner
  // Every team as the strategy sees it (the sim's playoff odds are a percentage), and what each
  // pays over the market given its direction, depth and missing starters.
  const sTeams = useMemo(() => {
    const odds = new Map(bb.result?.teams.map(t => [t.roster_id, t.playoffPct / 100]))
    return (d?.teams ?? []).map(t => ({ ...t, playoffPct: odds.get(t.roster_id) ?? null }))
  }, [d, bb.result])
  // What scouting adds for each manager whose dossier is in: who they hold, chase and fade everywhere.
  const ownerOf = useMemo(() => new Map((context?.rosters ?? []).map(r => [r.roster_id, r.owner_id ?? undefined])), [context])
  const scout = useMemo<ScoutDemand>(() => {
    const leans = new Map([...ownerOf].flatMap(([rid, owner]) => (owner && scouts[owner] ? [[rid, scoutLean(scouts[owner])] as const] : [])))
    return (a, rid, nm) => leans.get(rid)?.(a, nm) ?? []
  }, [ownerOf, scouts])
  const demand = useMemo(
    () => (d ? demandModel({ assets, teams: sTeams, phase: d.phase, starterLine: d.starterLine, teamCount: d.teams.length, scout }) : null),
    [assets, sTeams, d, scout],
  )
  const demandOf = (rid: number) => (demand ? (a: Asset) => demand(a, rid).mult : undefined)
  const meFull = !!d?.teams.find(x => x.roster_id === me)?.full
  const params = d && { gamma: d.gamma, spotCost: d.spotCost, meFull, themFull: !!d.teams.find(x => x.roster_id === partner)?.full, demand: partner != null ? demandOf(partner) : undefined }
  const verdict = params && give.length && get.length ? evaluate(give, get, params) : null
  const { label, tone } = verdictText(verdict)
  const theirView = demand && partner != null ? [...new Set([...give, ...get].flatMap(a => demand(a, partner).why))] : []
  // The partner's dossier is read ahead of everyone else's.
  const partnerOwner = partner != null ? ownerOf.get(partner) : undefined
  useEffect(() => wantScout(partnerOwner, true), [partnerOwner, wantScout])
  const partnerDossier = partnerOwner ? scouts[partnerOwner] : undefined
  const pitch = partner == null ? null : partnerDossier ? scoutPitch(partnerDossier, { give, get }) : null

  // Roster value by position, before and after, in your valuation.
  const groups = POS_GROUPS.map(g => {
    const before = mine.filter(a => a.pos === g).reduce((s, a) => s + mineOf(a), 0)
    const after = before - give.filter(a => a.pos === g).reduce((s, a) => s + mineOf(a), 0) + get.filter(a => a.pos === g).reduce((s, a) => s + mineOf(a), 0)
    return { g, before, after }
  })

  // Fit, warned not filtered: adding to a position where you already rank top 2.
  const posRank = useMemo(() => {
    const out: Record<string, number> = {}
    if (!d) return out
    for (const g of POS_GROUPS) {
      const totals = d.teams.map(x => ({ id: x.roster_id, v: assets.filter(a => a.owner === x.roster_id && a.pos === g).reduce((s, a) => s + mineOf(a), 0) }))
      totals.sort((a, b) => b.v - a.v)
      out[g] = totals.findIndex(x => x.id === me) + 1
    }
    return out
  }, [assets, d, me])
  const fitWarnings = POS_GROUPS.filter(g => {
    if (g === 'Picks') return false
    const inV = get.filter(a => a.pos === g).reduce((s, a) => s + mineOf(a), 0)
    const outV = give.filter(a => a.pos === g).reduce((s, a) => s + mineOf(a), 0)
    return inV > outV && posRank[g] && posRank[g] <= 2
  }).map(g => `Adds ${g}; you're already #${posRank[g]} at ${g}.`)
  const extra = verdict && meFull ? Math.max(0, verdict.bodyDelta) : 0
  const nextSeason = d?.pickInputs.season ?? ''
  if (me != null) fitWarnings.push(...giveWarnings(give, me, nextSeason))

  // Direction: the saved override, else the record and the sim's playoff odds (a percentage).
  const myTeam = sTeams.find(t => t.roster_id === me)
  const auto = myTeam && d ? teamMode(myTeam, d.phase) : { mode: 'middle' as Mode, why: '' }
  const override = settings?.tradeMode?.[leagueId] ?? null
  const direction = { mode: override ?? auto.mode, auto, override }
  const getIdeas = (): Ideas =>
    !d || me == null
      ? { mode: direction.mode, sells: [], buys: [], chains: [] }
      : buildIdeas({
          // Always the sheet as-is: within-position mode would hand the market its view of
          // whole positions (TEs over WRs), the very gap the ideas are meant to exploit.
          assets: assets.map(a => ({ ...a, mine: a.sheet })),
          me,
          teams: sTeams,
          phase: d.phase,
          mode: direction.mode,
          nextSeason,
          teamCount: d.teams.length,
          gamma: d.gamma,
          spotCost: d.spotCost,
          starterLine: d.starterLine,
          scout,
          block: context?.block,
        })

  const counterOffer = (tx: TradeTx) => {
    const s = offerSides(tx, me, byId)
    if (s.partner == null) return
    const owner = s.partner
    setTrade(() => ({ give: s.give.map(a => a.id), get: s.get.map(a => a.id), partner: owner, counter: { transactionId: tx.id, leg: tx.week, partner: owner } }))
    tradeWith(owner)
  }
  useEffect(() => {
    const p = pendingCounter.current
    if (!p || p.leagueId !== leagueId || loadedFor.current !== leagueId || me == null || !byId.size) return
    pendingCounter.current = null
    counterOffer(p.tx)
  }, [leagueId, byId, me, counterTick]) // eslint-disable-line react-hooks/exhaustive-deps

  const remove = (id: string) => setTrade(x => ({ ...x, give: x.give.filter(y => y !== id), get: x.get.filter(y => y !== id) }))
  const toggle = (id: string) => {
    const a = byId.get(id)
    if (!a) return
    if (trade.give.includes(id) || trade.get.includes(id)) return remove(id)
    if (a.owner === me) setTrade(x => ({ ...x, give: [...x.give, id] }))
    else setTrade(x => (x.partner !== a.owner ? { ...x, partner: a.owner, get: [id] } : { ...x, get: [...x.get, id] }))
  }

  const findDeals = (gv: Asset[], perTeam: number, limit: number): Deal[] => {
    if (!d || me == null) return []
    // Shopping never offers a pick the strategy says to hold.
    const gives = gv.length ? [gv] : mine.filter(a => mineOf(a) > 0 && !heldPick(a, me, d.pickInputs.season)).slice(0, SHOP_TOP).map(a => [a])
    const out: Deal[] = []
    for (const g of gives)
      for (const team of d.teams) {
        if (team.roster_id === me) continue
        const p = { gamma: d.gamma, spotCost: d.spotCost, meFull, themFull: team.full, demand: demandOf(team.roster_id) }
        const pool = assets.filter(a => a.owner === team.roster_id)
        out.push(...findPackages(g, pool, p, perTeam).map(pk => ({ ...pk, partner: team.roster_id, give: g })))
      }
    return out.sort((a, b) => b.verdict.em - a.verdict.em).slice(0, limit)
  }

  // Priced like the trade itself, so an option shows the verdict it opens with. The side you filled
  // is your call; the side Monte fills keeps to the strategy (no held picks, nobody you'd avoid).
  const getSuggestions = () => {
    if (!d || me == null) return null
    if (get.length && !give.length && partner != null) {
      const team = d.teams.find(t => t.roster_id === partner)
      const pool = mine.filter(a => mineOf(a) > 0 && !heldPick(a, me, d.pickInputs.season))
      const p = { gamma: d.gamma, spotCost: d.spotCost, meFull, themFull: !!team?.full, demand: demandOf(partner) }
      return { side: 'give' as const, deals: shortlist(findGives(get, pool, p, Infinity).map(x => ({ ...x, partner })), 'give', d.gamma, SUGGEST) }
    }
    if (give.length && !get.length) {
      const teams = d.teams.filter(t => t.roster_id !== me && (partner == null || t.roster_id === partner))
      const cands = teams.flatMap(t => {
        const p = { gamma: d.gamma, spotCost: d.spotCost, meFull, themFull: t.full, demand: demandOf(t.roster_id) }
        const pool = assets.filter(a => a.owner === t.roster_id && !avoid(a, direction.mode))
        return findPackages(give, pool, p, Infinity).map(x => ({ ...x, partner: t.roster_id, give }))
      })
      return { side: 'get' as const, deals: shortlist(cands, 'get', d.gamma, SUGGEST, partner == null ? SUGGEST_PER_TEAM : SUGGEST) }
    }
    return null
  }

  const value: Trade = {
    num: (a, fmt = kfmt) => (settings.valueDisplay === 'sheet' && a.kind === 'player' ? sheetRankLabel(d?.ranks[a.id], a.pos) : fmt(mineOf(a))),
    res,
    d,
    load,
    assets,
    byId,
    me,
    mine,
    teamName,
    give,
    get,
    partner,
    count: trade.give.length + trade.get.length,
    beta,
    setBeta(v) {
      setBeta(v)
      window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => void setSettings({ marketBeta: { ...(settings.marketBeta ?? {}), [leagueId]: v } }), SAVE_MS)
    },
    verdict,
    label,
    tone,
    extra,
    fitWarnings,
    theirView,
    pitch,
    buyers: a => (demand && d ? buyersFor(a, d.teams.map(t => t.roster_id).filter(rid => rid !== me), demand).map(b => ({ ...b, name: teamName(b.rid) })) : []),
    groups,
    toggle,
    remove,
    clear: () => setTrade(() => EMPTY_TRADE),
    counter: trade.counter && trade.counter.partner === partner ? trade.counter : null,
    readOffer: tx => {
      const s = offerSides(tx, me, byId)
      const team = d?.teams.find(t => t.roster_id === s.partner)
      const verdict =
        d && s.partner != null && !s.missing.length && s.give.length + s.get.length > 0
          ? evaluate(s.give, s.get, { gamma: d.gamma, spotCost: d.spotCost, meFull, themFull: !!team?.full, demand: demandOf(s.partner) })
          : null
      return { ...s, verdict, ...offerVerdictText(verdict) }
    },
    counterOffer,
    counterIn: (lid, tx) => {
      pendingCounter.current = { leagueId: lid, tx }
      if (lid === leagueId) setCounterTick(n => n + 1)
      else selectLeague(lid)
    },
    setPartner: rid => setTrade(x => ({ ...x, partner: rid, get: x.partner === rid ? x.get : [] })),
    loadDeal: x => setTrade(() => ({ partner: x.partner, give: x.give.map(a => a.id), get: x.get.map(a => a.id) })),
    findDeals,
    getSuggestions,
    direction,
    setMode: m => {
      const { [leagueId]: _, ...rest } = settings?.tradeMode ?? {}
      void setSettings({ tradeMode: m ? { ...rest, [leagueId]: m } : rest })
    },
    getIdeas,
    vacuumPool,
    vac,
    vacVerdict,
    vacAdd: (id, side) => setVacIds(v => ({ a: side === 'a' ? [...v.a.filter(x => x !== id), id] : v.a.filter(x => x !== id), b: side === 'b' ? [...v.b.filter(x => x !== id), id] : v.b.filter(x => x !== id) })),
    vacRemove: id => setVacIds(v => ({ a: v.a.filter(x => x !== id), b: v.b.filter(x => x !== id) })),
    vacClear: () => setVacIds({ a: [], b: [] }),
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/**
 * Add a player or pick to the trade from anywhere, then say so: "X added to trade" with an Open
 * action that jumps to the Trade tab.
 */
export function useAddToTrade() {
  const { addToTrade, go, showToast } = useApp()
  return (assetId: string, owner: number, name: string) => {
    addToTrade(assetId, owner)
    showToast(`${name} added to trade`, { label: 'Open', onClick: () => go('trade') })
  }
}
