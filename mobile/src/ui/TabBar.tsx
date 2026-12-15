// Bottom tabs on surf: My team · League · Trade · Players · Picks, worded in condensed capitals.
// The active tab gets an accent bar along its top edge and ink for its icon and label; Trade carries a badge with the number of
// assets in the draft trade. Team and Player are hidden routes pushed over a tab, so the tab they
// were opened from stays lit. Games, Messages and Me (with Settings inside it) are reached from the header on any tab
// and belong to none of them, so no tab is lit while one is open.
import { useRef } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useApp } from '@/lib/store'
import { useTrade } from '@/lib/trade'
import { Icon, type IconName } from './icons'
import { TAB_H } from './overlay'
import { font, useTheme } from './theme'

export const TABS: Array<{ name: string; label: string; icon: IconName }> = [
  { name: 'index', label: 'My team', icon: 'lineup' },
  { name: 'league', label: 'League', icon: 'league' },
  { name: 'trade', label: 'Trade', icon: 'trade' },
  { name: 'players', label: 'Players', icon: 'players' },
  { name: 'picks', label: 'Picks', icon: 'picks' },
]

/** Opened from the header's icons, from any tab. */
const HEADER_ROUTES = new Set(['games', 'game', 'messages', 'chat', 'me', 'settings'])

export default function TabBar({ state, navigation }: BottomTabBarProps) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { count } = useTrade()
  const route = state.routes[state.index]?.name
  const { guest } = useApp()
  const last = useRef('index')
  if (TABS.some(x => x.name === route)) last.current = route
  const current = HEADER_ROUTES.has(route ?? '') ? null : last.current
  return (
    <View style={{ flexDirection: 'row', backgroundColor: t.surf, paddingHorizontal: 4, paddingBottom: Math.max(insets.bottom, 8) }}>
      {TABS.map(tab => {
        const on = current === tab.name
        const color = on ? t.ink : t.mute
        const badge = tab.name === 'trade' ? count : 0
        return (
          <Pressable
            key={tab.name}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={badge ? `${tab.label}, ${badge} in trade` : tab.label}
            onPress={() => {
              const r = state.routes.find(x => x.name === tab.name)
              const ev = r && navigation.emit({ type: 'tabPress', target: r.key, canPreventDefault: true })
              if (!ev?.defaultPrevented) navigation.navigate(tab.name)
            }}
            style={{ flex: 1, height: TAB_H - 2, alignItems: 'center', gap: 2 }}
          >
            <View style={{ alignSelf: 'stretch', height: 4, backgroundColor: on ? t.acc : 'transparent', marginBottom: 5 }} />
            <Icon name={tab.icon} color={color} stroke={on ? 2.2 : 1.8} />
            {/* in guest mode the team on show is the friend's */}
            <Text style={{ fontFamily: font.cond, fontSize: 14, letterSpacing: 0.4, textTransform: 'uppercase', color }}>{tab.name === 'index' && guest ? 'Their team' : tab.label}</Text>
            {badge > 0 && (
              <View
                style={{
                  position: 'absolute',
                  top: 6,
                  left: '50%',
                  marginLeft: 10,
                  minWidth: 18,
                  height: 18,
                  paddingHorizontal: 5,
                  borderRadius: 4,
                  backgroundColor: t.acc,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontFamily: font.sansBold, fontSize: 11, color: t.accInk }}>{badge}</Text>
              </View>
            )}
          </Pressable>
        )
      })}
    </View>
  )
}
