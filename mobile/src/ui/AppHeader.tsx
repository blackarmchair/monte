// The 56px header. On a tab: the Monte tile, the league name with a chevron (opens the Leagues sheet), Games
// (the NFL week), Messages (with a dot when something is new) and your avatar (Me, where Settings also lives). On a pushed page (Team, Player, Settings): a round back button and the page title.
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useApp } from '@/lib/store'
import LeaguesSheet from '@/screens/LeaguesSheet'
import { Icon } from './icons'
import { T, teamInitials } from './kit'
import { useOverlay } from './overlay'
import { font, useTheme } from './theme'

const LOGO_DARK = require('../../assets/logo-dark.png')

export const goBack = () => (router.canGoBack() ? router.back() : router.navigate('/'))

export default function AppHeader({ title, sub, right }: { title?: string; /** a second line under the title */ sub?: string; right?: ReactNode }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { leagues, selected, guest, exitGuest, hide, openChat, chat, openMe, context, settings } = useApp()
  const { openSheet } = useOverlay()
  const bar = { paddingTop: insets.top, backgroundColor: t.bg }

  if (title != null)
    return (
      <View style={bar}>
        <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8, paddingRight: 16 }}>
          <Pressable
            onPress={goBack}
            hitSlop={6}
            style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: t.surf, opacity: pressed ? 0.7 : 1 })}
            accessibilityLabel="Back"
          >
            <Icon name="back" size={20} color={t.ink} stroke={2} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0, paddingLeft: 8 }}>
            <T v="title" size={20} lines={1}>
              {title}
            </T>
            {!!sub && (
              <T size={12} c="mute" lines={1}>
                {sub}
              </T>
            )}
          </View>
          {right}
        </View>
      </View>
    )

  const league = leagues.find(l => l.league_id === selected)
  // The open league's picture of you (Hide names strips it), else your initials.
  const avatar = context?.rosters.find(r => r.roster_id === context.myRosterId)?.avatar
  const who = hide ? 'Me' : guest?.name ?? settings?.displayName ?? settings?.username ?? 'Me'
  return (
    <View style={bar}>
      <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 16, paddingRight: 6 }}>
        <Pressable
          onPress={() => openSheet(<LeaguesSheet />)}
          style={{ flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          accessibilityLabel="Switch league"
        >
          <Image source={LOGO_DARK} style={{ width: 28, height: 28, borderRadius: 4, marginRight: 4 }} accessibilityIgnoresInvertColors />
          <T v="title" size={22} lines={1} style={{ flexShrink: 1 }}>
            {league?.name ?? 'Choose a league'}
          </T>
          <Icon name="chevronDown" size={15} color={t.acc} stroke={3} />
        </Pressable>
        <Pressable onPress={() => router.navigate('/games')} hitSlop={4} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="NFL games">
          <Icon name="games" color={t.ink2} stroke={1.7} />
        </Pressable>
        <Pressable onPress={() => openChat()} hitSlop={4} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={chat.unread ? `Messages, ${chat.unread} new` : 'Messages'}>
          <Icon name="chat" color={t.ink2} stroke={1.7} />
          {chat.unread > 0 && <View style={{ position: 'absolute', top: 9, right: 8, width: 10, height: 10, borderRadius: 5, backgroundColor: t.acc, borderWidth: 2, borderColor: t.bg }} />}
        </Pressable>
        {/* Your avatar: Me (portfolio, notes, scouting), with Settings behind its gear. */}
        <Pressable onPress={() => openMe()} hitSlop={4} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Me: portfolio, notes, scouting and settings">
          <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: t.surf2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {avatar ? <Image source={avatar} style={{ width: 30, height: 30 }} accessibilityIgnoresInvertColors /> : <Text style={{ fontFamily: font.sansBold, fontSize: 11, color: t.ink }}>{teamInitials(who)}</Text>}
          </View>
        </Pressable>
      </View>
      {guest && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 6, paddingVertical: 6, paddingLeft: 12, paddingRight: 4, borderRadius: 6, backgroundColor: t.accTint }}>
          <T size={13} style={{ flex: 1 }} lines={2}>
            <T v="bold" size={13}>
              Guest:{' '}
            </T>
            {hide ? 'a friend' : guest.name}. Read only, nothing sent to Sleeper.
          </T>
          {/* a block button with a full-height target, not a word of accent text */}
          <Pressable onPress={exitGuest} hitSlop={6} style={({ pressed }) => ({ paddingHorizontal: 12, minHeight: 40, justifyContent: 'center', borderRadius: 6, backgroundColor: t.surf, opacity: pressed ? 0.7 : 1 })} accessibilityLabel="Back to my leagues">
            <T v="cap" size={14}>
              Exit
            </T>
          </Pressable>
        </View>
      )}
    </View>
  )
}
