// Messages: every Sleeper DM and league chat in one list. Reading is quiet: it doesn't move your
// read marker in Sleeper (see core chat.ts), so what's new is tracked in Monte.
import { useCallback, useState } from 'react'
import { Pressable, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { chatTime, unreadCount, type ChatThread } from '@monte/core/chat'
import { useApp } from '@/lib/store'
import { Btn, Card, Empty, ErrorBox, LeagueAvatar, Loading, Screen, Seg, T, teamInitials } from '@/ui/kit'
import { useTheme } from '@/ui/theme'

type Filter = 'all' | 'dm' | 'league'

/** Hide names: a chat's title and people without their names. */
export const chatTitle = (t: ChatThread, hide: boolean) => (!hide ? t.title : t.type === 'league' ? 'League chat' : t.group ? 'Group message' : 'A league-mate')
export const chatPerson = (name: string, hide: boolean) => (hide ? 'A league-mate' : name || 'Someone')

export default function Messages() {
  const { chat, settings, guest, hide, openChat } = useApp()
  const [filter, setFilter] = useState<Filter>('all')
  const [pulling, setPulling] = useState(false)
  const connected = !!settings?.sleeperLink && !guest
  const { reload } = chat
  useFocusEffect(
    useCallback(() => {
      if (connected) void reload()
    }, [connected, reload]),
  )
  const pull = async () => {
    setPulling(true)
    await reload()
    setPulling(false)
  }

  if (guest)
    return (
      <Screen>
        <Empty message="Messages are your own, so they're not shown while you're looking at a friend's team." />
      </Screen>
    )
  if (!settings?.sleeperLink)
    return (
      <Screen>
        <Card gap={10}>
          <T v="bold">Connect Sleeper to read your messages</T>
          <T c="mute" size={14}>
            Your DMs and league chats are read with your Sleeper session. Reading them marks nothing as read; only what you send from here goes to Sleeper.
          </T>
          <Btn kind="primary" label="Open Settings" onPress={() => router.navigate('/settings')} />
        </Card>
      </Screen>
    )
  if (!chat.inbox) return chat.error ? <Screen><ErrorBox message={chat.error} onRetry={() => void reload()} /></Screen> : <Loading label="Reading your messages…" />

  const threads = chat.inbox.threads.filter(t => filter === 'all' || t.type === filter)
  return (
    <Screen onRefresh={() => void pull()} refreshing={pulling} gap={4}>
      <Seg
        fill
        value={filter}
        onChange={setFilter}
        style={{ marginBottom: 6 }}
        options={[
          { value: 'all' as const, label: 'All' },
          { value: 'dm' as const, label: 'DMs' },
          { value: 'league' as const, label: 'Leagues' },
        ]}
      />
      {!!chat.error && (
        <T size={13} c="neg">
          {chat.error}
        </T>
      )}
      {!!chat.inbox.note && (
        <T size={13} c="mute">
          {chat.inbox.note}
        </T>
      )}
      {threads.map(t => (
        <ThreadRow key={t.key} t={t} unread={unreadCount(t, settings.chatSeen)} hide={hide} onPress={() => openChat(t.key)} />
      ))}
      {threads.length === 0 && (
        <T c="mute" size={14} style={{ paddingVertical: 12 }}>
          Nothing here yet.
        </T>
      )}
      <T v="small" c="mute" style={{ paddingTop: 10 }}>
        Reading here is quiet: Monte doesn’t mark anything as read in Sleeper, so nobody sees that you’ve looked.
      </T>
    </Screen>
  )
}

function ThreadRow({ t: th, unread, hide, onPress }: { t: ChatThread; unread: number; hide: boolean; onPress: () => void }) {
  const t = useTheme()
  const title = chatTitle(th, hide)
  const who = !th.last ? '' : th.last.mine ? 'You: ' : th.group && th.last.author ? `${chatPerson(th.last.author, hide)}: ` : ''
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={`${title}${unread ? ', new messages' : ''}`}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, opacity: pressed ? 0.7 : 1 })}
    >
      <LeagueAvatar label={teamInitials(title)} src={hide ? null : th.avatar} size={46} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T v={unread ? 'bold' : 'semi'} lines={1} style={{ flex: 1 }}>
            {title}
          </T>
          <T size={12} c="mute">
            {th.last ? chatTime(th.last.time) : ''}
          </T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T size={13} c={unread ? 'ink' : 'mute'} lines={1} style={{ flex: 1 }}>
            {th.last ? `${who}${th.last.text}` : 'No messages yet'}
          </T>
          {th.seen != null && !unread && (
            <T v={th.seen ? 'small' : 'smallSemi'} size={12} c={th.seen ? 'mute' : 'ink2'}>
              {th.seen ? 'Seen' : 'Not seen'}
            </T>
          )}
          {unread > 0 &&
            (th.type === 'league' ? (
              <View style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: t.acc, alignItems: 'center', justifyContent: 'center' }}>
                <T v="bold" size={11} color={t.accInk}>
                  {unread}
                </T>
              </View>
            ) : (
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.acc }} />
            ))}
        </View>
      </View>
    </Pressable>
  )
}
