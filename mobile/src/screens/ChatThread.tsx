// One chat: a DM or a league's chat, newest at the bottom. Reading sends no read receipt (see core
// chat.ts); sending a message marks the chat read in Sleeper, and "Mark read" does it on its own.
// Hold a message to react. A trade card shows Monte's values when its league is the open one.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppState, FlatList, Linking, Pressable, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import { useFocusEffect } from 'expo-router'
import { chatDay, chatTime, mergeLatest, mergeMessages, messageWords, REACTION_CHOICES, reactionLabel, seenUpTo, unreadInSleeper, withReaction, type ChatAttachment, type ChatMessage, type ChatPage, type ChatThread as Thread } from '@monte/core/chat'
import { pickAssetId } from '@monte/core/offers'
import { snowflakeAfter } from '@monte/core/presence'
import { teamLabel } from '@monte/core/names'
import { monte } from '@/lib/monte'
import { useApp } from '@/lib/store'
import { useTrade } from '@/lib/trade'
import AppHeader from '@/ui/AppHeader'
import { Btn, ErrorBox, Headshot, LeagueAvatar, Loading, ORD, Screen, T, teamInitials, toneColor, useKeyboardHeight } from '@/ui/kit'
import { TAB_H, useOverlay } from '@/ui/overlay'
import { font, useTheme } from '@/ui/theme'
import { chatPerson, chatTitle } from './Messages'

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

function Body({ thread, hide }: { thread: Thread; hide: boolean }) {
  const t = useTheme()
  const { chat, settings, setSettings } = useApp()
  const { showToast } = useOverlay()
  const insets = useSafeAreaInsets()
  const kb = useKeyboardHeight()
  const [draft, setDraftState] = useState(() => drafts.get(thread.key) ?? '')
  const [sending, setSending] = useState(false)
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
  const send = async () => {
    if (!draft.trim() || sending) return
    setSending(true)
    setSendError(null)
    const r = await monte.chatSend(ref, draft)
    setSending(false)
    if (!r.ok) return setSendError(failed(r))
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
  const seenId = thread.type === 'dm' && msgs ? seenUpTo(msgs, reads, me) : null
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
      out.push({ key: m.id, kind: 'msg', m, head, seen: m.id === seenId ? (thread.group ? 'Seen by everyone' : 'Seen') : null })
      prev = m
    }
    return out.reverse()
  }, [msgs, peopleOnly, seenId, thread.group, newAfter])

  const title = chatTitle(thread, hide)
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <AppHeader
        title={title}
        sub={`${thread.type === 'league' ? 'League chat' : thread.group ? `${thread.members.length + 1} people` : 'Direct message'} · not marked read in Sleeper`}
        right={
          <>
            {behind && !!lastId && (
              <Pressable onPress={() => void markRead(lastId)} disabled={marking} hitSlop={8} style={{ minHeight: 40, justifyContent: 'center', paddingLeft: 8, opacity: marking ? 0.5 : 1 }} accessibilityLabel="Mark read in Sleeper">
                <T v="bold" size={13} c="acc">
                  Mark read
                </T>
              </Pressable>
            )}
            {hasSystem && (
              <Pressable onPress={() => setPeopleOnly(v => !v)} hitSlop={8} style={{ minHeight: 40, justifyContent: 'center', paddingLeft: 8 }}>
                <T v="bold" size={13} c="acc">
                  {peopleOnly ? 'Show all' : 'People only'}
                </T>
              </Pressable>
            )}
          </>
        }
      />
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
            item.kind === 'msg' ? (
              <Message
                m={item.m}
                head={item.head}
                seen={item.seen}
                hide={hide}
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
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            multiline
            placeholder={`Message ${title}`}
            placeholderTextColor={t.mute}
            accessibilityLabel={`Message ${title}`}
            style={{ flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, borderRadius: 22, backgroundColor: t.surf2, color: t.ink, fontFamily: font.sans, fontSize: 16 }}
          />
          <Btn kind="primary" label={sending ? 'Sending…' : 'Send'} disabled={sending || !draft.trim()} onPress={() => void send()} />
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
  return <View style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 16, backgroundColor: mine ? t.acc : t.surf2, maxWidth: '100%' }}>{children}</View>
}

function Message(props: { m: ChatMessage; head: boolean; seen: string | null; hide: boolean; picking: boolean; onPick: () => void; onReact: (name: string, on: boolean) => void }) {
  const { m, head, seen, hide, picking, onPick, onReact } = props
  const t = useTheme()
  const a = m.attachment
  const words = messageWords(m)
  if (m.system)
    return (
      <View style={{ alignItems: 'center', paddingVertical: 6, paddingHorizontal: 12, gap: 1 }}>
        {!!words.text && (
          <T size={12} c="mute" style={{ textAlign: 'center' }}>
            {words.text}
          </T>
        )}
        {words.lines.map((l, i) => (
          <T key={i} size={12} c="mute" style={{ textAlign: 'center' }}>
            {hide ? l.replace(/^[^:]*:/, 'A team:') : l}
          </T>
        ))}
        <T size={11} c="mute" style={{ opacity: 0.7 }}>
          {chatTime(m.time)}
        </T>
      </View>
    )
  const author = chatPerson(m.author, hide)
  const ink = m.mine ? t.accInk : t.ink
  const photoW = a?.kind === 'photo' ? Math.min(240, a.width ?? 240) : 0
  return (
    <View style={{ flexDirection: 'row', gap: 8, justifyContent: m.mine ? 'flex-end' : 'flex-start', marginTop: head ? 10 : 3 }}>
      {!m.mine && <View style={{ width: 32 }}>{head && <LeagueAvatar label={teamInitials(author)} src={hide ? null : m.avatar} size={32} />}</View>}
      <Pressable onLongPress={onPick} delayLongPress={300} accessibilityHint="Hold to react" style={{ maxWidth: a?.kind === 'trade' ? '100%' : '80%', flexShrink: 1, gap: 4, alignItems: m.mine ? 'flex-end' : 'flex-start' }}>
        {head && !m.mine && (
          <T size={12} c="mute">
            <T v="bold" size={12}>
              {author}
            </T>
            {` · ${chatTime(m.time)}`}
          </T>
        )}
        {(!!words.text || a?.kind === 'reply') && (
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
            <Words text={words.text} color={ink} />
            {m.edited && (
              <T size={11} color={ink} style={{ opacity: 0.6 }}>
                edited
              </T>
            )}
          </Bubble>
        )}
        {a?.kind === 'photo' && (
          <Pressable onPress={() => void Linking.openURL(a.url)} accessibilityLabel="Open the picture">
            <Image
              source={a.url}
              style={{ width: photoW, aspectRatio: a.width && a.height ? a.width / a.height : 1, maxHeight: 320, borderRadius: 14, backgroundColor: t.surf2 }}
              contentFit="cover"
              cachePolicy="disk"
            />
          </Pressable>
        )}
        {a?.kind === 'trade' && <TradeCard a={a} />}
        {words.lines.length > 0 && (
          <Bubble mine={m.mine}>
            {words.lines.map((l, i) => (
              <T key={i} size={14} color={ink}>
                {l}
              </T>
            ))}
          </Bubble>
        )}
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
                style={{ paddingVertical: 3, paddingHorizontal: 9, borderRadius: 12, backgroundColor: r.mine ? t.accTint : t.surf2, borderWidth: 1, borderColor: r.mine ? t.acc : 'transparent' }}
              >
                <T size={13}>
                  {reactionLabel(r.name)} {r.count}
                </T>
              </Pressable>
            ))}
            {picking &&
              REACTION_CHOICES.filter(n => !m.reactions.some(r => r.name === n)).map(n => (
                <Pressable key={n} onPress={() => onReact(n, true)} hitSlop={4} accessibilityLabel={`React ${n}`} style={{ paddingVertical: 5, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, borderColor: t.surf2 }}>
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
        {!!seen && (
          <T size={11} c="mute">
            {seen}
          </T>
        )}
      </Pressable>
    </View>
  )
}

/** A trade offer's card: one side under the other, with Monte's values and read when its league is the open one. */
function TradeCard({ a }: { a: Extract<ChatAttachment, { kind: 'trade' }> }) {
  const t = useTheme()
  const { context, leagues, selectLeague, openPlayer, hide } = useApp()
  const x = useTrade()
  const here = context?.league.league_id === a.leagueId
  const me = here ? context?.myRosterId ?? a.myRosterId : a.myRosterId
  const league = leagues.find(l => l.league_id === a.leagueId)
  // The open league's own names (already hidden when Hide names is on); the card's for any other league.
  const name = (rid: number) => {
    const known = here ? context?.rosters.find(r => r.roster_id === rid) : undefined
    return (known && (x.byId.size ? x.teamName(rid) : known.display_name)) || (hide ? teamLabel(rid) : a.names[rid] ?? teamLabel(rid))
  }
  const sides = [...a.tx.sides].sort((p, q) => Number(q.rosterId === me) - Number(p.rosterId === me))
  // The read is for an offer made to you; your own offers just show their values.
  const read = here && me != null && a.tx.creator !== me && x.byId.size ? x.readOffer(a.tx) : null
  const row = { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 10, backgroundColor: t.card } as const
  return (
    <View style={{ width: 300, maxWidth: '100%', gap: 10, padding: 12, borderRadius: 16, backgroundColor: t.surf, borderWidth: 1, borderColor: t.surf2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T v="label" lines={1} style={{ flex: 1 }}>
          Trade offer{league ? ` · ${league.name}` : ''}
        </T>
        {!!read?.label && (
          <T v="bold" size={13} color={toneColor(t, read.tone)}>
            {read.label}
          </T>
        )}
      </View>
      {sides.map(s => (
        <View key={s.rosterId} style={{ gap: 6 }}>
          <T v="bold" size={13} lines={1}>
            {s.rosterId === me ? 'You get' : `${name(s.rosterId)} gets`}
          </T>
          {s.players.map(p => {
            const asset = here ? x.byId.get(p.id) : undefined
            return (
              <Pressable key={p.id} onPress={() => openPlayer(p.id, p.name)} style={row}>
                <Headshot id={p.id} name={p.name} size={28} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T v="semi" size={14} lines={1}>
                    {p.name}
                  </T>
                  <T size={12} c="mute">
                    {[p.pos, p.team].filter(Boolean).join(' · ')}
                  </T>
                </View>
                {asset && (
                  <T v="bold" size={13} num>
                    {x.num(asset)}
                  </T>
                )}
              </Pressable>
            )
          })}
          {s.picks.map((p, i) => {
            const asset = here ? x.byId.get(pickAssetId(p)) : undefined
            return (
              <View key={i} style={row}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T v="semi" size={14}>
                    {p.season} {ORD[p.round] ?? `R${p.round}`}
                  </T>
                  <T size={12} c="mute" lines={1}>
                    {p.orig === s.rosterId ? 'own' : `via ${name(p.orig)}`}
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
      {!here && league && <Btn kind="link" label={`Switch to ${league.name} for Monte’s values`} onPress={() => selectLeague(a.leagueId)} />}
      {!here && !league && (
        <T size={12} c="mute">
          From a league that isn’t shown in Monte.
        </T>
      )}
    </View>
  )
}
