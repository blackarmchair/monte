// Messages: every Sleeper DM and league chat in one inbox, with the open chat beside it. Reading is
// quiet: it doesn't move your read marker in Sleeper (see core chat.ts), so what's new is tracked in
// Monte. Sending a message does mark the chat read there, and "Mark read in Sleeper" does it on its
// own. A trade card shows Monte's values when its league is the open one.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { chatDay, chatTime, mergeLatest, mergeMessages, messageWords, REACTION_CHOICES, reactionLabel, seenUpTo, unreadCount, unreadInSleeper, withReaction, type ChatAttachment, type ChatMessage, type ChatPage, type ChatThread } from '@monte/core/chat'
import { snowflakeAfter } from '@monte/core/presence'
import { pickAssetId } from '@shared/offers'
import { useApp } from './store'
import { useTrade } from './tradeModel'
import { teamLabel } from './names'
import { Btn, Empty, ErrorBox, Headshot, LeagueAvatar, Link, Loading, ORD, Seg } from './ui'

/** what's typed and not sent, by chat, so moving between chats doesn't lose it */
const drafts = new Map<string, string>()
/** how tall the message box grows before it scrolls */
const INPUT_MAX_PX = 140

/** how often the inbox and the open chat are read while Messages is on screen */
const INBOX_MS = 30_000
const THREAD_MS = 10_000
/** messages from one person this close together share a heading */
const RUN_MS = 5 * 60 * 1000

type Filter = 'all' | 'dm' | 'league'

export default function Chat() {
  const { chat, settings, guest, hide, openSettings } = useApp()
  const [filter, setFilter] = useState<Filter>('all')
  const connected = !!settings.sleeperLink && !guest
  const { reload } = chat
  useEffect(() => {
    if (!connected) return
    void reload()
    const t = window.setInterval(() => document.visibilityState === 'visible' && void reload(), INBOX_MS)
    return () => window.clearInterval(t)
  }, [connected, reload])

  if (guest) return <Pad><Empty message="Messages are your own, so they're not shown while you're looking at a friend's team." /></Pad>
  if (!settings.sleeperLink)
    return (
      <Pad>
        <div className="card stack" style={{ gap: 12, alignItems: 'flex-start' }}>
          <span style={{ fontWeight: 700 }}>Connect Sleeper to read your messages</span>
          <span className="mute">Your DMs and league chats are read with your Sleeper session. Reading them marks nothing as read; only what you send from here goes to Sleeper.</span>
          <Btn kind="primary" label="Open Settings" onClick={openSettings} />
        </div>
      </Pad>
    )
  if (!chat.inbox) return <Pad>{chat.error ? <ErrorBox message={chat.error} onRetry={() => void reload()} /> : <Loading label="Reading your messages…" />}</Pad>

  const all = chat.inbox.threads
  const threads = all.filter(t => filter === 'all' || t.type === filter)
  const open = all.find(t => t.key === chat.open) ?? null
  return (
    <div className="chat">
      <div className="chat-list">
        <div style={{ padding: '4px 12px 10px' }}>
          <Seg
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all' as const, label: 'All' },
              { value: 'dm' as const, label: 'DMs' },
              { value: 'league' as const, label: 'Leagues' },
            ]}
          />
        </div>
        {chat.error && <div className="small" style={{ color: 'var(--neg)', padding: '0 14px 8px' }}>{chat.error}</div>}
        {chat.inbox.note && <div className="small mute" style={{ padding: '0 14px 8px' }}>{chat.inbox.note}</div>}
        <div className="chat-rows">
          {threads.map(t => (
            <ThreadRow key={t.key} t={t} on={t.key === chat.open} unread={unreadCount(t, settings.chatSeen)} hide={hide} onClick={() => chat.setOpen(t.key)} />
          ))}
          {threads.length === 0 && <div className="mute small" style={{ padding: 14 }}>Nothing here yet.</div>}
        </div>
      </div>
      {open ? (
        <Thread key={open.key} thread={open} />
      ) : (
        <div className="chat-thread" style={{ placeContent: 'center', display: 'grid' }}>
          <div className="stack mute" style={{ gap: 6, textAlign: 'center', maxWidth: 360 }}>
            <span style={{ fontWeight: 700, color: 'var(--ink)' }}>Pick a conversation</span>
            <span className="small">Reading here is quiet: Monte doesn’t mark anything as read in Sleeper, so nobody sees that you’ve looked.</span>
          </div>
        </div>
      )}
    </div>
  )
}

const Pad = ({ children }: { children: ReactNode }) => <div style={{ padding: '4px 32px 40px', maxWidth: 720 }}>{children}</div>

/** Hide names: a chat's title and people without their names. */
const titleOf = (t: ChatThread, hide: boolean) => (!hide ? t.title : t.type === 'league' ? 'League chat' : t.group ? 'Group message' : 'A league-mate')
const personOf = (name: string, hide: boolean) => (hide ? 'A league-mate' : name || 'Someone')

function ThreadRow({ t, on, unread, hide, onClick }: { t: ChatThread; on: boolean; unread: number; hide: boolean; onClick: () => void }) {
  const title = titleOf(t, hide)
  const who = !t.last ? '' : t.last.mine ? 'You: ' : t.group && t.last.author ? `${personOf(t.last.author, hide)}: ` : ''
  return (
    <button className={`chat-row${on ? ' on' : ''}`} onClick={onClick}>
      <LeagueAvatar name={title} src={hide ? null : t.avatar} size={42} />
      <span className="stack" style={{ flex: 1, minWidth: 0, gap: 2, textAlign: 'left' }}>
        <span className="row" style={{ gap: 8 }}>
          <span className="trunc" style={{ flex: 1, fontWeight: unread ? 700 : 600 }}>
            {title}
          </span>
          <span className="small mute" style={{ flex: 'none' }}>
            {t.last ? chatTime(t.last.time) : ''}
          </span>
        </span>
        <span className="row" style={{ gap: 8 }}>
          <span className="trunc small" style={{ flex: 1, color: unread ? 'var(--ink)' : 'var(--mute)' }}>
            {t.last ? `${who}${t.last.text}` : 'No messages yet'}
          </span>
          {unread > 0 && <span className="nav-badge">{t.type === 'league' ? unread : ''}</span>}
        </span>
      </span>
    </button>
  )
}

function Thread({ thread }: { thread: ChatThread }) {
  const { chat, settings, hide, showToast, settingsSaved } = useApp()
  const [draft, setDraftState] = useState(() => drafts.get(thread.key) ?? '')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [marking, setMarking] = useState(false)
  const input = useRef<HTMLTextAreaElement | null>(null)
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null)
  const [reads, setReads] = useState<ChatPage['reads']>([])
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [peopleOnly, setPeopleOnly] = useState(false)
  const box = useRef<HTMLDivElement | null>(null)
  /** follow new messages only while the reader is at the bottom */
  const stick = useRef(true)
  /** the height before older messages were put on top, to keep the reader's place */
  const heightBefore = useRef<number | null>(null)
  const first = useRef(true)
  // Where "new" starts: fixed when the chat opens, so the line doesn't jump as it's read.
  const [newAfter] = useState(() => {
    const mine = settings.chatSeen?.[thread.key]
    const theirs = thread.lastReadId
    return mine && theirs ? (snowflakeAfter(mine, theirs) ? mine : theirs) : mine ?? theirs ?? null
  })
  const ref = useMemo(() => ({ type: thread.type, id: thread.id }), [thread.type, thread.id])

  const read = useCallback(async () => {
    const r = await window.monte.chatThread(ref)
    if (!r.ok) return setError(r.error)
    setError(null)
    setReads(r.value.reads)
    if (first.current) setMore(r.value.more)
    first.current = false
    setMsgs(have => mergeLatest(have ?? [], r.value.messages))
  }, [ref])
  useEffect(() => {
    void read()
    const t = window.setInterval(() => document.visibilityState === 'visible' && void read(), THREAD_MS)
    return () => window.clearInterval(t)
  }, [read])

  const older = async () => {
    if (!msgs?.length || loadingOlder) return
    setLoadingOlder(true)
    const r = await window.monte.chatThread(ref, msgs[0].id)
    setLoadingOlder(false)
    if (!r.ok) return setError(r.error)
    heightBefore.current = box.current?.scrollHeight ?? null
    setMore(r.value.more)
    setMsgs(have => mergeMessages(have ?? [], r.value.messages))
  }

  const setDraft = (text: string) => {
    setDraftState(text)
    if (text) drafts.set(thread.key, text)
    else drafts.delete(thread.key)
  }
  // The box grows with what's typed, up to a few lines.
  useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, INPUT_MAX_PX)}px`
  }, [draft])
  /** A refused session shows as disconnected everywhere, not just here. */
  const failed = async (r: { error: string; needsConnect?: boolean }) => {
    if (r.needsConnect) settingsSaved(await window.monte.getSettings())
    return r.error
  }
  const send = async () => {
    if (!draft.trim() || sending) return
    setSending(true)
    setSendError(null)
    const r = await window.monte.chatSend(ref, draft)
    setSending(false)
    if (!r.ok) return setSendError(await failed(r))
    setDraft('')
    stick.current = true
    setMsgs(have => mergeMessages(have ?? [], [r.value]))
    void read()
    void chat.reload()
  }
  // Shown at once; put back if Sleeper refuses.
  const react = async (m: ChatMessage, name: string, on: boolean) => {
    const apply = (to: boolean) => setMsgs(have => have?.map(x => (x.id === m.id ? withReaction(x, name, to) : x)) ?? have)
    apply(on)
    const r = await window.monte.chatReact(ref, m.id, name, on)
    if (r.ok) return
    apply(!on)
    showToast(await failed(r))
  }
  const markRead = async (id: string) => {
    setMarking(true)
    const r = await window.monte.chatMarkRead(ref, id)
    if (r.ok) await read()
    else showToast(await failed(r))
    setMarking(false)
  }

  const lastId = msgs?.length ? msgs[msgs.length - 1].id : null
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    if (heightBefore.current != null) {
      el.scrollTop += el.scrollHeight - heightBefore.current
      heightBefore.current = null
    } else if (stick.current) el.scrollTop = el.scrollHeight
  }, [msgs, peopleOnly])
  // Seen in Monte, which is all that clears the count here.
  const { markSeen } = chat
  useEffect(() => {
    if (lastId) markSeen(thread.key, lastId)
  }, [lastId, thread.key, markSeen])

  const me = settings.userId ?? ''
  const shown = useMemo(() => (msgs ?? []).filter(m => !peopleOnly || !m.system), [msgs, peopleOnly])
  const seenId = thread.type === 'dm' && msgs ? seenUpTo(msgs, reads, me) : null
  const title = titleOf(thread, hide)
  const hasSystem = !!msgs?.some(m => m.system)
  const behind = !!msgs && unreadInSleeper(msgs, reads, me)

  const rows: ReactNode[] = []
  let prev: ChatMessage | null = null
  let newShown = false
  for (const m of shown) {
    const day = chatDay(m.time)
    const newDay = !prev || chatDay(prev.time) !== day
    if (newDay) rows.push(<div key={`d${m.id}`} className="chat-day">{day}</div>)
    const isNew = !newShown && !m.mine && !m.system && !!newAfter && snowflakeAfter(m.id, newAfter)
    if (isNew) {
      newShown = true
      rows.push(<div key={`n${m.id}`} className="chat-new">New</div>)
    }
    const head = newDay || isNew || !prev || prev.system || prev.authorId !== m.authorId || m.time - prev.time > RUN_MS
    rows.push(<Message key={m.id} m={m} head={head} hide={hide} seen={m.id === seenId ? (thread.group ? 'Seen by everyone' : 'Seen') : null} onReact={(name, on) => void react(m, name, on)} />)
    prev = m
  }

  return (
    <div className="chat-thread">
      <div className="chat-head">
        <LeagueAvatar name={title} src={hide ? null : thread.avatar} size={36} />
        <span className="stack" style={{ flex: 1, minWidth: 0 }}>
          <span className="trunc" style={{ fontWeight: 700 }}>
            {title}
          </span>
          <span className="small mute trunc">
            {thread.type === 'league' ? 'League chat' : thread.group ? `${thread.members.length + 1} people` : 'Direct message'} · reading here isn’t shown in Sleeper
          </span>
        </span>
        {behind && lastId && <Link label={marking ? 'Marking…' : 'Mark read in Sleeper'} disabled={marking} onClick={() => void markRead(lastId)} />}
        {hasSystem && <Link label={peopleOnly ? 'Show Sleeper’s posts' : 'People only'} onClick={() => setPeopleOnly(v => !v)} />}
        <Link label="Open in Sleeper ↗" onClick={() => window.open(thread.type === 'league' ? `https://sleeper.com/leagues/${thread.id}/chat` : 'https://sleeper.com/dms', '_blank')} />
      </div>
      <div
        className="chat-msgs"
        ref={box}
        onScroll={e => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        {error && <ErrorBox message={error} onRetry={() => void read()} />}
        {!msgs && !error && <Loading label="Reading the chat…" />}
        {msgs && more && (
          <div style={{ display: 'grid', placeItems: 'center', padding: '4px 0 10px' }}>
            <Btn size="sm" label={loadingOlder ? 'Reading…' : 'Earlier messages'} disabled={loadingOlder} onClick={() => void older()} />
          </div>
        )}
        {msgs && shown.length === 0 && <div className="mute small" style={{ textAlign: 'center', padding: 24 }}>No messages here yet.</div>}
        {rows}
      </div>
      <div className="chat-foot stack" style={{ gap: 6 }}>
        {sendError && (
          <span className="small" style={{ color: 'var(--neg)' }}>
            {sendError}
          </span>
        )}
        <div className="row" style={{ gap: 10, alignItems: 'flex-end' }}>
          <textarea
            ref={input}
            className="chat-input"
            rows={1}
            value={draft}
            placeholder={`Message ${title}`}
            aria-label={`Message ${title}`}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              void send()
            }}
          />
          <Btn kind="primary" label={sending ? 'Sending…' : 'Send'} disabled={sending || !draft.trim()} onClick={() => void send()} />
        </div>
        <span className="small mute">Enter sends, Shift+Enter starts a new line. Sending marks this chat read in Sleeper.</span>
      </div>
    </div>
  )
}

const URL_RE = /(https?:\/\/[^\s<>]+[^\s<>.,;:!?)\]'"])/g
/** Message text with its web links made clickable (they open in the browser). */
function Text({ text }: { text: string }) {
  const parts = text.split(URL_RE)
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <a key={i} href={p} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline', overflowWrap: 'anywhere' }}>
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </>
  )
}

function Message({ m, head, hide, seen, onReact }: { m: ChatMessage; head: boolean; hide: boolean; seen: string | null; onReact: (name: string, on: boolean) => void }) {
  const [picking, setPicking] = useState(false)
  const a = m.attachment
  const words = messageWords(m)
  if (m.system)
    return (
      <div className="chat-sys">
        {words.text && <span>{words.text}</span>}
        {words.lines.map((l, i) => (
          <span key={i}>{hide ? l.replace(/^[^:]*:/, 'A team:') : l}</span>
        ))}
        <span style={{ opacity: 0.7 }}>{chatTime(m.time)}</span>
      </div>
    )
  const author = personOf(m.author, hide)
  const bubble = !!words.text || a?.kind === 'reply'
  return (
    <div className={`chat-msg${m.mine ? ' mine' : ''}${head ? ' head' : ''}`}>
      {!m.mine && <span style={{ width: 36, flex: 'none' }}>{head && <LeagueAvatar name={author} src={hide ? null : m.avatar} size={36} />}</span>}
      <div className="stack chat-col">
        {head && !m.mine && (
          <span className="small" style={{ fontWeight: 700 }}>
            {author} <span className="mute" style={{ fontWeight: 400 }}>· {chatTime(m.time)}</span>
          </span>
        )}
        {bubble && (
          <div className="chat-bubble" title={new Date(m.time).toLocaleString()}>
            {a?.kind === 'reply' && (
              <div className="chat-quote">
                <b>{personOf(a.author, hide)}</b> {a.text}
              </div>
            )}
            <Text text={words.text} />
            {m.edited && <span style={{ opacity: 0.6, fontSize: 12 }}> (edited)</span>}
          </div>
        )}
        {a?.kind === 'photo' && (
          <a href={a.url} target="_blank" rel="noreferrer" title="Open the picture in your browser">
            <img className="chat-photo" src={a.url} alt="Picture" loading="lazy" style={a.width && a.height ? { aspectRatio: `${a.width} / ${a.height}` } : undefined} />
          </a>
        )}
        {a?.kind === 'trade' && <ChatTrade a={a} />}
        {words.lines.length > 0 && <div className="chat-bubble">{words.lines.map((l, i) => <div key={i}>{l}</div>)}</div>}
        {a?.kind === 'other' && <div className="chat-bubble mute">{a.label} (open in Sleeper to see it)</div>}
        {(m.reactions.length > 0 || picking) && (
          <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {m.reactions.map(r => (
              <button key={r.name} className={`chat-react${r.mine ? ' mine' : ''}`} title={r.mine ? 'Take your reaction back' : 'React with this too'} onClick={() => onReact(r.name, !r.mine)}>
                {reactionLabel(r.name)} {r.count}
              </button>
            ))}
            {picking &&
              REACTION_CHOICES.filter(n => !m.reactions.some(r => r.name === n)).map(n => (
                <button
                  key={n}
                  className="chat-react pick"
                  aria-label={`React ${n}`}
                  onClick={() => {
                    setPicking(false)
                    onReact(n, true)
                  }}
                >
                  {reactionLabel(n)}
                </button>
              ))}
          </span>
        )}
        <button className="chat-add" aria-label={picking ? 'Close reactions' : 'React'} title={picking ? 'Close' : 'React'} onClick={() => setPicking(v => !v)}>
          {picking ? '×' : '+'}
        </button>
        {m.mine && head && !seen && <span className="small mute">{chatTime(m.time)}</span>}
        {seen && <span className="small mute">{seen}</span>}
      </div>
    </div>
  )
}

const TONE = { pos: 'var(--pos)', warn: 'var(--warn)', neg: 'var(--neg)', mute: 'var(--mute)' } as const

/** A trade offer's card: both sides, with Monte's values and read when its league is the open one. */
function ChatTrade({ a }: { a: Extract<ChatAttachment, { kind: 'trade' }> }) {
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
  return (
    <div className="chat-trade">
      <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}>
        <span className="label">Trade offer{league && !hide ? ` · ${league.name}` : ''}</span>
        {read?.label && (
          <span className="small" style={{ fontWeight: 700, color: TONE[read.tone] }} title="Monte's read at today's values. The offer may no longer be open.">
            {read.label}
          </span>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, sides.length)}, minmax(0,1fr))`, gap: 14 }}>
        {sides.map(s => (
          <div key={s.rosterId} className="stack" style={{ gap: 6, minWidth: 0 }}>
            <span className="trunc small" style={{ fontWeight: 700 }}>
              {s.rosterId === me ? 'You get' : `${name(s.rosterId)} gets`}
            </span>
            {s.players.map(p => {
              const asset = here ? x.byId.get(p.id) : undefined
              return (
                <button key={p.id} className="row chat-asset" onClick={() => openPlayer(p.id, p.name)}>
                  <Headshot id={p.id} name={p.name} size={28} />
                  <span className="stack" style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <span className="trunc" style={{ fontWeight: 600, fontSize: 14 }}>
                      {p.name}
                    </span>
                    <span className="small mute">{[p.pos, p.team].filter(Boolean).join(' · ')}</span>
                  </span>
                  {asset && <span className="num small" style={{ fontWeight: 700 }}>{x.num(asset)}</span>}
                </button>
              )
            })}
            {s.picks.map((p, i) => {
              const asset = here ? x.byId.get(pickAssetId(p)) : undefined
              return (
                <div key={i} className="row chat-asset">
                  <span className="stack" style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ fontWeight: 600, fontSize: 14 }}>
                      {p.season} {ORD[p.round] ?? `R${p.round}`}
                    </span>
                    <span className="small mute trunc">{p.orig === s.rosterId ? 'own' : `via ${name(p.orig)}`}</span>
                  </span>
                  {asset && <span className="num small" style={{ fontWeight: 700 }}>{x.num(asset)}</span>}
                </div>
              )
            })}
            {s.players.length === 0 && s.picks.length === 0 && <span className="small mute">Nothing</span>}
          </div>
        ))}
      </div>
      {!here && league && <Link label={`Switch to ${hide ? 'that league' : league.name} for Monte’s values`} onClick={() => selectLeague(a.leagueId)} />}
      {!here && !league && <span className="small mute">From a league that isn’t shown in Monte.</span>}
    </div>
  )
}
