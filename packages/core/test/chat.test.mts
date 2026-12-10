import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatNewsMessage, withOfferStates, offerStateLabel, cleanText, diffChat, fetchThread, mergeLatest, markRead, sendMessage, sendPicture, SLEEPER_UPLOAD, setReaction, unreadInSleeper, withReaction, leagueThread, mergeMessages, messageWords, eventsFrom, moveLabel, seenBy, seenState, fetchDms, parseDm, parseMessage, seenUpTo, sortThreads, tradeFromCard, unreadCount, type ChatMessage } from '../src/chat.ts'

const ME = '100'

test('cleanText decodes entities and drops the mention and link brackets', () => {
  assert.equal(cleanText('&lt;@taj&gt; has proposed a trade in Fam via &lt;otcffb.com&gt;'), '@taj has proposed a trade in Fam via otcffb.com')
  assert.equal(cleanText('<@taj> can&#39;t get much worse &amp; &quot;worse&quot;'), '@taj can\'t get much worse & "worse"')
  assert.equal(cleanText('see <https://github.com/x/y> now'), 'see https://github.com/x/y now')
  assert.equal(cleanText('3 < 5 and 7 > 2'), '3 < 5 and 7 > 2')
  assert.equal(cleanText(null), '')
  assert.equal(cleanText({ en: 'hi' }), 'hi')
})

const dm = (o: Record<string, unknown> = {}) => ({
  dm_id: '900',
  dm_type: 'single',
  title: 'sam',
  last_author_id: '200',
  last_author_display_name: 'sam',
  last_message_id: '5000',
  last_message_text: 'you up?',
  last_message_time: 1700000000000,
  last_read_id: '4000',
  recent_users: [
    { user_id: ME, display_name: 'me', avatar: 'a1' },
    { user_id: '200', display_name: 'sam', avatar: 'a2' },
  ],
  ...o,
})

test('a DM row: the other person, the last message, and whether it is new', () => {
  const t = parseDm(dm(), ME)!
  assert.equal(t.key, 'dm:900')
  assert.equal(t.title, 'sam')
  assert.equal(t.avatar, 'https://sleepercdn.com/avatars/thumbs/a2')
  assert.deepEqual(t.members.map(m => m.userId), ['200'])
  assert.equal(t.group, false)
  assert.equal(t.last?.text, 'you up?')
  assert.deepEqual(t.fresh, ['5000'])
  assert.equal(unreadCount(t, undefined), 1)
  // seen in Monte, though the marker in Sleeper has not moved
  assert.equal(unreadCount(t, { 'dm:900': '5000' }), 0)
  assert.equal(unreadCount(t, { 'dm:900': '4500' }), 1)
})

test('a DM is not new when you wrote last, or Sleeper already has it read', () => {
  assert.deepEqual(parseDm(dm({ last_author_id: ME }), ME)!.fresh, [])
  assert.deepEqual(parseDm(dm({ last_read_id: '5000' }), ME)!.fresh, [])
})

test('a deleted DM is dropped; a hidden one comes back with a newer message', () => {
  assert.equal(parseDm(dm({ deleted_at: '1' }), ME), null)
  assert.equal(parseDm(dm({ hidden_at: '6000' }), ME), null)
  assert.ok(parseDm(dm({ hidden_at: '4500' }), ME))
})

test('a trade card with no words still says what it is', () => {
  const t = parseDm(dm({ last_message_text: '', last_message_attachment: { type: 'trade_dm', data: {} } }), ME)!
  assert.equal(t.last?.text, 'Trade offer')
  assert.equal(parseDm(dm({ last_message_text: '<@me> has proposed a trade in Fam', last_message_attachment: { type: 'trade_dm', data: {} } }), ME)!.last?.text, 'Trade offer')
})

test('a league chat counts new messages from people, not system posts or your own', () => {
  const ms = [
    { message_id: '50', author_id: '1', author_is_bot: true, text: 'A player was claimed off waivers.', created: 5 },
    { message_id: '40', author_id: '200', author_display_name: 'sam', text: 'lol', created: 4 },
    { message_id: '30', author_id: ME, author_display_name: 'me', text: 'ha', created: 3 },
    { message_id: '20', author_id: '300', author_display_name: 'al', text: 'old', created: 2 },
  ]
  const t = leagueThread({ league_id: '77', name: 'Fam', avatar: null }, ms, [{ user_id: ME, last_read_id: '25' }], ME)
  assert.equal(t.key, 'league:77')
  assert.deepEqual(t.fresh, ['40'])
  assert.equal(t.last?.text, 'A player was claimed off waivers.')
  assert.equal(unreadCount(t, { 'league:77': '40' }), 0)
  // never read in Sleeper: everything from other people is new
  assert.deepEqual(leagueThread({ league_id: '77' }, ms, [], ME).fresh, ['40', '20'])
})

test('threads sort by latest activity, empty chats last', () => {
  const a = parseDm(dm({ dm_id: '1', last_message_time: 10 }), ME)!
  const b = parseDm(dm({ dm_id: '2', last_message_time: 30 }), ME)!
  const c = leagueThread({ league_id: '3' }, [], [], ME)
  assert.deepEqual(sortThreads([a, c, b]).map(t => t.id), ['2', '1', '3'])
})

const card = {
  league_id: '77',
  status: 'proposed',
  transaction_id: '8000',
  transactions_by_roster: JSON.stringify({
    2: { adds: [{ player_id: '7523', first_name: 'Trevor', last_name: 'Lawrence', position: 'QB', team: 'JAX' }], added_picks: [], user: { user_id: ME, display_name: 'me' } },
    5: { adds: [], added_picks: [{ season: '2027', round: 1, roster_id: 2 }], user: { user_id: '200', display_name: 'sam' } },
  }),
}

test('a trade card becomes the trade the other screens draw', () => {
  const t = tradeFromCard(card, '200', 123, ME)!
  assert.equal(t.leagueId, '77')
  assert.equal(t.myRosterId, 2)
  assert.equal(t.tx.creator, 5)
  assert.equal(t.tx.id, '8000')
  assert.deepEqual(t.names, { 2: 'me', 5: 'sam' })
  assert.deepEqual(t.tx.sides.find(s => s.rosterId === 2)!.players, [{ id: '7523', name: 'Trevor Lawrence', pos: 'QB', team: 'JAX' }])
  assert.deepEqual(t.tx.sides.find(s => s.rosterId === 5)!.picks, [{ season: '2027', round: 1, orig: 2 }])
  assert.equal(tradeFromCard({ league_id: '77', transactions_by_roster: 'not json' }, '200', 1), null)
})

test('messages: attachments by kind, system posts, reactions', () => {
  const trade = parseMessage({ message_id: '1', author_id: '200', author_display_name: 'sam', created: 9, text: '&lt;@sam&gt; has proposed a trade', attachment: { type: 'trade_dm', data: card } }, ME)
  assert.equal(trade.attachment?.kind, 'trade')
  assert.equal(trade.text, '@sam has proposed a trade')
  assert.equal(trade.mine, false)
  const photo = parseMessage({ message_id: '2', author_id: ME, text: '', attachment: { type: 'photo', data: { url: 'https://sleepercdn.com/uploads/x.jpg', width: '303', height: '400' } } }, ME)
  assert.deepEqual(photo.attachment, { kind: 'photo', url: 'https://sleepercdn.com/uploads/x.jpg', width: 303, height: 400 })
  assert.equal(photo.mine, true)
  // A GIF's `url` is a tiny preview: the full file is shown, the preview's size kept for its shape.
  const gif = parseMessage({ message_id: '9', author_id: ME, text: '', attachment: { type: 'gif', data: { url: 'https://sleepercdn.com/uploads/g.gif', url_original: 'https://sleepercdn.com/uploads/g_original.gif', width: '20', height: '15' } } }, ME)
  assert.deepEqual(gif.attachment, { kind: 'photo', url: 'https://sleepercdn.com/uploads/g_original.gif', width: 20, height: 15 })
  const reply = parseMessage({ message_id: '3', author_id: '200', text: 'yes', reactions: { like: 2, sad: 0 }, attachment: { type: 'reply', data: { displayName: 'me', text: 'It&#39;ll work' } } }, ME)
  assert.deepEqual(reply.attachment, { kind: 'reply', author: 'me', text: "It'll work" })
  assert.deepEqual(reply.reactions, [{ name: 'like', count: 2, mine: false }])
  const sys = parseMessage({ message_id: '4', author_id: '1', author_is_bot: true, text: 'The weekly report is ready to view!', attachment: { type: 'league_report', data: {} } }, ME)
  assert.equal(sys.system, true)
  assert.deepEqual(sys.attachment, { kind: 'other', label: 'Weekly report' })
  // a link that is not https is never shown as a picture
  assert.equal(parseMessage({ message_id: '5', attachment: { type: 'photo', data: { url: 'javascript:alert(1)' } } }, ME).attachment?.kind, 'other')
})

const waivers = [
  { type: 'waiver', transaction_id: 't1', transactions_by_roster: { 8: { adds: [{ player_id: '4972', first_name: 'Mason', last_name: 'Rudolph', position: 'QB', team: 'PIT' }], drops: [{ player_id: '11557', first_name: 'Joe', last_name: 'Milton', position: 'QB', team: 'PHI' }], settings: { waiver_bid: 7 }, status: 'complete', user: { display_name: 'sully' } } } },
  { type: 'waiver', transaction_id: 't2', transactions_by_roster: { 3: { adds: [{ player_id: '99', first_name: 'A', last_name: 'B', position: 'WR', team: 'NYJ' }], drops: [], settings: { waiver_bid: 0 }, status: 'failed', user: { display_name: 'al' } } } },
  { type: 'free_agent', transaction_id: 't3', transactions_by_roster: { 3: { adds: [], drops: [{ player_id: '12', first_name: 'C', last_name: 'D', position: 'RB', team: 'DAL' }], status: 'complete', user: { display_name: 'al' } } } },
]
const leagueTrade = {
  type: 'trade',
  transaction_id: 't9',
  transactions_by_roster: {
    1: { adds: [{ player_id: '7', first_name: 'Drake', last_name: 'Maye', position: 'QB', team: 'NE' }], added_picks: [], status: 'complete', user: { user_id: ME, display_name: 'me' } },
    7: { adds: [], added_picks: [{ season: '2027', round: 2, roster_id: 1 }], status: 'complete', user: { user_id: '200', display_name: 'sam' } },
  },
}

test('a transactions post becomes separate events: each team\u2019s move, and each trade as a trade', () => {
  const ev = eventsFrom([...waivers, leagueTrade], '77', 5, ME)
  assert.deepEqual(ev.map(e => e.kind), ['move', 'move', 'move', 'trade'])
  const [claim, failed, drop, trade] = ev as any[]
  assert.deepEqual(
    { id: claim.id, type: claim.type, rosterId: claim.rosterId, team: claim.team, bid: claim.bid, failed: claim.failed },
    { id: 't1:8', type: 'waiver', rosterId: 8, team: 'sully', bid: 7, failed: false },
  )
  assert.deepEqual(claim.adds, [{ id: '4972', name: 'Mason Rudolph', pos: 'QB', team: 'PIT' }])
  assert.deepEqual(claim.drops, [{ id: '11557', name: 'Joe Milton', pos: 'QB', team: 'PHI' }])
  assert.equal(moveLabel(claim), 'Waiver claim · $7')
  assert.equal(failed.failed, true)
  assert.equal(failed.bid, null)
  assert.equal(moveLabel(failed), 'Claim failed')
  assert.equal(moveLabel(drop), 'Dropped')
  assert.equal(moveLabel({ ...drop, adds: claim.adds }), 'Free agent')
  // the trade: this league, done, your side known, nobody as its sender
  assert.equal(trade.leagueId, '77')
  assert.equal(trade.tx.status, 'complete')
  assert.equal(trade.tx.creator, null)
  assert.equal(trade.myRosterId, 1)
  assert.deepEqual(trade.tx.sides.find((x: any) => x.rosterId === 7).picks, [{ season: '2027', round: 2, orig: 1 }])
  // a pending one is still an offer on the table
  const pending = eventsFrom([{ ...leagueTrade, transactions_by_roster: { 1: { ...leagueTrade.transactions_by_roster[1], status: 'pending' }, 7: leagueTrade.transactions_by_roster[7] } }], '77', 5)
  assert.equal((pending[0] as any).tx.status, 'proposed')
  assert.deepEqual(eventsFrom(null, '77', 5), [])
})

test('a league post carries its league from the message, and a trade-block post its player', () => {
  const post = parseMessage({ message_id: '1', parent_id: '77', author_is_bot: true, text: 'A trade has been completed.', attachment: { type: 'transactions', data: [leagueTrade] } }, ME)
  assert.equal(post.attachment?.kind, 'events')
  assert.equal((post.attachment as any).events[0].leagueId, '77')
  const block = parseMessage({ message_id: '2', author_is_bot: true, text: 'NoSkill put a player on the trade block: J. Jeudy (WR - CLE)', attachment: { type: 'trade_block_player', data: { owner: { display_name: 'NoSkill' }, roster: { roster_id: 5 }, player: { player_id: '6783', first_name: 'Jerry', last_name: 'Jeudy', position: 'WR', team: 'CLE' } } } }, ME)
  assert.deepEqual(block.attachment, { kind: 'block', owner: 'NoSkill', rosterId: 5, player: { id: '6783', name: 'Jerry Jeudy', pos: 'WR', team: 'CLE' } })
  assert.equal(messageWords(block), '')
})

test('words are not said twice: a trade card, a post its cards already tell', () => {
  const trade = parseMessage({ message_id: '1', author_id: '200', text: '&lt;@sam&gt; has proposed a trade in Fam', attachment: { type: 'trade_dm', data: card } }, ME)
  assert.equal(messageWords(trade), '')
  const one = parseMessage({ message_id: '2', author_is_bot: true, text: 'al made a roster move: Dropped C. D (RB - DAL)', attachment: { type: 'transactions', data: [waivers[2]] } }, ME)
  assert.equal(messageWords(one), '')
  const several = parseMessage({ message_id: '3', author_is_bot: true, text: '2 new waiver claims have been processed.', attachment: { type: 'transactions', data: waivers } }, ME)
  assert.equal(messageWords(several), '2 new waiver claims have been processed.')
  const report = parseMessage({ message_id: '4', author_is_bot: true, text: 'The weekly report is ready to view!', attachment: { type: 'league_report', data: {} } }, ME)
  assert.equal(messageWords(report), 'The weekly report is ready to view!')
  assert.equal(messageWords(parseMessage({ message_id: '5', author_id: '200', text: 'hey' }, ME)), 'hey')
})

const msg = (id: string, mine = false): ChatMessage => ({ id, authorId: mine ? ME : '200', author: '', avatar: null, system: false, mine, time: Number(id), edited: false, text: id, reactions: [], attachment: null })

test('pages merge without repeats, oldest first, by id length then digits', () => {
  const out = mergeMessages([msg('90'), msg('100')], [msg('100'), msg('8'), msg('110')])
  assert.deepEqual(out.map(m => m.id), ['8', '90', '100', '110'])
})

test('Seen sits on your newest message every other reader has reached', () => {
  const ms = [msg('10', true), msg('20'), msg('30', true), msg('40', true)]
  assert.equal(seenUpTo(ms, [{ userId: ME, lastReadId: '40' }, { userId: '200', lastReadId: '30' }], ME), '30')
  assert.equal(seenUpTo(ms, [{ userId: '200', lastReadId: '40' }, { userId: '300', lastReadId: '15' }], ME), '10')
  assert.equal(seenUpTo(ms, [{ userId: ME, lastReadId: '40' }], ME), null)
  assert.equal(seenUpTo(ms, [{ userId: '200', lastReadId: '5' }], ME), null)
})

test('a thread page asks for messages and receipts, never a read receipt of its own', async () => {
  const sent: any[] = []
  const fetchFn = (async (_url: string, init: any) => {
    sent.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ data: { messages: [{ message_id: '2', author_id: '200', text: 'b', created: 2 }, { message_id: '1', author_id: ME, text: 'a', created: 1 }], read_receipts: [{ user_id: '200', last_read_id: '1' }] } }), { status: 200 })
  }) as unknown as typeof fetch
  const page = await fetchThread({ type: 'dm', id: '900' }, ME, 'tok', '50', fetchFn)
  assert.deepEqual(page.messages.map(m => m.id), ['1', '2'])
  assert.equal(page.more, false)
  assert.deepEqual(page.reads, [{ userId: '200', lastReadId: '1' }])
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].variables, { p: '900', b: '50' })
  assert.match(sent[0].query, /read_receipts\(parent_type: "dm"/)
  assert.doesNotMatch(sent[0].query, /mutation|create_read_receipt/)
  await assert.rejects(() => fetchThread({ type: 'dm', id: '9"0' }, ME, 'tok', undefined, fetchFn), /Not a Sleeper id/)
})

const replying = (data: unknown) => {
  const sent: any[] = []
  const fetchFn = (async (_url: string, init: any) => {
    sent.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ data }), { status: 200 })
  }) as unknown as typeof fetch
  return { sent, fetchFn }
}

test('your own reactions are marked, from the reactor list', () => {
  const m = parseMessage({ message_id: '1', author_id: '200', reactions: { like: 2, fire: 1 }, user_reactions: [{ reactor_id: ME, reaction: 'like' }, { reactor_id: '200', reaction: 'fire' }] }, ME)
  assert.deepEqual(m.reactions, [{ name: 'like', count: 2, mine: true }, { name: 'fire', count: 1, mine: false }])
})

// A picture: the upload answers with the stored file, then the two GraphQL steps.
const pictureServer = (o: { upload?: unknown; uploadStatus?: number; file?: unknown; message?: unknown } = {}) => {
  const calls: Array<{ url: string; init: any; body?: any }> = []
  const fetchFn = (async (url: string, init: any) => {
    if (String(url).endsWith('/upload')) {
      calls.push({ url, init })
      return new Response(JSON.stringify(o.upload ?? { url: 'https://sleepercdn.com/uploads/abc.jpg', filename: 'abc.jpg', filesize: 1234, width: 800, height: 600, mimetype: 'image/jpeg' }), { status: o.uploadStatus ?? 200 })
    }
    const body = JSON.parse(init.body)
    calls.push({ url, init, body })
    const data = /create_file/.test(body.query) ? { create_file: o.file === undefined ? { file_id: '555' } : o.file } : { create_message: o.message === undefined ? { message_id: '90', author_id: ME, text: 'look', attachment: { type: 'file', data: { url: 'https://sleepercdn.com/uploads/abc.jpg', mimetype: 'image/jpeg', width: 800, height: 600 } } } : o.message }
    return new Response(JSON.stringify({ data }), { status: 200 })
  }) as unknown as typeof fetch
  return { calls, fetchFn }
}
const PHOTO = { filename: 'IMG_1.jpg', filesize: 2000, mimetype: 'image/jpeg', width: 4000, height: 3000 }

test('a picture is uploaded, registered against the chat, then posted with its words', async () => {
  const { calls, fetchFn } = pictureServer()
  const form = new FormData()
  const m = await sendPicture({ type: 'league', id: '900' }, form, PHOTO, ' look ', ME, 'tok', fetchFn)
  assert.deepEqual(calls.map(c => c.url), [SLEEPER_UPLOAD, 'https://sleeper.com/graphql', 'https://sleeper.com/graphql'])
  assert.equal(calls[0].init.body, form)
  assert.equal(calls[0].init.headers.authorization, 'tok')
  assert.equal(calls[0].init.headers['content-type'], undefined)
  // What Sleeper stored wins over what the phone guessed.
  assert.deepEqual(calls[1].body.variables, { url: 'https://sleepercdn.com/uploads/abc.jpg', p: '900', type: 'league', filename: 'abc.jpg', filesize: 1234, width: 800, height: 600, mimetype: 'image/jpeg', url_original: null })
  assert.match(calls[2].body.query, /attachment_type: "file", attachment_id: \$file/)
  assert.equal(calls[2].body.variables.file, '555')
  assert.equal(calls[2].body.variables.text, 'look')
  assert.equal(m.id, '90')
  assert.deepEqual(m.attachment, { kind: 'photo', url: 'https://sleepercdn.com/uploads/abc.jpg', width: 800, height: 600 })
})

test('a picture can go with no words, and the phone’s own details fill what the upload leaves out', async () => {
  const { calls, fetchFn } = pictureServer({ upload: { data: { url: 'https://sleepercdn.com/uploads/x.png' } } })
  await sendPicture({ type: 'dm', id: '5' }, new FormData(), { ...PHOTO, mimetype: 'image/png' }, '', ME, 'tok', fetchFn)
  assert.deepEqual(calls[1].body.variables, { url: 'https://sleepercdn.com/uploads/x.png', p: '5', type: 'dm', filename: 'IMG_1.jpg', filesize: 2000, width: 4000, height: 3000, mimetype: 'image/png', url_original: null })
  assert.equal(calls[2].body.variables.text, '')
})

test('a picture that can’t be sent posts nothing', async () => {
  const pdf = pictureServer()
  await assert.rejects(() => sendPicture({ type: 'dm', id: '5' }, new FormData(), { ...PHOTO, mimetype: 'application/pdf' }, '', ME, 'tok', pdf.fetchFn), /JPEG, PNG, GIF and WebP/)
  assert.equal(pdf.calls.length, 0)
  await assert.rejects(() => sendPicture({ type: 'dm', id: '5' }, new FormData(), { ...PHOTO, filesize: 40 * 1024 * 1024 }, '', ME, 'tok', pdf.fetchFn), /40 MB/)
  const refused = pictureServer({ uploadStatus: 401 })
  await assert.rejects(() => sendPicture({ type: 'dm', id: '5' }, new FormData(), PHOTO, '', ME, 'tok', refused.fetchFn), /Connect Sleeper again/)
  const broken = pictureServer({ uploadStatus: 500 })
  await assert.rejects(() => sendPicture({ type: 'dm', id: '5' }, new FormData(), PHOTO, '', ME, 'tok', broken.fetchFn), /HTTP 500\)\. Nothing was sent/)
  assert.equal(broken.calls.length, 1)
  const noUrl = pictureServer({ upload: { ok: true } })
  await assert.rejects(() => sendPicture({ type: 'dm', id: '5' }, new FormData(), PHOTO, '', ME, 'tok', noUrl.fetchFn), /gave no address/)
  const noFile = pictureServer({ file: null })
  await assert.rejects(() => sendPicture({ type: 'dm', id: '5' }, new FormData(), PHOTO, '', ME, 'tok', noFile.fetchFn), /wouldn't attach it/)
  assert.equal(noFile.calls.length, 2)
})

test('a picture sent as a file reads as a photo', () => {
  const m = parseMessage({ message_id: '1', author_id: '200', attachment: { type: 'file', data: { url: 'https://sleepercdn.com/uploads/noext', mimetype: 'image/webp', width: 300, height: 200 } } }, ME)
  assert.deepEqual(m.attachment, { kind: 'photo', url: 'https://sleepercdn.com/uploads/noext', width: 300, height: 200 })
})

test('a reaction shows at once: added, counted up, taken back', () => {
  const m = msg('1')
  const liked = withReaction(m, 'like', true)
  assert.deepEqual(liked.reactions, [{ name: 'like', count: 1, mine: true }])
  assert.equal(withReaction(liked, 'like', true), liked)
  assert.deepEqual(withReaction(liked, 'like', false).reactions, [])
  const theirs = { ...m, reactions: [{ name: 'fire', count: 2, mine: false }] }
  assert.deepEqual(withReaction(theirs, 'fire', true).reactions, [{ name: 'fire', count: 3, mine: true }])
  assert.deepEqual(withReaction(withReaction(theirs, 'fire', true), 'fire', false).reactions, [{ name: 'fire', count: 2, mine: false }])
})

test('sending posts the trimmed text to the right kind of chat and returns the message', async () => {
  const { sent, fetchFn } = replying({ create_message: { message_id: '77', author_id: ME, text: 'hi &amp; bye', created: 5 } })
  const m = await sendMessage({ type: 'league', id: '900' }, '  hi & bye \n', ME, 'tok', fetchFn)
  assert.equal(m.id, '77')
  assert.equal(m.mine, true)
  assert.equal(m.text, 'hi & bye')
  assert.match(sent[0].query, /mutation send/)
  assert.equal(sent[0].variables.type, 'league')
  assert.equal(sent[0].variables.p, '900')
  assert.equal(sent[0].variables.text, 'hi & bye')
  assert.match(sent[0].variables.client_id, /^monte-\d+$/)
  const dm = replying({ create_message: { message_id: '78', author_id: ME, text: 'x' } })
  await sendMessage({ type: 'dm', id: '5' }, 'x', ME, 'tok', dm.fetchFn)
  assert.equal(dm.sent[0].variables.type, 'dm')
})

test('nothing is sent for an empty message, and a reply with no message is an error', async () => {
  const { sent, fetchFn } = replying({ create_message: null })
  await assert.rejects(() => sendMessage({ type: 'dm', id: '5' }, '   ', ME, 'tok', fetchFn), /Write a message/)
  assert.equal(sent.length, 0)
  await assert.rejects(() => sendMessage({ type: 'dm', id: '5' }, 'x', ME, 'tok', fetchFn), /didn't confirm/)
})

test('reactions go on and come off by name; odd names are refused', async () => {
  const { sent, fetchFn } = replying({ create_reaction: { reaction: 'like' }, delete_reaction: { reaction: 'like' } })
  await setReaction({ type: 'dm', id: '5' }, '77', 'like', true, 'tok', fetchFn)
  await setReaction({ type: 'dm', id: '5' }, '77', 'like', false, 'tok', fetchFn)
  assert.match(sent[0].query, /create_reaction/)
  assert.match(sent[1].query, /delete_reaction/)
  assert.deepEqual(sent[0].variables, { m: '77', p: '5', r: 'like' })
  await assert.rejects(() => setReaction({ type: 'dm', id: '5' }, '77', 'li"ke', true, 'tok', fetchFn), /Not a Sleeper reaction/)
  assert.equal(sent.length, 2)
})

test('marking read names the chat and the message', async () => {
  const { sent, fetchFn } = replying({ create_read_receipt: true })
  await markRead({ type: 'league', id: '900' }, '77', 'tok', fetchFn)
  assert.deepEqual(sent[0].variables, { type: 'league', p: '900', m: '77' })
})

test('unread in Sleeper: the newest message is someone else\u2019s and past your marker', () => {
  const ms = [msg('10', true), msg('20')]
  assert.equal(unreadInSleeper(ms, [{ userId: ME, lastReadId: '10' }], ME), true)
  assert.equal(unreadInSleeper(ms, [{ userId: ME, lastReadId: '20' }], ME), false)
  assert.equal(unreadInSleeper(ms, [], ME), true)
  assert.equal(unreadInSleeper([msg('20'), msg('30', true)], [], ME), false)
  assert.equal(unreadInSleeper([], [], ME), false)
})

test('the latest page drops what was deleted inside its span and keeps older pages', () => {
  const have = [msg('5'), msg('10'), msg('20'), msg('30')]
  // the page covers 10..40: 20 is gone from it, 5 is older than it
  assert.deepEqual(mergeLatest(have, [msg('10'), msg('30'), msg('40')]).map(m => m.id), ['5', '10', '30', '40'])
  assert.deepEqual(mergeLatest(have, []).map(m => m.id), ['5', '10', '20', '30'])
})

test('new messages are announced once, never as a backlog, and not once seen in Monte', () => {
  const t = parseDm(dm(), ME)! // newest from sam: 5000, Sleeper marker 4000
  // first check ever: note where things stand, say nothing
  const first = diffChat([t], undefined, undefined)
  assert.deepEqual(first.fresh, [])
  assert.deepEqual(first.notified, { 'dm:900': '5000' })
  // nothing newer: quiet
  assert.deepEqual(diffChat([t], first.notified, undefined).fresh, [])
  // a newer message: told once
  const newer = parseDm(dm({ last_message_id: '6000', last_message_text: 'hello?' }), ME)!
  const second = diffChat([newer], first.notified, undefined)
  assert.equal(second.fresh.length, 1)
  assert.equal(second.fresh[0].count, 1)
  assert.deepEqual(second.notified, { 'dm:900': '6000' })
  assert.deepEqual(diffChat([newer], second.notified, undefined).fresh, [])
  // already read in Monte before the check ran: not announced, but noted
  const seenIt = diffChat([newer], first.notified, { 'dm:900': '6000' })
  assert.deepEqual(seenIt.fresh, [])
  assert.deepEqual(seenIt.notified, { 'dm:900': '6000' })
  // a brand-new chat after the first check is news; a chat that left the inbox is forgotten
  const other = parseDm(dm({ dm_id: '901', title: 'al' }), ME)!
  const third = diffChat([other], second.notified, undefined)
  assert.equal(third.fresh.length, 1)
  assert.deepEqual(third.notified, { 'dm:901': '5000' })
  // your own message last: nothing to announce
  assert.deepEqual(diffChat([parseDm(dm({ last_author_id: ME, last_message_id: '7000' }), ME)!], second.notified, undefined).fresh, [])
})

test('the notification quotes the message, names the sender in a league chat, and hides both on request', () => {
  const d = parseDm(dm(), ME)!
  assert.deepEqual(chatNewsMessage({ thread: d, count: 1 }, false), { leagueId: '', chatKey: 'dm:900', title: 'sam', body: 'you up?' })
  assert.deepEqual(chatNewsMessage({ thread: d, count: 1 }, true), { leagueId: '', chatKey: 'dm:900', title: 'New message', body: 'Open Monte to read it.' })
  const ms = [
    { message_id: '40', author_id: '200', author_display_name: 'sam', text: 'lol', created: 4 },
    { message_id: '35', author_id: '300', author_display_name: 'al', text: 'hm', created: 3 },
  ]
  const lg = leagueThread({ league_id: '77', name: 'Fam' }, ms, [{ user_id: ME, last_read_id: '25' }], ME)
  assert.deepEqual(chatNewsMessage({ thread: lg, count: 2 }, false), { leagueId: '77', chatKey: 'league:77', title: 'Fam · 2 new', body: 'sam: lol' })
  // a system post came after the news: no quote, just the count
  const sys = leagueThread({ league_id: '77', name: 'Fam' }, [{ message_id: '50', author_id: '1', author_is_bot: true, text: 'A trade has been completed.', created: 5 }, ...ms], [{ user_id: ME, last_read_id: '25' }], ME)
  assert.deepEqual(chatNewsMessage({ thread: sys, count: 2 }, false), { leagueId: '77', chatKey: 'league:77', title: 'Fam', body: '2 new messages' })
})

test('seen: everyone else has read up to the message; unknown without their markers', () => {
  assert.equal(seenBy('30', [{ userId: ME, lastReadId: '10' }, { userId: '200', lastReadId: '30' }], ME), true)
  assert.equal(seenBy('30', [{ userId: '200', lastReadId: '29' }], ME), false)
  assert.equal(seenBy('30', [{ userId: '200', lastReadId: '40' }, { userId: '300', lastReadId: '20' }], ME), false)
  // they have never opened the chat: only your marker exists
  assert.equal(seenBy('30', [{ userId: ME, lastReadId: '40' }], ME), false)
  assert.equal(seenBy('30', [], ME), null)
})

test('which of your messages say seen or not: every trade offer, your newest, and the newest seen', () => {
  const offer = (id: string): ChatMessage => ({ ...msg(id, true), attachment: tradeFromCard(card, ME, 1, ME) })
  const ms = [offer('10'), msg('20', true), msg('25'), offer('30'), msg('40', true), msg('50', true)]
  const reads = [{ userId: '200', lastReadId: '40' }]
  assert.deepEqual(ms.map(m => seenState(m, ms, reads, ME)), ['seen', null, null, 'seen', 'seen', 'unseen'])
  const behind = [{ userId: '200', lastReadId: '20' }]
  assert.deepEqual(ms.map(m => seenState(m, ms, behind, ME)), ['seen', 'seen', null, 'unseen', null, 'unseen'])
  assert.deepEqual(ms.map(m => seenState(m, ms, [], ME)), [null, null, null, null, null, null])
})

test('the inbox says whether your last DM message was seen, and drops a last message that no longer exists', async () => {
  const mine = dm({ dm_id: '1', last_author_id: ME, last_message_id: '50' })
  const theirs = dm({ dm_id: '2' })
  const calls: string[] = []
  const answer = (more: unknown, fail = false) =>
    (async (_url: string, init: any) => {
      const q = JSON.parse(init.body).query as string
      calls.push(q)
      if (q.includes('my_dms')) return new Response(JSON.stringify({ data: { my_dms: [mine, theirs] } }), { status: 200 })
      // the follow-up read of what's left in a chat always fails here; the next test covers it working
      return new Response(JSON.stringify(fail || q.includes('dmLive') ? { errors: [{ message: 'nope' }] } : { data: more }), { status: 200 })
    }) as unknown as typeof fetch
  const there = { e0: { message_id: '50' }, e1: { message_id: '5000' } }
  const seen = await fetchDms(ME, 'tok', answer({ ...there, r0: [{ user_id: '200', last_read_id: '50' }, { user_id: ME, last_read_id: '50' }] }))
  assert.deepEqual(seen.map(t => [t.id, t.seen]), [['1', true], ['2', null]])
  // every chat's last message is checked; only the chat where you wrote last is asked for receipts
  assert.equal((calls[1].match(/message\(/g) ?? []).length, 2)
  assert.equal((calls[1].match(/read_receipts/g) ?? []).length, 1)
  assert.match(calls[1], /read_receipts\(parent_type: "dm", parent_id: "1"\)/)
  assert.equal((await fetchDms(ME, 'tok', answer({ ...there, r0: [{ user_id: '200', last_read_id: '49' }] })))[0].seen, false)
  // the extra read failing leaves the rows as they were
  const failed = await fetchDms(ME, 'tok', answer(null, true))
  assert.deepEqual(failed.map(t => [t.seen, t.last?.text, t.fresh.length]), [[null, 'you up?', 0], [null, 'you up?', 1]])
  // deleted last messages, and the chats couldn't be read either: said so, never "not seen", nothing new
  const gone = await fetchDms(ME, 'tok', answer({ e0: null, e1: null, r0: [{ user_id: '200', last_read_id: '49' }] }))
  assert.deepEqual(gone.map(t => [t.seen, t.last?.text, t.fresh.length]), [[null, 'you up? (removed)', 0], [null, 'you up? (removed)', 0]])
})

test('a DM whose last message was deleted is shown by its newest message that is still there', async () => {
  const mine = dm({ dm_id: '1', last_author_id: ME, last_message_id: '50', last_message_time: 500 })
  const theirs = dm({ dm_id: '2', last_message_id: '5000' })
  const empty = dm({ dm_id: '3' })
  const fetchFn = (async (_url: string, init: any) => {
    const q = JSON.parse(init.body).query as string
    const data = q.includes('my_dms')
      ? { my_dms: [mine, theirs, empty] }
      : q.includes('dmState')
      ? { e0: null, e1: null, e2: null, r0: [{ user_id: '200', last_read_id: '45' }] }
      : {
          m0: [{ message_id: '40', author_id: ME, text: '&lt;@me&gt; has proposed a trade', created: 400, attachment: { type: 'trade_dm', data: {} } }],
          r0: [{ user_id: '200', last_read_id: '45' }, { user_id: ME, last_read_id: '50' }],
          m1: [{ message_id: '4500', author_id: '200', author_display_name: 'sam', text: 'still there', created: 450 }],
          r1: [],
          m2: [],
          r2: [],
        }
    return new Response(JSON.stringify({ data }), { status: 200 })
  }) as unknown as typeof fetch
  const [a, b, c] = await fetchDms(ME, 'tok', fetchFn)
  // your surviving offer: named for what it is, dated when it was sent, and they have seen it
  assert.deepEqual([a.last?.id, a.last?.text, a.last?.time, a.last?.mine, a.seen], ['40', 'Trade offer', 400, true, true])
  // their surviving message, past your marker (4000): new to you
  assert.deepEqual([b.last?.text, b.fresh, b.seen], ['still there', ['4500'], null])
  // nothing left in the chat
  assert.equal(c.last, null)
  assert.deepEqual(c.fresh, [])
})

test('an offer card says where the offer stands, unless it was posted after the league was read', () => {
  const offer = (id: string, txId: string, time: number): ChatMessage => ({ ...msg(id, true), time, attachment: { ...tradeFromCard({ ...card, transaction_id: txId }, ME, time, ME)! } })
  const ms = [offer('1', 'a', 10), offer('2', 'b', 20), offer('3', 'c', 30), offer('4', 'd', 999), msg('5')]
  const out = withOfferStates(ms, { '77': { open: ['a'], done: ['b'], at: 100 } })
  assert.deepEqual(out.map(m => (m.attachment?.kind === 'trade' ? m.attachment.state : 'n/a')), ['open', 'done', 'closed', undefined, 'n/a'])
  // a league that couldn't be read leaves its cards unmarked
  assert.equal((withOfferStates(ms, { '77': null })[0].attachment as any).state, undefined)
  assert.equal((withOfferStates(ms, {})[0].attachment as any).state, undefined)
  assert.deepEqual(['open', 'done', 'closed'].map(s => offerStateLabel(s as any)), ['Open', 'Completed', 'No longer open'])
})
