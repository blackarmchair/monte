import '@/lib/polyfills'
import { useEffect } from 'react'
import { Platform, View } from 'react-native'
import { router, Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useFonts } from 'expo-font'
import { Barlow_500Medium, Barlow_600SemiBold, Barlow_700Bold } from '@expo-google-fonts/barlow'
import { BarlowCondensed_800ExtraBold, BarlowCondensed_800ExtraBold_Italic } from '@expo-google-fonts/barlow-condensed'
import { watchOffers } from '@/lib/offerWatch'
import { AppProvider, useApp } from '@/lib/store'
import { TradeProvider } from '@/lib/trade'
import { OverlayProvider, SheetHost, ToastHost } from '@/ui/overlay'
import { useTheme } from '@/ui/theme'
import CrashGuard from '@/ui/CrashGuard'
import Onboarding from '@/screens/Onboarding'
import { WelcomeGate } from '@/screens/Welcome'

export default function RootLayout() {
  const [loaded] = useFonts({
    Barlow_500Medium,
    Barlow_600SemiBold,
    Barlow_700Bold,
    BarlowCondensed_800ExtraBold,
    BarlowCondensed_800ExtraBold_Italic,
  })
  if (!loaded) return null
  return (
    <OverlayProvider>
      <AppProvider>
        <TradeProvider>
          <Shell />
        </TradeProvider>
      </AppProvider>
    </OverlayProvider>
  )
}

function Shell() {
  const { settings, selectLeague, openChat } = useApp()
  const t = useTheme()
  const userId = settings?.userId
  useEffect(() => {
    if (!userId) return
    // League opens on This week, which lists the offer.
    return watchOffers(
      leagueId => {
        selectLeague(leagueId)
        router.navigate('/league')
      },
      key => openChat(key),
    )
  }, [userId]) // eslint-disable-line react-hooks/exhaustive-deps
  // The web preview's own scrollbars and form controls follow the theme too.
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.style.colorScheme = 'dark'
  }, [])
  if (!settings) return <View style={{ flex: 1, backgroundColor: t.bg }} />
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style="light" />
      <CrashGuard>
        {!settings.userId ? (
          <Onboarding />
        ) : (
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
            <Stack.Screen name="(tabs)" />
          </Stack>
        )}
      </CrashGuard>
      <WelcomeGate />
      <ToastHost />
      <SheetHost />
    </View>
  )
}
