// One chat: a DM or a league's chat, newest at the bottom. Reading sends no read receipt (see core
// chat.ts); sending a message marks the chat read in Sleeper, and "Mark read" does it on its own.
// Hold a message to react. A trade card shows Monte's values when its league is the open one.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppState, FlatList, Linking, Pressable, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import { useFocusEffect } from 'expo-router'
import { chatDay, chatTime, mergeLatest, mergeMessages, messageWords, moveLabel, offerStateLabel, REACTION_CHOICES, reactionLabel, seenState, unreadInSleeper, withReaction, type ChatMessage, type ChatMove, type ChatPage, type ChatThread as Thread, type ChatTrade } from '@monte/core/chat'
import type { TradeAssetMove } from '@monte/core/leagueWeek'
import { endsIn, pickAssetId } from '@monte/core/offers'
import { snowflakeAfter } from '@monte/core/presence'
import { teamLabel } from '@monte/core/names'
import { monte, type ChatImage } from '@/lib/monte'
import { useApp } from '@/lib/store'
import { useTrade } from '@/lib/trade'
import { Icon } from '@/ui/icons'
import AppHeader from '@/ui/AppHeader'
import { Btn, ErrorBox, Headshot, LeagueAvatar, Loading, ORD, Screen, T, teamInitials, toneColor, useKeyboardHeight } from '@/ui/kit'
import { TAB_H, useOverlay } from '@/ui/overlay'
import { font, useTheme } from '@/ui/theme'
import { chatPerson, chatTitle } from './Messages'
import { OfferActions } from './LeagueTabs'

/** what's typed and not sent, by chat, so leaving a chat doesn't lose it */
const drafts = new Map<string, string>()

/** how often the open chat is read */
const THREAD_MS = 10_000
/** messages from one person this close together share a heading */
const RUN_MS = 5 * 60 * 1000

export default function ChatThread() {
  const { chat, hide } = useApp()
  const thread = chat.inbox?.threads.find(t => t.key === chat.open) ?? null
  if (!thread)
    return (
      <View style={{ flex: 1 }}>
        <AppHeader title="Messages" />
        {chat.inbox || chat.error ? (
          <Screen>
            <ErrorBox message={chat.error ?? 'This chat isn’t in your inbox any more.'} onRetry={() => void chat.reload()} />
          </Screen>
        ) : (
          <Loading label="Reading your messages…" />
        )}
      </View>
    )
  return <Body key={thread.key} thread={thread} hide={hide} />
}

type Item = { key: string; kind: 'day' | 'new'; label: string } | { key: string; kind: 'msg'; m: ChatMessage; head: boolean; seen: string | null }

/** How a DM says one of your messages was read, or wasn't. */
const seenText = (state: 'seen' | 'unseen' | null, group: boolean) =>
  state === 'seen' ? (group ? 'Seen by everyone' : 'Seen') : state === 'unseen' ? (group ? 'Not seen by everyone yet' : 'Not seen yet') : null

function Body({ thread, hide }: { thread: Thread; hide: boolean }) {
  const t = useTheme()
  const { chat, settings, setSettings } = useApp()
  const { showToast } = useOverlay()
  const insets = useSafeAreaInsets()
  const kb = useKeyboardHeight()
  const [draft, setDraftState] = useState(() => drafts.get(thread.key) ?? '')
  const [sending, setSending] = useState(false)
  /** a picture picked and not yet sent: it goes with the next Send */
  const [image, setImage] = useState<ChatImage | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  const [marking, setMarking] = useState(false)
  /** the message whose reaction choices are open */
  const [picking, setPicking] = useState<string | null>(null)
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null)
  const [reads, setReads] = useState<ChatPage['reads']>([])
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [peopleOnly, setPeopleOnly] = useState(false)
  const first = useRef(true)
  // Where "new" starts: fixed when the chat opens, so the line doesn't jump as it's read.
  const [newAfter] = useState(() => {
    const mine = settings?.chatSeen?.[thread.key]
    const theirs = thread.lastReadId
    return mine && theirs ? (snowflakeAfter(mine, theirs) ? mine : theirs) : mine ?? theirs ?? null
  })
  const ref = useMemo(() => ({ type: thread.type, id: thread.id }), [thread.type, thread.id])

  const read = useCallback(async () => {
    const r = await monte.chatThread(ref)
    if (!r.ok) return setError(r.error)
    setError(null)
    setReads(r.value.reads)
    if (first.current) setMore(r.value.more)
    first.current = false
    setMsgs(have => mergeLatest(have ?? [], r.value.messages))
  }, [ref])
  // Only while this chat is on screen and the app is in front.
  useFocusEffect(
    useCallback(() => {
      void read()
      const timer = setInterval(() => AppState.currentState === 'active' && void read(), THREAD_MS)
      return () => clearInterval(timer)
    }, [read]),
  )

  const older = async () => {
    if (!msgs?.length || loadingOlder || !more) return
    setLoadingOlder(true)
    const r = await monte.chatThread(ref, msgs[0].id)
    setLoadingOlder(false)
    if (!r.ok) return setError(r.error)
    setMore(r.value.more)
    setMsgs(have => mergeMessages(have ?? [], r.value.messages))
  }

  const setDraft = (text: string) => {
    setDraftState(text)
    if (text) drafts.set(thread.key, text)
    else drafts.delete(thread.key)
  }
  /** A refused session shows as disconnected everywhere, not just here. */
  const failed = (r: { error: string; needsConnect?: boolean }) => {
    if (r.needsConnect) void setSettings({ sleeperLink: undefined })
    return r.error
  }
  const pickImage = async () => {
    setSendError(null)
    const r = await monte.pickChatImage()
    if (!r.ok) return setSendError(r.error)
    if (r.value) setImage(r.value)
  }
  const send = async () => {
    if ((!draft.trim() && !image) || sending) return
    setSending(true)
    setSendError(null)
    const r = image ? await monte.chatSendPicture(ref, image, draft) : await monte.chatSend(ref, draft)
    setSending(false)
    // A failure keeps the words and the picture, to send again.
    if (!r.ok) return setSendError(failed(r))
    setImage(null)
    setDraft('')
    setMsgs(have => mergeMessages(have ?? [], [r.value]))
    void read()
    void chat.reload()
  }
  // Shown at once; put back if Sleeper refuses.
  const react = async (m: ChatMessage, name: string, on: boolean) => {
    const apply = (to: boolean) => setMsgs(have => have?.map(x => (x.id === m.id ? withReaction(x, name, to) : x)) ?? have)
    setPicking(null)
    apply(on)
    const r = await monte.chatReact(ref, m.id, name, on)
    if (r.ok) return
    apply(!on)
    showToast(failed(r))
  }
  const markRead = async (id: string) => {
    setMarking(true)
    const r = await monte.chatMarkRead(ref, id)
    if (r.ok) await read()
    else showToast(failed(r))
    setMarking(false)
  }

  const lastId = msgs?.length ? msgs[msgs.length - 1].id : null
  // Seen in Monte, which is all that clears the dot here.
  const { markSeen } = chat
  useEffect(() => {
    if (lastId) markSeen(thread.key, lastId)
  }, [lastId, thread.key, markSeen])

  const me = settings?.userId ?? ''
  const dm = thread.type === 'dm'
  const hasSystem = !!msgs?.some(m => m.system)
  const behind = !!msgs && unreadInSleeper(msgs, reads, me)
  // Built oldest first, then turned over for the upside-down list (newest at the bottom).
  const items = useMemo(() => {
    const out: Item[] = []
    let prev: ChatMessage | null = null
    let newShown = false
    for (const m of msgs ?? []) {
      if (peopleOnly && m.system) continue
      const day = chatDay(m.time)
      const newDay = !prev || chatDay(prev.time) !== day
      if (newDay) out.push({ key: `d${m.id}`, kind: 'day', label: day })
      const isNew = !newShown && !m.mine && !m.system && !!newAfter && snowflakeAfter(m.id, newAfter)
      if (isNew) {
        newShown = true
        out.push({ key: `n${m.id}`, kind: 'new', label: 'New' })
      }
      const head = newDay || isNew || !prev || prev.system || prev.authorId !== m.authorId || m.time - prev.time > RUN_MS
      out.push({ key: m.id, kind: 'msg', m, head, seen: dm && msgs ? seenText(seenState(m, msgs, reads, me), thread.group) : null })
      prev = m
    }
    return out.reverse()
  }, [msgs, peopleOnly, reads, me, dm, thread.group, newAfter])

  const title = chatTitle(thread, hide)
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <AppHeader
        title={title}
        sub={`${thread.type === 'league' ? 'League chat' : thread.group ? `${thread.members.length + 1} people` : 'Direct message'} · not marked read in Sleeper`}
      />
      {/* The thread's actions get a row of their own: in the header they cut the name and the line under it short. */}
      {((behind && !!lastId) || hasSystem) && (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
          {hasSystem && (
            <Pressable
              onPress={() => setPeopleOnly(v => !v)}
              hitSlop={6}
              accessibilityRole="switch"
              accessibilityState={{ checked: peopleOnly }}
              accessibilityLabel="People only: hide Sleeper’s own posts"
              style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 6, backgroundColor: peopleOnly ? t.ink : t.surf }}
            >
              <T v="smallSemi" color={peopleOnly ? t.bg : t.ink2}>
                People only
              </T>
            </Pressable>
          )}
          {behind && !!lastId && (
            <Pressable onPress={() => void markRead(lastId)} disabled={marking} hitSlop={6} style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 6, backgroundColor: t.surf, opacity: marking ? 0.5 : 1 }} accessibilityLabel="Mark read in Sleeper">
              <T v="smallSemi" c="acc">
                Mark read
              </T>
            </Pressable>
          )}
        </View>
      )}
      {error && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
          <ErrorBox message={error} onRetry={() => void read()} />
        </View>
      )}
      {!msgs && !error ? (
        <Loading label="Reading the chat…" />
      ) : (
        <FlatList
          inverted
          data={items}
          keyExtractor={i => i.key}
          extraData={picking}
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 10 }}
          onEndReached={() => void older()}
          onEndReachedThreshold={0.4}
          // In an upside-down list this sits above the oldest message.
          ListFooterComponent={
            loadingOlder ? (
              <T size={12} c="mute" style={{ textAlign: 'center', paddingVertical: 10 }}>
                Reading earlier messages…
              </T>
            ) : null
          }
          ListEmptyComponent={
            msgs ? (
              // an inverted list flips its empty state too
              <View style={{ transform: [{ scaleY: -1 }], paddingVertical: 24 }}>
                <T c="mute" size={14} style={{ textAlign: 'center' }}>
                  No messages here yet.
                </T>
              </View>
            ) : null
          }
          renderItem={({ item }) =>
            item.kind === 'msg' && item.m.system ? (
              <SystemPost m={item.m} hide={hide} leagueId={thread.type === 'league' ? thread.id : null} />
            ) : item.kind === 'msg' ? (
              <Message
                m={item.m}
                head={item.head}
                seen={item.seen}
                hide={hide}
                leagueId={thread.type === 'league' ? thread.id : null}
                picking={picking === item.m.id}
                onPick={() => setPicking(p => (p === item.m.id ? null : item.m.id))}
                onReact={(name, on) => void react(item.m, name, on)}
              />
            ) : (
              <T v="smallSemi" size={12} c={item.kind === 'new' ? 'acc' : 'mute'} style={{ textAlign: 'center', paddingTop: 12, paddingBottom: 4 }}>
                {item.label}
              </T>
            )
          }
        />
      )}
      {/* The keyboard covers the tab bar too (the window doesn't shrink for it), so only the rest is made up here. */}
      <View style={{ paddingHorizontal: 12, paddingTop: 6, paddingBottom: 8 + Math.max(0, kb - TAB_H - insets.bottom), gap: 4, backgroundColor: t.bg }}>
        {!!sendError && (
          <T size={13} c="neg">
            {sendError}
          </T>
        )}
        {image && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 6, backgroundColor: t.surf }}>
            <Image source={image.uri} style={{ width: 56, height: 56, borderRadius: 4, backgroundColor: t.surf2 }} contentFit="cover" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T v="smallSemi" lines={1}>
                {sending ? 'Sending the picture…' : 'Picture ready to send'}
              </T>
              <T size={12} c="mute" lines={1}>
                {[image.width && image.height ? `${image.width}×${image.height}` : null, image.size ? `${(image.size / 1024 / 1024).toFixed(1)} MB` : null].filter(Boolean).join(' · ') || 'Add words, or just send it.'}
              </T>
            </View>
            <Pressable onPress={() => setImage(null)} disabled={sending} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove the picture" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: sending ? 0.4 : 1 }}>
              <Icon name="close" size={18} color={t.mute} stroke={2.2} />
            </Pressable>
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <Pressable
            onPress={() => void pickImage()}
            disabled={sending}
            accessibilityRole="button"
            accessibilityLabel="Add a picture"
            style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 6, backgroundColor: t.surf2, alignItems: 'center', justifyContent: 'center', opacity: sending ? 0.4 : pressed ? 0.7 : 1 })}
          >
            <Icon name="image" size={22} color={image ? t.acc : t.ink2} />
          </Pressable>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            multiline
            placeholder={`Message ${title}`}
            placeholderTextColor={t.mute}
            accessibilityLabel={`Message ${title}`}
            style={{ flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, borderRadius: 6, backgroundColor: t.surf2, color: t.ink, fontFamily: font.sans, fontSize: 16 }}
          />
          <Btn kind="primary" label={sending ? 'Sending…' : 'Send'} disabled={sending || (!draft.trim() && !image)} onPress={() => void send()} />
        </View>
        {kb === 0 && (
          <T size={11} c="mute" style={{ paddingHorizontal: 4 }}>
            Sending marks this chat read in Sleeper. Hold a message to react.
          </T>
        )}
      </View>
    </View>
  )
}

const URL_RE = /(https?:\/\/[^\s<>]+[^\s<>.,;:!?)\]'"])/g
/** Message text with its web links tappable. */
function Words({ text, color }: { text: string; color: string }) {
  const parts = text.split(URL_RE)
  return (
    <T size={15} color={color}>
      {parts.map((p, i) =>
        i % 2 ? (
          <T key={i} size={15} color={color} style={{ textDecorationLine: 'underline' }} onPress={() => void Linking.openURL(p)}>
            {p}
          </T>
        ) : (
          p
        ),
      )}
    </T>
  )
}

function Bubble({ mine, children }: { mine: boolean; children: ReactNode }) {
  const t = useTheme()
  return <View style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 6, backgroundColor: mine ? t.acc : t.surf2, maxWidth: '100%' }}>{children}</View>
}

/** A picture in a chat, fitted inside 240 by 320 at its own shape. The shape comes from the picture
 *  once it loads: Sleeper's width and height describe its small preview and are wrong for a GIF, which
 *  left the GIF floating in a box of another shape. Until then, Sleeper's numbers are the guess. */
function ChatPhoto({ url, width, height }: { url: string; width: number | null; height: number | null }) {
  const t = useTheme()
  const [real, setReal] = useState<number | null>(null)
  const ratio = real ?? (width && height ? width / height : 4 / 3)
  const w = Math.min(240, 320 * ratio)
  return (
    <Pressable onPress={() => void Linking.openURL(url)} accessibilityLabel="Open the picture">
      <Image
        source={url}
        style={{ width: w, height: w / ratio, borderRadius: 6, backgroundColor: t.surf2 }}
        contentFit="cover"
        cachePolicy="disk"
        onLoad={e => e.source?.width > 0 && e.source?.height > 0 && setReal(e.source.width / e.source.height)}
      />
    </Pressable>
  )
}

function Message(props: { m: ChatMessage; head: boolean; seen: string | null; hide: boolean; leagueId: string | null; picking: boolean; onPick: () => void; onReact: (name: string, on: boolean) => void }) {
  const { m, head, seen, hide, picking, onPick, onReact } = props
  const t = useTheme()
  const a = m.attachment
  const words = messageWords(m)
  const author = chatPerson(m.author, hide)
  const team = useAuthorTeam(props.leagueId, m)
  const ink = m.mine ? t.accInk : t.ink
  return (
    <View style={{ flexDirection: 'row', gap: 8, justifyContent: m.mine ? 'flex-end' : 'flex-start', marginTop: head ? 10 : 3 }}>
      {!m.mine && <View style={{ width: 32 }}>{head && <LeagueAvatar label={teamInitials(author)} src={hide ? null : m.avatar} size={32} />}</View>}
      <Pressable onLongPress={onPick} delayLongPress={300} accessibilityHint="Hold to react" style={{ maxWidth: a?.kind === 'trade' ? '100%' : '80%', flexShrink: 1, gap: 4, alignItems: m.mine ? 'flex-end' : 'flex-start' }}>
        {head && !m.mine && (
          <T size={12} c="mute">
            <T v="bold" size={12}>
              {author}
            </T>
            {` · ${team ? `${team} · ` : ''}${chatTime(m.time)}`}
          </T>
        )}
        {(!!words || a?.kind === 'reply') && (
          <Bubble mine={m.mine}>
            {a?.kind === 'reply' && (
              <View style={{ borderLeftWidth: 2, borderLeftColor: ink, paddingLeft: 8, marginBottom: 4, opacity: 0.8 }}>
                <T size={13} color={ink} lines={3}>
                  <T v="bold" size={13} color={ink}>
                    {chatPerson(a.author, hide)}
                  </T>
                  {` ${a.text}`}
                </T>
              </View>
            )}
            <Words text={words} color={ink} />
            {m.edited && (
              <T size={11} color={ink} style={{ opacity: 0.85 }}>
                edited
              </T>
            )}
          </Bubble>
        )}
        {a?.kind === 'photo' && (
          <ChatPhoto url={a.url} width={a.width} height={a.height} />
        )}
        {a?.kind === 'trade' && <TradeCard a={a} seen={seen} />}
        {a?.kind === 'other' && (
          <Bubble mine={false}>
            <T size={14} c="mute">
              {a.label} (open in Sleeper to see it)
            </T>
          </Bubble>
        )}
        {(m.reactions.length > 0 || picking) && (
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: m.mine ? 'flex-end' : 'flex-start' }}>
            {m.reactions.map(r => (
              <Pressable
                key={r.name}
                onPress={() => onReact(r.name, !r.mine)}
                hitSlop={6}
                accessibilityLabel={`${r.name}, ${r.count}${r.mine ? ', yours' : ''}`}
                style={{ paddingVertical: 3, paddingHorizontal: 9, borderRadius: 6, backgroundColor: r.mine ? t.accTint : t.surf2, borderWidth: 1, borderColor: r.mine ? t.acc : 'transparent' }}
              >
                <T size={13}>
                  {reactionLabel(r.name)} {r.count}
                </T>
              </Pressable>
            ))}
            {picking &&
              REACTION_CHOICES.filter(n => !m.reactions.some(r => r.name === n)).map(n => (
                <Pressable key={n} onPress={() => onReact(n, true)} hitSlop={4} accessibilityLabel={`React ${n}`} style={{ paddingVertical: 5, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: t.surf2 }}>
                  <T size={16}>{reactionLabel(n)}</T>
                </Pressable>
              ))}
          </View>
        )}
        {m.mine && head && !seen && (
          <T size={11} c="mute">
            {chatTime(m.time)}
          </T>
        )}
        {!!seen && a?.kind !== 'trade' && (
          <T size={11} c="mute">
            {seen}
          </T>
        )}
      </Pressable>
    </View>
  )
}

/** A player in a card: his face, name and team, Monte's figure for him when it has one, and a +/− when he's being added or dropped. */
function AssetRow({ p, value, sign }: { p: TradeAssetMove; value?: string | null; sign?: '+' | '−' }) {
  const t = useTheme()
  const { openPlayer } = useApp()
  return (
    <Pressable
      onPress={() => openPlayer(p.id, p.name)}
      accessibilityLabel={`${sign === '+' ? 'Added ' : sign === '−' ? 'Dropped ' : ''}${p.name}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, backgroundColor: t.card }}
    >
      {!!sign && (
        <T v="bold" size={14} color={sign === '+' ? t.pos : t.mute} style={{ width: 12 }}>
          {sign}
        </T>
      )}
      <Headshot id={p.id} name={p.name} size={28} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="semi" size={14} lines={1}>
          {p.name}
        </T>
        <T size={12} c="mute">
          {[p.pos, p.team].filter(Boolean).join(' · ')}
        </T>
      </View>
      {!!value && (
        <T v="bold" size={13} num>
          {value}
        </T>
      )}
    </Pressable>
  )
}

/** A card: what it is on the top left; a read, a seen mark and the time on the right. */
function CardBox({ label, tone, right, time, wide, children }: { label: string; tone?: string; right?: ReactNode; time?: string; wide?: boolean; children: ReactNode }) {
  const t = useTheme()
  return (
    <View style={{ width: wide ? '100%' : 300, maxWidth: '100%', gap: 8, padding: 12, borderRadius: 6, backgroundColor: t.surf, borderWidth: 1, borderColor: t.surf2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T v="label" lines={1} color={tone} style={{ flex: 1 }}>
          {label}
        </T>
        {right}
        {!!time && (
          <T size={12} c="mute">
            {time}
          </T>
        )}
      </View>
      {children}
    </View>
  )
}

/**
 * A trade's card: one side under the other, with Monte's values and read when its league is the
 * open one. In a DM it's an offer, and yours says whether it's been seen; in a league chat (`time`
 * given) it's a trade pending or done.
 */
/** Redraws every half minute while an offer's countdown is on show. */
function useCountdown(expiresAt: number | null | undefined) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (expiresAt == null || expiresAt <= Date.now()) return
    const id = setInterval(() => tick(n => n + 1), 30000)
    return () => clearInterval(id)
  }, [expiresAt])
}

function TradeCard({ a, seen, time }: { a: ChatTrade; seen?: string | null; time?: string }) {
  const t = useTheme()
  const { context, leagues, selectLeague, hide } = useApp()
  const x = useTrade()
  const here = context?.league.league_id === a.leagueId
  const me = here ? context?.myRosterId ?? a.myRosterId : a.myRosterId
  const league = leagues.find(l => l.league_id === a.leagueId)
  // The open league's own names (already hidden when Hide names is on); the card's for any other league.
  const name = (rid: number) => {
    const known = here ? context?.rosters.find(r => r.roster_id === rid) : undefined
    return (known && (x.byId.size ? x.teamName(rid) : known.team_name)) || (hide ? teamLabel(rid) : a.names[rid] ?? teamLabel(rid))
  }
  const sides = [...a.tx.sides].sort((p, q) => Number(q.rosterId === me) - Number(p.rosterId === me))
  const posted = time != null
  const done = a.tx.status === 'complete'
  // The read is for an offer made to you; your own offers and finished trades just show their values.
  const live = a.state == null || a.state === 'open'
  const read = here && !done && live && me != null && a.tx.creator !== me && a.tx.sides.some(s => s.rosterId === me) && x.byId.size ? x.readOffer(a.tx) : null
  const verb = done ? 'got' : 'gets'
  const ends = a.state === 'open' ? endsIn(a.tx.expiresAt) : null
  useCountdown(a.state === 'open' ? a.tx.expiresAt : null)
  return (
    <CardBox
      wide={posted}
      label={posted ? (done ? 'Trade completed' : 'Trade pending') : `Trade offer${league ? ` · ${league.name}` : ''}`}
      time={time}
      right={
        <>
          {!!read?.label && (
            <T v="bold" size={13} color={toneColor(t, read.tone)}>
              {read.label}
            </T>
          )}
          {!!a.state && (
            <T v="bold" size={13} color={ends === 'Expired' ? t.warn : a.state === 'open' ? t.ink : a.state === 'done' ? t.pos : t.mute}>
              {ends === 'Expired' ? 'Expired' : `${offerStateLabel(a.state)}${ends ? ` · ${ends.replace('Ends', 'ends')}` : ''}`}
            </T>
          )}
          {!!seen && (
            <T v="semi" size={13} color={seen.startsWith('Not') ? t.ink2 : t.mute}>
              {seen}
            </T>
          )}
        </>
      }
    >
      {sides.map(s => (
        <View key={s.rosterId} style={{ gap: 6 }}>
          <T v="bold" size={13} lines={1}>
            {s.rosterId === me ? (done ? 'You got' : 'You get') : `${name(s.rosterId)} ${verb}`}
          </T>
          {s.players.map(p => {
            const asset = here ? x.byId.get(p.id) : undefined
            return <AssetRow key={p.id} p={p} value={asset ? x.num(asset) : null} />
          })}
          {s.picks.map((p, i) => {
            const asset = here ? x.byId.get(pickAssetId(p)) : undefined
            return (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, backgroundColor: t.card }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T v="semi" size={14}>
                    {p.season} {ORD[p.round] ?? `R${p.round}`}
                  </T>
                  <T size={12} c="mute" lines={1}>
                    {p.orig === s.rosterId ? 'own pick' : `via ${name(p.orig)}`}
                  </T>
                </View>
                {asset && (
                  <T v="bold" size={13} num>
                    {x.num(asset)}
                  </T>
                )}
              </View>
            )
          })}
          {s.players.length === 0 && s.picks.length === 0 && (
            <T size={13} c="mute">
              Nothing
            </T>
          )}
        </View>
      ))}
      {!posted && a.state === 'open' && !!a.tx.id && me != null && <OfferActions t={a.tx} leagueId={a.leagueId} myRosterId={me} here={here} canSwitch={!!league} />}
      {!here && league && <Btn kind="link" label={`Switch to ${league.name} for Monte’s values`} onPress={() => selectLeague(a.leagueId)} />}
      {!here && !league && (
        <T size={12} c="mute">
          From a league that isn’t shown in Monte.
        </T>
      )}
    </CardBox>
  )
}

/** In the open league's chat, the team a message's author runs, when it goes by another name than theirs. */
function useAuthorTeam(leagueId: string | null, m: ChatMessage): string | null {
  const { context, hide } = useApp()
  if (hide || !leagueId || context?.league.league_id !== leagueId) return null
  const team = context.rosters.find(r => r.owner_id === m.authorId)?.team_name
  return team && team.trim().toLowerCase() !== m.author.trim().toLowerCase() ? team : null
}

/** The name a league post's team goes by: the open league's own (hidden with Hide names), else as Sleeper wrote it. */
function useTeamName(leagueId: string | null) {
  const { context, hide } = useApp()
  const here = !!leagueId && context?.league.league_id === leagueId
  return (rosterId: number | null, written: string) => {
    const known = here && rosterId != null ? context?.rosters.find(r => r.roster_id === rosterId) : undefined
    return known?.team_name || (hide ? (rosterId != null ? teamLabel(rosterId) : 'A team') : written || 'A team')
  }
}

/** One team's waiver claim, free-agent move or drop. */
function MoveCard({ e, time, leagueId }: { e: ChatMove; time: string; leagueId: string | null }) {
  const t = useTheme()
  const { context } = useApp()
  const x = useTrade()
  const teamName = useTeamName(leagueId)
  const here = !!leagueId && context?.league.league_id === leagueId
  const value = (id: string) => {
    const asset = here ? x.byId.get(id) : undefined
    return asset ? x.num(asset) : null
  }
  return (
    <CardBox wide label={moveLabel(e)} tone={e.failed ? t.neg : undefined} time={time}>
      <T v="bold" size={13} lines={1}>
        {teamName(e.rosterId, e.team)}
        {e.failed ? ' didn’t get' : ''}
      </T>
      {e.adds.map(p => (
        <AssetRow key={`a${p.id}`} p={p} sign="+" value={value(p.id)} />
      ))}
      {e.drops.map(p => (
        <AssetRow key={`d${p.id}`} p={p} sign="−" value={value(p.id)} />
      ))}
    </CardBox>
  )
}

/**
 * One of Sleeper's own posts in a league chat, as cards: each trade and each team's move on its own,
 * under the post's line when it sums up several. Posts with nothing to draw are a card of their text.
 */
function SystemPost({ m, hide, leagueId }: { m: ChatMessage; hide: boolean; leagueId: string | null }) {
  const a = m.attachment
  const words = messageWords(m)
  const time = chatTime(m.time)
  const teamName = useTeamName(leagueId)
  const box = { gap: 8, marginTop: 10, marginBottom: 4 } as const
  if (a?.kind === 'events')
    return (
      <View style={box}>
        {!!words && (
          <T v="smallSemi" c="ink2" style={{ paddingHorizontal: 4 }}>
            {words}
          </T>
        )}
        {a.events.map(e => (e.kind === 'trade' ? <TradeCard key={`t${e.tx.id}`} a={e} time={time} /> : <MoveCard key={e.id} e={e} time={time} leagueId={leagueId} />))}
      </View>
    )
  if (a?.kind === 'block')
    return (
      <View style={box}>
        <CardBox wide label="On the trade block" time={time}>
          <T v="bold" size={13} lines={1}>
            {teamName(a.rosterId, a.owner)}
          </T>
          <AssetRow p={a.player} />
        </CardBox>
      </View>
    )
  // Names sit in the text itself, so Hide names shows only what kind of post it is.
  const text = hide ? (a?.kind === 'other' ? a.label : 'League update') : words
  if (!text) return null
  return (
    <View style={box}>
      <CardBox wide label={a?.kind === 'other' && !hide ? a.label : 'Sleeper'} time={time}>
        <T size={14}>{text}</T>
      </CardBox>
    </View>
  )
}
