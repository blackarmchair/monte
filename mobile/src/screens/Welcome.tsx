// The welcome, shown once after the first league loads (Settings brings it back): what sets Monte
// apart, and how to connect Sleeper. Connect Sleeper swaps the body for the sign-in itself.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { WELCOME } from '@monte/core/welcome'
import { useApp } from '@/lib/store'
import { Btn, T } from '@/ui/kit'
import { useOverlay } from '@/ui/overlay'
import SleeperConnect from './SleeperConnect'

export function WelcomeSheet() {
  const { settings } = useApp()
  const { closeSheet, showToast } = useOverlay()
  const [connecting, setConnecting] = useState(false)
  const connected = !!settings?.sleeperLink
  if (connecting)
    return (
      <View style={{ gap: 14 }}>
        <T v="bold" size={24}>
          Connect Sleeper
        </T>
        <SleeperConnect
          onDone={() => {
            showToast('Sleeper connected')
            closeSheet()
          }}
        />
        <Btn kind="link" label="Back" onPress={() => setConnecting(false)} />
      </View>
    )
  return (
    <View style={{ gap: 14 }}>
      <T v="bold" size={26}>
        {WELCOME.title}
      </T>
      <T c="ink2">{WELCOME.lead}</T>
      <T v="title" size={20}>
        {WELCOME.pointsTitle}
      </T>
      {WELCOME.points.map(p => (
        <View key={p.title} style={{ gap: 2 }}>
          <T v="bold">{p.title}</T>
          <T c="ink2" size={14}>
            {p.text}
          </T>
        </View>
      ))}
      <T v="title" size={20} style={{ paddingTop: 4 }}>
        {WELCOME.connectTitle}
      </T>
      <T c="ink2" size={14}>
        {connected ? 'Sleeper is already connected, so Monte can act for you. Disconnect any time in Settings.' : WELCOME.connectLead}
      </T>
      {!connected &&
        WELCOME.steps("in this phone's secure storage").map((s, i) => (
          <View key={s} style={{ flexDirection: 'row', gap: 10 }}>
            <T v="bold" num style={{ width: 16 }}>
              {i + 1}
            </T>
            <T size={14} style={{ flex: 1 }}>
              {s}
            </T>
          </View>
        ))}
      <T v="small" c="mute">
        {WELCOME.sheetNote}
      </T>
      {!connected && <Btn full size="lg" kind="primary" label="Connect Sleeper" onPress={() => setConnecting(true)} />}
      <Btn full size="lg" kind={connected ? 'primary' : 'secondary'} label={connected ? 'Got it' : 'Maybe later'} onPress={closeSheet} />
    </View>
  )
}

/** Opens the welcome once, the first time the app has a user. A swipe away counts as seen. */
export function WelcomeGate() {
  const { settings, setSettings, guest } = useApp()
  const { openSheet } = useOverlay()
  const due = !!settings?.userId && !settings.welcomed && !guest
  useEffect(() => {
    if (!due) return
    openSheet(<WelcomeSheet />)
    void setSettings({ welcomed: true })
  }, [due]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
