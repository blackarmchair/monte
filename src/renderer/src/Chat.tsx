// Messages: every Sleeper DM and league chat in one inbox, with the open chat beside it. Reading is
// quiet: it doesn't move your read marker in Sleeper (see core chat.ts), so what's new is tracked in
// Monte. Sending a message does mark the chat read there, and "Mark read in Sleeper" does it on its
// own. A trade card shows Monte's values when its league is the open one.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CHAT_IMAGE_TYPES, imageProblem, chatDay, chatTime, mergeLatest, mergeMessages, messageWords, moveLabel, offerStateLabel, REACTION_CHOICES, reactionLabel, seenState, unreadCount, unreadInSleeper, withReaction, type ChatMessage, type ChatMove, type ChatPage, type ChatThread, type ChatTrade as TradeCard } from '@monte/core/chat'
import type { TradeAssetMove } from '@shared/leagueWeek'
import { snowflakeAfter } from '@monte/core/presence'
import { endsIn, pickAssetId } from '@shared/offers'
import { useApp } from './store'
import { useTrade } from './tradeModel'
import { OfferActions } from './LeagueTabs'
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

const SEEN_HINT = 'Seen means they opened this chat in Sleeper after it was sent. Looking at an offer on Sleeper’s trade screen doesn’t count.'
/** How a DM says one of your messages was read, or wasn't. */
const seenText = (state: 'seen' | 'unseen' | null, group: boolean) =>
  state === 'seen' ? (group ? 'Seen by everyone' : 'Seen') : state === 'unseen' ? (group ? 'Not seen by everyone yet' : 'Not seen yet') : null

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
          {t.seen != null && !unread && (
            <span className="small" style={{ flex: 'none', color: t.seen ? 'var(--mute)' : 'var(--ink2)', fontWeight: t.seen ? 400 : 600 }} title={SEEN_HINT}>
              {t.seen ? 'Seen' : 'Not seen'}
            </span>
          )}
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
  const [picture, setPicture] = useState<{ file: File; preview: string; width: number | null; height: number | null } | null>(null)
  const filePick = useRef<HTMLInputElement | null>(null)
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
  // A picture picked (or pasted) and not yet sent: it goes with the next Send.
  const takePicture = async (file: File | null | undefined) => {
    if (!file) return
    setSendError(null)
    const bad = imageProblem({ filename: file.name, filesize: file.size, mimetype: file.type })
    if (bad) return setSendError(bad)
    const preview = URL.createObjectURL(file)
    // The shape, for Sleeper; a picture the browser can't measure still sends.
    const dims = await new Promise<{ width: number; height: number } | null>(done => {
      const img = new Image()
      img.onload = () => done({ width: img.naturalWidth, height: img.naturalHeight })
      img.onerror = () => done(null)
      img.src = preview
    })
    setPicture(old => {
      if (old) URL.revokeObjectURL(old.preview)
      return { file, preview, width: dims?.width ?? null, height: dims?.height ?? null }
    })
  }
  const dropPicture = () =>
    setPicture(old => {
      if (old) URL.revokeObjectURL(old.preview)
      return null
    })
  const send = async () => {
    if ((!draft.trim() && !picture) || sending) return
    setSending(true)
    setSendError(null)
    const r = picture
      ? await window.monte.chatSendPicture(
          ref,
          { filename: picture.file.name || 'picture.png', filesize: picture.file.size, mimetype: picture.file.type, width: picture.width, height: picture.height, bytes: new Uint8Array(await picture.file.arrayBuffer()) },
          draft,
        )
      : await window.monte.chatSend(ref, draft)
    setSending(false)
    // A failure keeps the words and the picture, to send again.
    if (!r.ok) return setSendError(await failed(r))
    dropPicture()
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
    const seen = thread.type === 'dm' && msgs ? seenText(seenState(m, msgs, reads, me), thread.group) : null
    rows.push(
      m.system ? (
        <SystemPost key={m.id} m={m} hide={hide} leagueId={thread.type === 'league' ? thread.id : null} />
      ) : (
        <Message key={m.id} m={m} head={head} hide={hide} seen={seen} leagueId={thread.type === 'league' ? thread.id : null} onReact={(name, on) => void react(m, name, on)} />
      ),
    )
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
        {/* a filter with an on and an off, not a link somewhere */}
        {hasSystem && (
          <button className={`pill${peopleOnly ? ' on' : ''}`} aria-pressed={peopleOnly} title="Hide Sleeper’s own posts (waivers, trades, reports)" onClick={() => setPeopleOnly(v => !v)} style={peopleOnly ? undefined : { background: 'var(--surf2)' }}>
            People only
          </button>
        )}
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
        {picture && (
          <div className="row" style={{ gap: 10, alignItems: 'center', padding: 8, borderRadius: 6, background: 'var(--surf)' }}>
            <img src={picture.preview} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 4 }} />
            <div className="stack" style={{ gap: 2, flex: 1, minWidth: 0 }}>
              <span className="small" style={{ fontWeight: 600 }}>{sending ? 'Sending the picture…' : 'Picture ready to send'}</span>
              <span className="small mute">
                {[picture.width && picture.height ? `${picture.width}×${picture.height}` : null, `${(picture.file.size / 1024 / 1024).toFixed(1)} MB`].filter(Boolean).join(' · ')}
              </span>
            </div>
            <Btn size="sm" label="Remove" disabled={sending} onClick={dropPicture} />
          </div>
        )}
        <div className="row" style={{ gap: 10, alignItems: 'flex-end' }}>
          <input
            ref={filePick}
            type="file"
            accept={CHAT_IMAGE_TYPES.join(',')}
            style={{ display: 'none' }}
            onChange={e => {
              void takePicture(e.target.files?.[0])
              // so picking the same file again still fires
              e.target.value = ''
            }}
          />
          <Btn label="Picture" title="Send a picture: pick a file, or paste one into the message box" disabled={sending} onClick={() => filePick.current?.click()} />
          <textarea
            ref={input}
            className="chat-input"
            rows={1}
            value={draft}
            placeholder={`Message ${title}`}
            aria-label={`Message ${title}`}
            onChange={e => setDraft(e.target.value)}
            onPaste={e => {
              // A copied screenshot or image pastes in as the picture; text pastes as usual.
              const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/'))
              if (!file) return
              e.preventDefault()
              void takePicture(file)
            }}
            onKeyDown={e => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              void send()
            }}
          />
          <Btn kind="primary" label={sending ? 'Sending…' : 'Send'} disabled={sending || (!draft.trim() && !picture)} onClick={() => void send()} />
        </div>
        <span className="small mute">Enter sends, Shift+Enter starts a new line. Paste a picture to send it. Sending marks this chat read in Sleeper.</span>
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

function Message({ m, head, hide, seen, leagueId, onReact }: { m: ChatMessage; head: boolean; hide: boolean; seen: string | null; leagueId: string | null; onReact: (name: string, on: boolean) => void }) {
  const team = useAuthorTeam(leagueId, m)
  const [picking, setPicking] = useState(false)
  const a = m.attachment
  const words = messageWords(m)
  const author = personOf(m.author, hide)
  const bubble = !!words || a?.kind === 'reply'
  return (
    <div className={`chat-msg${m.mine ? ' mine' : ''}${head ? ' head' : ''}`}>
      {!m.mine && <span style={{ width: 36, flex: 'none' }}>{head && <LeagueAvatar name={author} src={hide ? null : m.avatar} size={36} />}</span>}
      <div className="stack chat-col">
        {head && !m.mine && (
          <span className="small" style={{ fontWeight: 700 }}>
            {author} <span className="mute" style={{ fontWeight: 400 }}>· {team ? `${team} · ` : ''}{chatTime(m.time)}</span>
          </span>
        )}
        {bubble && (
          <div className="chat-bubble" title={new Date(m.time).toLocaleString()}>
            {a?.kind === 'reply' && (
              <div className="chat-quote">
                <b>{personOf(a.author, hide)}</b> {a.text}
              </div>
            )}
            <Text text={words} />
            {m.edited && <span style={{ opacity: 0.8, fontSize: 12 }}> (edited)</span>}
          </div>
        )}
        {a?.kind === 'photo' && (
          <a href={a.url} target="_blank" rel="noreferrer" title="Open the picture in your browser">
            <img className="chat-photo" src={a.url} alt="Picture" loading="lazy" style={a.width && a.height && a.width >= 200 ? { aspectRatio: `${a.width} / ${a.height}` } : undefined} />
          </a>
        )}
        {a?.kind === 'trade' && <ChatTrade a={a} seen={seen} />}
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
        {seen && a?.kind !== 'trade' && (
          <span className="small mute" title={SEEN_HINT}>
            {seen}
          </span>
        )}
      </div>
    </div>
  )
}

const TONE = { pos: 'var(--pos)', warn: 'var(--warn)', neg: 'var(--neg)', mute: 'var(--mute)' } as const

/** A player in a card: his face, name and team, Monte's figure for him when it has one, and a +/− when he's being added or dropped. */
function AssetRow({ p, value, sign }: { p: TradeAssetMove; value?: string | null; sign?: '+' | '−' }) {
  const { openPlayer } = useApp()
  return (
    <button className="row chat-asset" onClick={() => openPlayer(p.id, p.name)}>
      {sign && (
        <span className="num" style={{ width: 12, fontWeight: 700, color: sign === '+' ? 'var(--pos)' : 'var(--mute)' }} aria-label={sign === '+' ? 'Added' : 'Dropped'}>
          {sign}
        </span>
      )}
      <Headshot id={p.id} name={p.name} size={28} />
      <span className="stack" style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <span className="trunc" style={{ fontWeight: 600, fontSize: 14 }}>
          {p.name}
        </span>
        <span className="small mute">{[p.pos, p.team].filter(Boolean).join(' · ')}</span>
      </span>
      {value && (
        <span className="num small" style={{ fontWeight: 700 }}>
          {value}
        </span>
      )}
    </button>
  )
}

/** A card's top line: what it is on the left; a read, a seen mark and the time on the right. */
function CardHead({ label, tone, right, time }: { label: string; tone?: string; right?: ReactNode; time?: string }) {
  return (
    <div className="row" style={{ gap: 10, justifyContent: 'space-between' }}>
      <span className="label trunc" style={tone ? { color: tone } : undefined}>
        {label}
      </span>
      <span className="row" style={{ gap: 10, flex: 'none' }}>
        {right}
        {time && <span className="small mute">{time}</span>}
      </span>
    </div>
  )
}

/**
 * A trade's card: both sides, with Monte's values and read when its league is the open one. In a DM
 * it's an offer, and yours says whether it's been seen; in a league chat it's a trade pending or done.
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

function ChatTrade({ a, seen, time }: { a: TradeCard; seen?: string | null; time?: string }) {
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
  // In a league chat (time given) the card is the league's report of a trade; in a DM it's an offer.
  const posted = time != null
  const done = a.tx.status === 'complete'
  // The read is for an offer made to you; your own offers and finished trades just show their values.
  const live = a.state == null || a.state === 'open'
  const read = here && !done && live && me != null && a.tx.creator !== me && a.tx.sides.some(s => s.rosterId === me) && x.byId.size ? x.readOffer(a.tx) : null
  const verb = done ? 'got' : 'gets'
  const ends = a.state === 'open' ? endsIn(a.tx.expiresAt) : null
  useCountdown(a.state === 'open' ? a.tx.expiresAt : null)
  return (
    <div className="chat-trade" style={a.state === 'closed' ? { opacity: 0.7 } : undefined}>
      <CardHead
        label={posted ? (done ? 'Trade completed' : 'Trade pending') : `Trade offer${league && !hide ? ` · ${league.name}` : ''}`}
        time={time}
        right={
          <>
            {read?.label && (
              <span className="small" style={{ fontWeight: 700, color: TONE[read.tone] }} title="Monte's read at today's values.">
                {read.label}
              </span>
            )}
            {a.state && (
              // Never the accent: beside "Open in Sleeper" an orange status read as another link.
              <span className="small" style={{ fontWeight: 700, color: ends === 'Expired' ? 'var(--warn)' : a.state === 'open' ? 'var(--ink)' : a.state === 'done' ? 'var(--pos)' : 'var(--mute)' }} title="Where this offer stands in Sleeper now. The card itself is a record of the offer as it was sent.">
                {ends === 'Expired' ? 'Expired' : `${offerStateLabel(a.state)}${ends ? ` · ${ends.replace('Ends', 'ends')}` : ''}`}
              </span>
            )}
            {seen && (
              <span className="small" style={{ fontWeight: 600, color: seen.startsWith('Not') ? 'var(--ink2)' : 'var(--mute)' }} title={SEEN_HINT}>
                {seen}
              </span>
            )}
          </>
        }
      />
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, sides.length)}, minmax(0,1fr))`, gap: 24 }}>
        {sides.map((s, k) => (
          // a rule between the sides, so a value on the left can't be read against the right side's player
          <div key={s.rosterId} className="stack" style={{ gap: 6, minWidth: 0, ...(k ? { boxShadow: '-12px 0 0 0 var(--surf), -13px 0 0 0 var(--surf2)' } : null) }}>
            <span className="trunc small" style={{ fontWeight: 700 }}>
              {s.rosterId === me ? (done ? 'You got' : 'You get') : `${name(s.rosterId)} ${verb}`}
            </span>
            {s.players.map(p => {
              const asset = here ? x.byId.get(p.id) : undefined
              return <AssetRow key={p.id} p={p} value={asset ? x.num(asset) : null} />
            })}
            {s.picks.map((p, i) => {
              const asset = here ? x.byId.get(pickAssetId(p)) : undefined
              return (
                <div key={i} className="row chat-asset">
                  <span className="stack" style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ fontWeight: 600, fontSize: 14 }}>
                      {p.season} {ORD[p.round] ?? `R${p.round}`}
                    </span>
                    <span className="small mute trunc">{p.orig === s.rosterId ? 'own pick' : `via ${name(p.orig)}`}</span>
                  </span>
                  {asset && <span className="num small" style={{ fontWeight: 700 }}>{x.num(asset)}</span>}
                </div>
              )
            })}
            {s.players.length === 0 && s.picks.length === 0 && <span className="small mute">Nothing</span>}
          </div>
        ))}
      </div>
      {!posted && a.state === 'open' && !!a.tx.id && me != null && <OfferActions t={a.tx} leagueId={a.leagueId} myRosterId={me} here={here} canSwitch={!!league} />}
      {!here && league && <Link label={`Switch to ${hide ? 'that league' : league.name} for Monte’s values`} onClick={() => selectLeague(a.leagueId)} />}
      {!here && !league && <span className="small mute">From a league that isn’t shown in Monte.</span>}
    </div>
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
  const { context } = useApp()
  const x = useTrade()
  const teamName = useTeamName(leagueId)
  const here = !!leagueId && context?.league.league_id === leagueId
  const value = (id: string) => {
    const asset = here ? x.byId.get(id) : undefined
    return asset ? x.num(asset) : null
  }
  return (
    <div className="chat-trade">
      <CardHead label={moveLabel(e)} tone={e.failed ? 'var(--neg)' : undefined} time={time} />
      <span className="trunc small" style={{ fontWeight: 700 }}>
        {teamName(e.rosterId, e.team)}
        {e.failed ? ' didn’t get' : ''}
      </span>
      {e.adds.map(p => (
        <AssetRow key={`a${p.id}`} p={p} sign="+" value={value(p.id)} />
      ))}
      {e.drops.map(p => (
        <AssetRow key={`d${p.id}`} p={p} sign="−" value={value(p.id)} />
      ))}
    </div>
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
  if (a?.kind === 'events')
    return (
      <div className="chat-post">
        {words && <span className="chat-post-head">{words}</span>}
        {a.events.map(e => (e.kind === 'trade' ? <ChatTrade key={`t${e.tx.id}`} a={e} time={time} /> : <MoveCard key={e.id} e={e} time={time} leagueId={leagueId} />))}
      </div>
    )
  if (a?.kind === 'block')
    return (
      <div className="chat-post">
        <div className="chat-trade">
          <CardHead label="On the trade block" time={time} />
          <span className="trunc small" style={{ fontWeight: 700 }}>
            {teamName(a.rosterId, a.owner)}
          </span>
          <AssetRow p={a.player} />
        </div>
      </div>
    )
  // Names sit in the text itself, so Hide names shows only what kind of post it is.
  const text = hide ? (a?.kind === 'other' ? a.label : 'League update') : words
  if (!text) return null
  return (
    <div className="chat-post">
      <div className="chat-trade">
        <CardHead label={a?.kind === 'other' && !hide ? a.label : 'Sleeper'} time={time} />
        <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          <Text text={text} />
        </span>
      </div>
    </div>
  )
}
