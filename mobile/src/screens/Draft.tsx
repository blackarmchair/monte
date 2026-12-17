// Draft: how the rookie draft went, round by round, and every team's grade, as team-coloured pick
// cards with a grade heat chip. While a draft is live (or about to be) it also has the clock and
// a Board of who's left. Grades port draftPunk's sheet-order rule; Sleeper is polled while the
// draft can still change. Until Sleeper creates next season's draft, that season opens as a
// provisional order taken from Pick odds' projection, with traded picks applied.
import { sheetName } from '@monte/core/names'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import type { DraftData, DraftPickRow, DraftPlayer, DraftPool, DraftPoll, DraftStatus, Result } from '@monte/core/types'
import { provisionalOrder, withMarks } from '@monte/core/draft'
import { projectedSlots } from '@monte/core/slots'
import { buildPositionalRankIndex, gradePicks, gradeTeam, type GradeLetter, type PickGrade } from '@monte/core/draftGrade'
import { teamLabel } from '@monte/core/names'
import { monte } from '@/lib/monte'
import { useRefreshable } from '@/lib/refresh'
import { useApp } from '@/lib/store'
import { useOverlay } from '@/ui/overlay'
import { Btn, Card, Empty, ErrorBox, Field, GradCard, Headshot, HeatChip, Hero, Loading, NeedsSheet, Notice, Pills, Row, Seg, Stack2, T, Tag, TeamAvatar } from '@/ui/kit'
import { heat, nflColor, teamColor, useTheme } from '@/ui/theme'
import { quantileSlot } from './PickOdds'

const POSITIONS = ['QB', 'RB', 'WR', 'TE'] as const
/** A new tier starts where 12+ players sit between two pool players on the sheet's overall board. */
const TIER_GAP = 12
/** How often Sleeper is asked for picks, by draft status. A finished draft is not polled. */
const POLL_MS: Record<DraftStatus, number | null> = { drafting: 5000, paused: 15000, pre_draft: 30000, complete: null }
const STATUS_LABEL: Record<DraftStatus, string> = { drafting: 'Live', paused: 'Paused', pre_draft: 'Not started', complete: 'Complete' }
const PAGE = 40
const LETTERS: GradeLetter[] = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D', 'F']

function whyOf(g: PickGrade): string {
  if (!g.graded) return g.reason === 'not-on-sheet' ? 'Not on the sheet, so not graded.' : 'Position not graded.'
  const diff = g.posPick - g.userRank
  if (diff > 0) return `Went ${diff} spot${diff === 1 ? '' : 's'} after his sheet rank at ${g.position}. Value pick.`
  if (diff < 0) return `Went ${-diff} spot${diff === -1 ? '' : 's'} before his sheet rank at ${g.position}. Reach.`
  return 'Went right at his sheet rank.'
}

export default function DraftPanel() {
  const t = useTheme()
  const { context, settings, hide, dataVersion, sheet, bb, runBB, setPicksSeg, setSettings } = useApp()
  const { openSheet } = useOverlay()
  const leagueId = context?.league.league_id
  const userId = settings?.userId
  const [draftId, setDraftId] = useState<string | undefined>(undefined)
  /** show the provisional order for next season's draft while Sleeper has none */
  const [preferNext, setPreferNext] = useState(true)
  const [otherId, setOtherId] = useState('')
  const [res, setRes] = useState<Result<DraftData> | null>(null)
  const [busy, setBusy] = useState(false)
  const [poll, setPoll] = useState<DraftPoll | null>(null)
  const [pollError, setPollError] = useState<string | null>(null)
  const [pool, setPool] = useState<DraftPool>('rookies')
  const [seg, setSeg] = useState<string | null>(null)
  const [pos, setPos] = useState<'All' | (typeof POSITIONS)[number]>('All')
  const [limit, setLimit] = useState(PAGE)
  // Players marked taken by hand: drafts held off Sleeper, or a pick Sleeper hasn't shown yet.
  // Saved per draft in settings, so leaving the screen (a player's page) or restarting keeps them.
  const [manual, setManual] = useState<Set<string>>(new Set())

  const load = (id = draftId) => {
    if (!leagueId || !userId || !sheet) return
    setBusy(true)
    void monte.draft(leagueId, userId, id).then(r => {
      setRes(r)
      setBusy(false)
      if (r.ok) {
        setPoll(r.value.initial)
        setPollError(null)
        setPool(r.value.defaultPool)
      }
    })
  }
  useEffect(load, [leagueId, userId, draftId, dataVersion, !!sheet]) // eslint-disable-line react-hooks/exhaustive-deps
  useRefreshable(() => load())

  const d = res?.ok ? res.value : null
  const draftKey = d?.draft.draft_id
  useEffect(() => setManual(new Set(draftKey ? settings?.draftMarks?.[draftKey] ?? [] : [])), [draftKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const status = poll?.status ?? d?.draft.status ?? 'complete'

  // Poll while the draft can still change; a status change reloads everything.
  useEffect(() => {
    if (!d) return
    const every = POLL_MS[status]
    if (every == null) return
    const id = d.draft.draft_id
    const timer = setInterval(() => {
      void monte.draftPicks(id).then(r => {
        if (!r.ok) return setPollError(r.error)
        setPollError(null)
        if (r.value.status !== d.draft.status && (r.value.status === 'complete' || d.draft.status === 'pre_draft')) load(id)
        else setPoll(r.value)
      })
    }, every)
    return () => clearInterval(timer)
  }, [d, status]) // eslint-disable-line react-hooks/exhaustive-deps

  const picks = poll?.picks ?? []
  const pickedBy = useMemo(() => new Map(picks.map(p => [p.playerId, p])), [picks])
  const teamName = useMemo(() => {
    const m = new Map(d?.teams.map(x => [x.roster_id, x.name]))
    return (rid: number | null) => (rid == null ? 'Unknown' : hide ? teamLabel(rid) : m.get(rid) ?? `Roster ${rid}`)
  }, [d, hide])

  const inPool = (p: DraftPlayer) => pool === 'all' || p.rookie || pickedBy.has(p.id)
  const poolPlayers = useMemo(() => (d ? d.players.filter(inPool) : []), [d, pool, pickedBy]) // eslint-disable-line react-hooks/exhaustive-deps
  const rankIndex = useMemo(() => buildPositionalRankIndex(poolPlayers, () => true), [poolPlayers])
  const grades = useMemo(() => gradePicks(picks, rankIndex), [picks, rankIndex])
  const tierOf = useMemo(() => {
    const m = new Map<string, number>()
    let tier = 1
    poolPlayers.forEach((p, i) => {
      if (i > 0 && p.rank - poolPlayers[i - 1].rank >= TIER_GAP) tier++
      m.set(p.id, tier)
    })
    return m
  }, [poolPlayers])

  const teamGrades = useMemo(() => {
    if (!d) return []
    const ids = new Set([...d.teams.map(x => x.roster_id), ...picks.map(p => p.rosterId).filter((x): x is number => x != null)])
    return [...ids]
      .map(rid => {
        const mine = picks.filter(p => p.rosterId === rid)
        return { rid, picks: mine, grade: gradeTeam(mine.map(p => p.pickNo), grades) }
      })
      .filter(x => x.picks.length)
      .sort((a, b) => (b.grade.averageScore ?? -99) - (a.grade.averageScore ?? -99))
  }, [d, picks, grades])

  const nextSeason = context?.draftSeason
  const nextMissing = !!d && !!nextSeason && !d.drafts.some(x => x.season === nextSeason && x.leagueId === leagueId)
  const provisional = nextMissing && preferNext && draftId === undefined
  const projected = bb.result
  useEffect(() => {
    if (provisional && !bb.result && !bb.busy && !bb.error) runBB()
  }, [provisional]) // eslint-disable-line react-hooks/exhaustive-deps
  const nextOrder = useMemo(() => {
    if (!provisional || !projected || !context) return []
    const slotOf = projectedSlots(projected.teams)
    const slots = [...slotOf.keys()].sort((a, b) => slotOf.get(a)! - slotOf.get(b)!)
    // Rookie drafts keep the league's last draft type; a startup (snake) doesn't count.
    const last = d!.drafts.find(x => x.leagueId === leagueId && x.rounds <= context.draftRounds)
    return provisionalOrder(slots, context.draftRounds, last?.type ?? 'linear', context.pickOwner ?? {})
  }, [provisional, projected, context, d, leagueId])
  const pickDraft = (id: string | undefined, next: boolean) => {
    setPreferNext(next)
    setDraftId(id)
  }

  // Which draft: next season's provisional order, or one Sleeper has. First on the screen, in every view.
  const yearPills = () => (
    <>
      {d && (d.drafts.length > 1 || nextMissing) && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {[...(nextMissing ? [null] : []), ...d.drafts].map(x => {
            const on = x ? !provisional && x.draft_id === d.draft.draft_id : provisional
            return (
              <Pressable
                key={x?.draft_id ?? 'next'}
                onPress={() => pickDraft(x?.draft_id, !x)}
                style={{ minHeight: 36, justifyContent: 'center', borderRadius: 6, paddingHorizontal: 12, backgroundColor: on ? t.ink : t.surf2 }}
              >
                <T v="semi" size={13} color={on ? t.bg : t.ink2}>
                  {x ? `${x.season}${x.leagueId === leagueId ? '' : ' mock'} · ${STATUS_LABEL[x.status].toLowerCase()}` : `${nextSeason} · provisional`}
                </T>
              </Pressable>
            )
          })}
        </ScrollView>
      )}
    </>
  )
  const draftPills = () => (
    <>
      {yearPills()}
      <Field
        value={otherId}
        onChangeText={setOtherId}
        onSubmitEditing={() => otherId.trim() && pickDraft(otherId.trim(), false)}
        placeholder="A mock draft’s Sleeper ID"
        autoCapitalize="none"
        returnKeyType="go"
        boxStyle={{ backgroundColor: t.surf2 }}
      />
    </>
  )

  if (!sheet) return <NeedsSheet inset={false} />
  if (!context) return <Loading label="Loading league…" />

  if (provisional) {
    const segs = [...new Set(nextOrder.map(s => `Rd ${s.round}`))]
    const cur = seg && segs.includes(seg) ? seg : segs[0]
    const myRid = d?.myRosterId ?? null
    const mine = nextOrder.filter(s => s.rosterId === myRid)
    const distOf = new Map(projected?.teams.map(x => [x.roster_id, x.slotDist]))
    const whatIfs = !!projected && Object.values(projected.forced ?? {}).some(w => w.length)
    return (
      <>
        {yearPills()}
        <Hero gap={8}>
          <T v="head">{nextSeason} draft: provisional order.</T>
          {nextOrder.length > 0 && <T c="ink2">{mine.length ? `Your picks: ${mine.map(s => s.label).join(', ')}.` : `You don't own a ${nextSeason} pick in this league.`}</T>}
        </Hero>
        {bb.error && <ErrorBox message={bb.error} onRetry={() => runBB()} />}
        {!projected && !bb.error && <Loading label="Projecting the order…" />}
        {nextOrder.length > 0 && (
          <>
            <Pills value={cur} onChange={setSeg} options={segs.map(s => ({ value: s, label: s.replace(/^Rd /, 'Round ') }))} />
            {nextOrder
              .filter(s => `Rd ${s.round}` === cur)
              .map(s => {
                const dist = s.originalRosterId != null ? distOf.get(s.originalRosterId) : undefined
                const [lo, hi] = dist ? [quantileSlot(dist, 0.1), quantileSlot(dist, 0.9)] : [0, 0]
                const range = !dist ? '' : lo === hi ? `slot ${lo}` : `slots ${lo}–${hi}`
                const via = s.originalRosterId != null && s.originalRosterId !== s.rosterId ? `via ${teamName(s.originalRosterId)}` : ''
                return (
                  <GradCard key={s.pickNo} color={s.rosterId != null ? teamColor(s.rosterId) : null} mine={s.rosterId === myRid} minHeight={64} style={{ paddingVertical: 8 }}>
                    <T v="bold" size={14} c="mute" num style={{ width: 34 }}>
                      {s.label}
                    </T>
                    {s.rosterId != null && <TeamAvatar rid={s.rosterId} name={teamName(s.rosterId)} size={42} />}
                    <Stack2 title={`${teamName(s.rosterId)}${s.rosterId === myRid ? ' (you)' : ''}`} size={15} sub={[via, range].filter(Boolean).join(' · ') || undefined} />
                  </GradCard>
                )
              })}
          </>
        )}
        <Card gap={12} style={{ marginTop: 8 }}>
          <T v="small" c="mute">
            Sleeper hasn't created the {nextSeason} draft yet. Slots follow the projected order on Pick odds{whatIfs ? ', including its what-ifs' : ''}, with traded picks applied,
            so they move as the season does. Ranges are where each pick lands in 80% of simulations.
          </T>
          <Btn kind="link" label="Open Pick odds" onPress={() => setPicksSeg('odds')} />
        </Card>
      </>
    )
  }

  const made = new Set(picks.map(p => p.pickNo))
  const live = status === 'drafting' || status === 'paused'
  const open = status !== 'complete'
  const onClock = live ? d?.order.find(s => !made.has(s.pickNo)) : undefined
  const myRid = d?.myRosterId ?? null
  const myNext = d?.order.filter(s => s.rosterId === myRid && !made.has(s.pickNo)) ?? []
  const isTaken = (id: string) => pickedBy.has(id) || manual.has(id)
  const available = poolPlayers.filter(p => !isTaken(p.id))

  const rounds = [...new Set(picks.map(p => p.round))].sort((a, b) => a - b)
  const segs = [...(open ? ['Board'] : []), ...rounds.map(r => `Rd ${r}`), 'Teams']
  const cur = seg && segs.includes(seg) ? seg : segs[0]
  const graded = (no: number) => {
    const g = grades.get(no)
    return g?.graded ? g : null
  }

  // Headline: your grade and where it ranks, or the clock while live.
  const myTeam = teamGrades.find(x => x.rid === myRid)
  const myBest = picks.filter(p => p.rosterId === myRid && graded(p.pickNo)).sort((a, b) => graded(b.pickNo)!.score - graded(a.pickNo)!.score)[0]
  let head = d ? `${d.draft.season} draft: ${STATUS_LABEL[status].toLowerCase()}.` : ''
  let sub = ''
  if (live && onClock) {
    if (onClock.rosterId === myRid) head = "You're on the clock."
    else if (myNext[0]) {
      const k = myNext[0].pickNo - onClock.pickNo
      head = `${k} pick${k === 1 ? '' : 's'} until you're up at ${myNext[0].label}.`
    }
    sub = `On the clock: ${onClock.label} ${onClock.rosterId === myRid ? 'you' : teamName(onClock.rosterId)}.`
  } else if (myTeam?.grade.letter) {
    const mine = LETTERS.indexOf(myTeam.grade.letter)
    const others = teamGrades.filter(x => x.rid !== myRid && x.grade.letter)
    const better = others.filter(x => LETTERS.indexOf(x.grade.letter!) < mine).length
    const tied = others.some(x => LETTERS.indexOf(x.grade.letter!) === mine)
    head = `You graded ${myTeam.grade.letter}, ${tied ? 'tied for ' : ''}#${better + 1} of ${teamGrades.length}.`
    const g = myBest && graded(myBest.pickNo)
    if (myBest && g) sub = `Best value: ${myBest.name} at ${myBest.label}, sheet ${g.position}${g.userRank}.`
  } else if (status === 'pre_draft' && d?.draft.startTime) {
    sub = `Starts ${new Date(d.draft.startTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`
  }

  const openPick = (p: DraftPickRow) => openSheet(<PickDetail p={p} g={grades.get(p.pickNo)} team={teamName(p.rosterId)} />)
  const openTeam = (x: (typeof teamGrades)[number]) =>
    openSheet(<TeamPicks name={teamName(x.rid)} rid={x.rid} letter={x.grade.letter} picks={x.picks} grades={grades} onPick={openPick} />)

  const toggleManual = (id: string) => {
    if (!draftKey) return
    const n = new Set(manual)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    setManual(n)
    void setSettings({ draftMarks: withMarks(settings?.draftMarks, draftKey, [...n]) })
  }

  return (
    <>
      <Hero gap={8}>
        <T v="head">{head || 'Loading the draft…'}</T>
        {!!sub && <T c="ink2">{sub}</T>}
        {live && myNext.length > 0 && <T c="ink2">Your picks: {myNext.map(s => s.label).join(', ')}</T>}
      </Hero>

      {res && !res.ok && <ErrorBox message={res.error} onRetry={() => load()} />}
      {!res && busy && <Loading label="Loading the draft…" />}
      {pollError && <Notice message={`Sleeper didn't answer the last check (${pollError}). Still retrying.`} />}
      {d && d.order.every(s => s.rosterId == null) && d.draft.status === 'pre_draft' && (
        <Notice message="Sleeper hasn't set this draft's order yet. It fills in once the commissioner sets it." />
      )}

      {d && (
        <>
          <Pills value={cur} onChange={setSeg} options={segs.map(s => ({ value: s, label: s.replace(/^Rd /, 'Round ') }))} />

          {cur === 'Board' && (
            <>
              <Pills value={pos} onChange={v => setPos(v)} options={(['All', ...POSITIONS] as const).map(v => ({ value: v, label: v }))} />
              {available.length === 0 && <Empty message="The pool is empty." />}
              {(() => {
                const shown = available.filter(p => pos === 'All' || p.pos === pos)
                return (
                  <>
                    {shown.slice(0, limit).map((p, i) => {
                      const tier = tierOf.get(p.id)!
                      const header = i === 0 || tierOf.get(shown[i - 1].id) !== tier
                      return (
                        <View key={p.id} style={{ gap: 8 }}>
                          {header && (
                            <T v="label" style={{ paddingTop: i ? 8 : 0 }}>
                              Tier {tier}
                            </T>
                          )}
                          <GradCard color={nflColor(t, p.team)} minHeight={64} style={{ paddingVertical: 8 }}>
                            <T v="bold" size={14} c="mute" num style={{ width: 34 }}>
                              #{p.rank}
                            </T>
                            <Headshot id={p.id} name={p.name} size={42} />
                            <Stack2
                              title={p.name}
                              size={15}
                              sub={`${p.pos}${rankIndex.get(p.pos)?.get(p.id) ?? ''} · ${p.team}${p.age != null ? ` · ${p.age.toFixed(0)}` : ''}${p.injury ? ` · ${p.injury}` : ''}`}
                            />
                            <Btn kind="link" label={manual.has(p.id) ? 'Undo' : 'Taken'} onPress={() => toggleManual(p.id)} />
                          </GradCard>
                        </View>
                      )
                    })}
                    {shown.length > limit && <Btn full label={`Show more (${shown.length - limit} left)`} onPress={() => setLimit(l => l + PAGE)} bg={t.surf} />}
                  </>
                )
              })()}
            </>
          )}

          {cur.startsWith('Rd ') &&
            picks
              .filter(p => `Rd ${p.round}` === cur)
              .map(p => {
                const g = grades.get(p.pickNo)
                return (
                  <GradCard
                    key={p.pickNo}
                    color={p.rosterId != null ? teamColor(p.rosterId) : null}
                    selected={p.rosterId === myRid}
                    minHeight={64}
                    style={{ paddingVertical: 8 }}
                    onPress={() => openPick(p)}
                    accessibilityLabel={`${p.label} ${p.name}`}
                  >
                    <T v="bold" size={14} c="mute" num style={{ width: 34 }}>
                      {p.label}
                    </T>
                    <Headshot id={p.playerId} name={p.name} size={42} />
                    <Stack2 title={p.name} size={15} sub={`${p.pos} · ${teamName(p.rosterId)}`} />
                    <GradeChip g={g?.graded ? g.letter : null} />
                  </GradCard>
                )
              })}

          {cur === 'Teams' &&
            (teamGrades.length === 0 ? (
              <Empty message="Team grades appear once picks are made." />
            ) : (
              teamGrades.map((x, i) => (
                <GradCard key={x.rid} color={teamColor(x.rid)} selected={x.rid === myRid} minHeight={64} onPress={() => openTeam(x)}>
                  <T v="bold" size={14} c="mute" num style={{ width: 24 }}>
                    {i + 1}
                  </T>
                  <TeamAvatar rid={x.rid} name={teamName(x.rid)} size={42} />
                  <Stack2 title={teamName(x.rid)} size={15} sub={`${x.picks.length} pick${x.picks.length === 1 ? '' : 's'}`} />
                  <GradeChip g={x.grade.letter} />
                </GradCard>
              ))
            ))}

          <Card gap={12} style={{ marginTop: 8 }}>
            <Row gap={10} wrap>
              <T size={14} c="ink2" style={{ flex: 1 }}>
                Grade against
              </T>
              <Seg
                track={t.surf2}
                value={pool}
                onChange={setPool}
                options={[
                  { value: 'rookies', label: 'Rookies' },
                  { value: 'all', label: 'All players' },
                ]}
              />
            </Row>
            {draftPills()}
            <Row gap={10}>
              <Tag label={STATUS_LABEL[status]} tone={status === 'drafting' ? 'acc' : status === 'paused' ? 'warn' : 'mid'} />
              <T v="small" c="mute" style={{ flex: 1 }}>
                {sheetName(d.sheet.name, hide)} · {POLL_MS[status] ? `checking every ${POLL_MS[status]! / 1000}s` : 'not polling'}
              </T>
              <Btn kind="link" label={busy ? 'Loading…' : 'Refresh'} onPress={() => load()} disabled={busy} />
            </Row>
            <T v="small" c="mute">
              Grades: how far a player went past (or ahead of) his position rank on the sheet, within the {pool === 'rookies' ? 'rookie' : 'whole-board'} pool.
            </T>
          </Card>
        </>
      )}
    </>
  )
}

/** Grade points for the heat scale: C and below read as bad, A+ as fully good. */
const GPA: Record<string, number> = { 'A+': 4.3, A: 4, 'A-': 3.7, 'B+': 3.3, B: 3, 'B-': 2.7, 'C+': 2.3, C: 2, 'C-': 1.7, D: 1, F: 0 }
function GradeChip({ g, big }: { g: string | null | undefined; big?: boolean }) {
  const t = useTheme()
  return (
    <HeatChip
      label={g ?? '–'}
      colors={g ? heat(t, (GPA[g] - 2) / 2.3) : { bg: t.surf2, fg: t.mute }}
      minWidth={big ? 48 : 38}
      height={big ? 40 : 32}
      size={big ? 20 : 15}
      style={{ paddingHorizontal: 6 }}
    />
  )
}

function PickDetail({ p, g, team }: { p: DraftPickRow; g: PickGrade | undefined; team: string }) {
  const { openPlayer } = useApp()
  const { closeSheet } = useOverlay()
  return (
    <View style={{ gap: 10 }}>
      <Row style={{ justifyContent: 'space-between' }} gap={10}>
        <T v="bold" size={24} style={{ flex: 1 }}>
          {p.label} {p.name}
        </T>
        <GradeChip g={g?.graded ? g.letter : null} big />
      </Row>
      <T size={14} c="ink2">
        {p.pos} · {team}
        {g?.graded ? ` · went ${g.position}${g.posPick}, sheet ${g.position}${g.userRank}` : ''}
      </T>
      {g && (
        <T v="semi" size={17}>
          {whyOf(g)}
        </T>
      )}
      <Btn
        full
        label="Open player"
        style={{ marginTop: 6, minHeight: 48 }}
        onPress={() => {
          closeSheet()
          openPlayer(p.playerId, p.name)
        }}
      />
    </View>
  )
}

function TeamPicks(props: { name: string; rid: number; letter: GradeLetter | null; picks: DraftPickRow[]; grades: Map<number, PickGrade>; onPick: (p: DraftPickRow) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <Row style={{ justifyContent: 'space-between' }} gap={10}>
        <T v="bold" size={24} style={{ flex: 1 }}>
          {props.name}
        </T>
        <GradeChip g={props.letter} big />
      </Row>
      <T size={14} c="ink2" style={{ paddingBottom: 4 }}>
        Rookie draft picks
      </T>
      {props.picks.map(p => {
        const g = props.grades.get(p.pickNo)
        return (
          <GradCard key={p.pickNo} color={teamColor(props.rid)} minHeight={60} style={{ paddingVertical: 8 }} onPress={() => props.onPick(p)}>
            <T v="bold" size={14} c="mute" num style={{ width: 34 }}>
              {p.label}
            </T>
            <Headshot id={p.playerId} name={p.name} size={40} />
            <Stack2 title={p.name} size={15} sub={`${p.pos}${g?.graded ? ` · sheet ${g.position}${g.userRank}` : ''}`} />
            <GradeChip g={g?.graded ? g.letter : null} />
          </GradCard>
        )
      })}
    </View>
  )
}
