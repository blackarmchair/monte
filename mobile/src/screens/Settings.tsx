// Settings (from the header gear): the rankings sheet, theme, Hide names, simulations, trade
// values, injury overrides (set on a player's Injury tab, listed and cleared here), and Sleeper.
import { appVersion, useAppUpdate } from '@/lib/appUpdate'
import TrackRecord from './TrackRecord'
import { WelcomeSheet } from './Welcome'
import { useOverlay } from '@/ui/overlay'
import { askBatteryExempt, batteryExempt, disableOfferAlerts, enableOfferAlerts } from '@/lib/offerWatch'
import { injuryLabel, injurySeason, isAvailableOverride, isCurrentInjury, isExpiredInjury } from '@monte/core/injuries'
import { useEffect, useState } from 'react'
import { AppState, Linking, Platform, Pressable, ScrollView, View } from 'react-native'
import { monte } from '@/lib/monte'
import { usePull } from '@/lib/refresh'
import { useApp } from '@/lib/store'
import { Btn, Card, Choice, ErrorBox, Field, Notice, Row, Seg, T, Toggle } from '@/ui/kit'
import { R, useTheme } from '@/ui/theme'
import SleeperConnect from './SleeperConnect'

const ago = (iso: string) => {
  const d = (Date.now() - Date.parse(iso)) / 86400000
  return d < 1 ? 'today' : d < 2 ? 'yesterday' : `${Math.floor(d)} days ago`
}

export default function Settings() {
  const t = useTheme()
  const { settings, setSettings, sheet, sheetError, sheetBusy, pickSheet, setSheetLink, hide, switchUser, disconnectSleeper, context, openPlayer, guest, exitGuest } = useApp()
  const { openSheet } = useOverlay()
  const update = useAppUpdate()
  const pull = usePull()
  // Read again on each return to the app: the answer changes in Android's own prompt.
  const [exempt, setExempt] = useState(batteryExempt)
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => st === 'active' && setExempt(batteryExempt()))
    return () => sub.remove()
  }, [])
  const [link, setLink] = useState(settings?.sheetLink ?? '')
  const [askDisconnect, setAskDisconnect] = useState(false)
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)
  const saveLink = async (value: string | null) => {
    setLinkBusy(true)
    setLinkError(null)
    const error = await setSheetLink(value)
    setLinkBusy(false)
    setLinkError(error)
    if (!error && !value) setLink('')
  }
  const [connecting, setConnecting] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  if (!settings) return null
  const injuries = settings.injuries ?? []
  const week = context?.week ?? 0
  const season = context?.league.season
  const expired = injuries.filter(i => isExpiredInjury(i, season, week))
  const sorted = [...injuries].sort((a, b) => (a.returnWeek ?? 99) - (b.returnWeek ?? 99) || a.name.localeCompare(b.name))
  const stale = sheet?.pickedAt ? (Date.now() - Date.parse(sheet.pickedAt)) / 86400000 > 7 : false
  const line = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 6, backgroundColor: t.surf }
  const doImport = async () => {
    const r = await monte.bundledInjuries()
    if (!r.ok) return setMsg(r.error)
    const have = new Set(injuries.map(i => i.id))
    const fresh = r.value.filter(i => !have.has(i.id))
    await setSettings({ injuries: [...injuries, ...fresh] })
    setMsg(`Imported ${fresh.length} of ${r.value.length}.`)
  }

  return (
    <ScrollView refreshControl={pull.control} style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 28, gap: 10 }}>
      <Card gap={6}>
        <T v="small" c="mute">
          Rankings sheet
        </T>
        {sheet ? (
          <>
            <T v="bold" size={16}>
              {hide ? 'Your rankings sheet' : sheet.name}
            </T>
            <T size={14} c="ink2">
              Picked {sheet.pickedAt ? ago(sheet.pickedAt) : '—'}. Pick it again whenever the sheet updates.
            </T>
            {stale && (
              <T v="semi" size={14} c="warn">
                Over a week old. Re-download for this week's ranks.
              </T>
            )}
          </>
        ) : (
          <T size={14} c="ink2">
            None yet. In Google Sheets: File → Download → Microsoft Excel, save it to Files or Drive, then pick it here.
          </T>
        )}
        {sheetError && <ErrorBox message={sheetError} />}
        <Btn
          size="sm"
          label={sheetBusy ? 'Reading the sheet…' : sheet ? 'Pick a newer copy' : 'Pick the .xlsx'}
          kind={sheet ? 'secondary' : 'primary'}
          onPress={pickSheet}
          disabled={sheetBusy}
          style={{ marginTop: 4, minHeight: 40 }}
        />
      </Card>

      <Pressable
        onPress={() => setSettings({ hideNames: !hide })}
        style={({ pressed }) => [line, { paddingVertical: 14, opacity: pressed ? 0.85 : 1 }]}
        accessibilityRole="switch"
        accessibilityState={{ checked: hide }}
      >
        <View style={{ flex: 1 }}>
          <T v="semi">Hide names</T>
          <T v="small" c="mute">
            Teams show as Team #n
          </T>
        </View>
        <Toggle on={hide} />
      </Pressable>
      <Pressable
        onPress={() => setSettings({ scoutLeague: !settings.scoutLeague })}
        style={({ pressed }) => [line, { paddingVertical: 14, opacity: pressed ? 0.85 : 1 }]}
        accessibilityRole="switch"
        accessibilityState={{ checked: !!settings.scoutLeague }}
      >
        <View style={{ flex: 1 }}>
          <T v="semi">Scout the league</T>
          <T v="small" c="mute">
            Reads how every manager in the open league trades in their other leagues, in the background, so trades and ideas are priced for the person. A few thousand requests the first time. Off, only the manager you’re trading with is read.
          </T>
        </View>
        <Toggle on={!!settings.scoutLeague} />
      </Pressable>
      <View style={line}>
        <View style={{ flex: 1 }}>
          <T v="semi">Simulations</T>
          <T v="small" c="mute">
            More is smoother, slower on phone
          </T>
        </View>
        <Seg<number>
          track={t.surf2}
          value={settings.sims}
          onChange={sims => setSettings({ sims })}
          options={[
            { value: 500, label: '500' },
            { value: 1000, label: '1k' },
            { value: 3000, label: '3k' },
          ]}
        />
      </View>
      <View style={line}>
        <View style={{ flex: 1 }}>
          <T v="semi">Trade values</T>
          <T v="small" c="mute">
            Your side: the sheet as-is, or at the market's level per position
          </T>
        </View>
        <Seg<'relative' | 'raw'>
          track={t.surf2}
          value={settings.tradeDelta ?? 'raw'}
          onChange={tradeDelta => setSettings({ tradeDelta })}
          options={[
            { value: 'raw', label: 'Sheet' },
            { value: 'relative', label: 'By pos' },
          ]}
        />
      </View>
      <View style={line}>
        <View style={{ flex: 1 }}>
          <T v="semi">Player numbers</T>
          <T v="small" c="mute">
            Value, or his place on the sheet (#17 · QB3). Totals stay in value
          </T>
        </View>
        <Seg<'value' | 'sheet'>
          track={t.surf2}
          value={settings.valueDisplay ?? 'value'}
          onChange={valueDisplay => setSettings({ valueDisplay })}
          options={[
            { value: 'value', label: 'Value' },
            { value: 'sheet', label: 'Sheet' },
          ]}
        />
      </View>
      <View style={line}>
        <View style={{ flex: 1 }}>
          <T v="semi">Rank board</T>
          <T v="small" c="mute">
            Which of the sheet's boards the ranks use
          </T>
        </View>
        <Seg<'league' | 'tep' | 'plain'>
          track={t.surf2}
          value={settings.rankBoard ?? 'league'}
          onChange={rankBoard => setSettings({ rankBoard })}
          options={[
            { value: 'league', label: 'League' },
            { value: 'tep', label: 'TEP' },
            { value: 'plain', label: 'No TEP' },
          ]}
        />
      </View>

      <Card gap={8}>
        <T v="small" c="mute">
          Injury overrides
        </T>
        {sorted.length === 0 ? (
          <T size={14} c="ink2">
            None. Monte is using Sleeper's tags and ESPN's return estimates. Set one from a player's Injury tab.
          </T>
        ) : (
          sorted.map(i => (
            <Row key={i.id} gap={10} style={{ minHeight: 48, paddingHorizontal: 12, borderRadius: 6, backgroundColor: t.surf2 }}>
              <Pressable onPress={() => openPlayer(i.id, i.name)} style={{ flex: 1, minWidth: 0, paddingVertical: 8 }}>
                <T v="semi" lines={1}>
                  {i.name}{' '}
                  <T v="small" c="mute">
                    {i.pos} · {i.team}
                  </T>
                </T>
                <T v="small" c={expired.includes(i) ? 'mute' : isAvailableOverride(i) ? 'pos' : 'warn'}>
                  {injuryLabel(i)}
                  {!isCurrentInjury(i, season) && ` (${injurySeason(i)})`}
                </T>
              </Pressable>
              <Btn kind="link" label="Remove" onPress={() => void setSettings({ injuries: injuries.filter(x => x.id !== i.id) })} />
            </Row>
          ))
        )}
        <Row gap={14} wrap>
          {expired.length > 0 && <Btn kind="link" label={`Clear ${expired.length} expired`} onPress={() => void setSettings({ injuries: injuries.filter(i => !expired.includes(i)) })} />}
          {sorted.length === 0 && <Btn kind="link" label="Import the bundled injury list" onPress={doImport} />}
        </Row>
        {msg && (
          <T v="small" c="mute">
            {msg}
          </T>
        )}
      </Card>

      <Card gap={8}>
        <T v="small" c="mute">
          Keep the sheet current
        </T>
        <T size={14} c="ink2">
          {settings.sheetLink
            ? 'Monte checks your linked Google Sheet when you open it, at most every 6 hours, and updates when its data changes.'
            : 'Paste the Google Sheets link and Monte keeps the sheet current for you. The link must be viewable by anyone who has it.'}
        </T>
        {/* filled, like every other field on a card: on the card's own colour the placeholder read as body text */}
        <Field placeholder="https://docs.google.com/spreadsheets/d/…" value={link} onChangeText={setLink} autoCapitalize="none" keyboardType="url" boxStyle={{ backgroundColor: t.surf2 }} />
        {linkError && <ErrorBox message={linkError} />}
        <Btn size="sm" label={linkBusy ? 'Checking…' : 'Use this link'} disabled={linkBusy || !link.trim()} style={{ minHeight: 40 }} onPress={() => void saveLink(link.trim())} />
        {!!settings.sheetLink && <Btn size="sm" label="Stop using the link" disabled={linkBusy} style={{ minHeight: 40 }} onPress={() => void saveLink(null)} />}
      </Card>

      <TrackRecord />

      <Card gap={8}>
        <T v="small" c="mute">
          Monte {appVersion}
        </T>
        {Platform.OS === 'android' && (
          <T size={14} c="ink2">
            {update ? `Version ${update.version} is ready. Download it, then open the file to install. Android may ask you to allow installs from your browser.` : "You're on the newest version Monte can see."}
          </T>
        )}
        {update && <Btn size="sm" kind="primary" label={`Download ${update.version}`} style={{ minHeight: 40 }} onPress={() => void Linking.openURL(update.url)} />}
        <Btn kind="link" label="Show the welcome again" onPress={() => openSheet(<WelcomeSheet />)} />
      </Card>

      <Card gap={8}>
        <T v="small" c="mute">
          Sleeper connection
        </T>
        {settings.sleeperLink ? (
          <>
            <T size={14} c="ink2">
              Connected{settings.sleeperLink.name && !hide ? ` as ${settings.sleeperLink.name}` : ''}. Monte can send trade offers and set your lineup in Sleeper.
              {settings.sleeperLink.expiresAt ? ` The session ends ${new Date(settings.sleeperLink.expiresAt).toLocaleDateString()}.` : ''}
            </T>
            <T size={14} c="ink2">
              {settings.notifyOffers
                ? `Monte alerts you to new trade offers and offers about to end, starters who are hurt or on bye, empty lineup slots, waiver results, claims that will fail and trade deadlines in any league${Platform.OS === 'android' ? ', and to new versions of Monte. It checks every 15 minutes with the app closed, and every half minute while a game with your players is on (Android shows a small “Watching” notification while it does). It can’t check after a force-stop.' : '. It checks about every 15 minutes with the app closed, when iOS allows it, and each time you come back to the app.'}`
                : 'Alerts are off.'}
            </T>
            <Btn
              size="sm"
              label={settings.notifyOffers ? 'Turn off alerts' : 'Turn on alerts'}
              style={{ minHeight: 40 }}
              onPress={async () => {
                if (settings.notifyOffers) {
                  // The same background check announces watched league-mates: keep it while anyone is watched.
                  if (!settings.watchOnline?.length) await disableOfferAlerts()
                  return setSettings({ notifyOffers: false })
                }
                if (!(await enableOfferAlerts())) return setMsg('Notifications are blocked for Monte. Allow them in system settings, then try again.')
                await setSettings({ notifyOffers: true })
              }}
            />
            {settings.notifyOffers && exempt === false && (
              <>
                <Notice message="Android is set to save battery on Monte, so alerts can arrive late or all at once when you open the app. Allow Monte to run in the background to get them on time." />
                <Btn size="sm" kind="primary" label="Allow background running" style={{ minHeight: 40 }} onPress={askBatteryExempt} />
              </>
            )}
            {settings.notifyOffers && (
              <View style={{ gap: 4 }}>
                <Choice
                  label="Big plays"
                  value={settings.bigPlays ?? 'starters'}
                  onChange={bigPlays => void setSettings({ bigPlays })}
                  options={[
                    { value: 'starters', label: 'Starters' },
                    { value: 'roster', label: 'Whole roster' },
                    { value: 'tds', label: 'TDs only' },
                    { value: 'off', label: 'Off' },
                  ]}
                />
                <T v="small" c="mute">
                  {(settings.bigPlays ?? 'starters') === 'off'
                    ? 'No alerts for plays.'
                    : (settings.bigPlays ?? 'starters') === 'tds'
                      ? 'An alert when one of your starters scores a touchdown, as it happens.'
                      : `An alert as it happens when ${settings.bigPlays === 'roster' ? 'anyone on your rosters' : 'one of your starters'} scores a touchdown, gains 20 yards or more on a catch, run or return (40 for a passer), makes a field goal from 50 or more, or turns the ball over.`}
                </T>
              </View>
            )}
            {settings.notifyOffers && (
              <Pressable
                onPress={() => setSettings({ notifyMessages: !settings.notifyMessages })}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, opacity: pressed ? 0.85 : 1 })}
                accessibilityRole="switch"
                accessibilityState={{ checked: !!settings.notifyMessages }}
              >
                <View style={{ flex: 1 }}>
                  <T v="semi">Message alerts</T>
                  <T v="small" c="mute">
                    Also alert you to new Sleeper DMs and league chat messages, on the same check. Off by default: Sleeper’s own app already does this, and sooner.
                  </T>
                </View>
                <Toggle on={!!settings.notifyMessages} />
              </Pressable>
            )}
            {/* set apart from the alert buttons above it, and asked twice */}
            <View style={{ marginTop: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: t.surf2, gap: 8 }}>
              {askDisconnect ? (
                <>
                  <T v="smallSemi" c="warn">
                    Disconnect? Offers, lineups, messages and alerts stop working until you connect again.
                  </T>
                  <Row gap={8}>
                    <Btn
                      size="sm"
                      label="Yes, disconnect"
                      style={{ minHeight: 40 }}
                      onPress={() => {
                        setAskDisconnect(false)
                        void disableOfferAlerts()
                        void disconnectSleeper()
                      }}
                    />
                    <Btn size="sm" label="Stay connected" style={{ minHeight: 40 }} onPress={() => setAskDisconnect(false)} />
                  </Row>
                </>
              ) : (
                <Pressable onPress={() => setAskDisconnect(true)} hitSlop={8} style={{ minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' }} accessibilityRole="button">
                  <T v="smallSemi" c="neg">
                    Disconnect Sleeper
                  </T>
                </Pressable>
              )}
            </View>
          </>
        ) : connecting ? (
          <SleeperConnect onDone={() => setConnecting(false)} />
        ) : (
          <>
            <T size={14} c="ink2">
              Not connected. Connect Sleeper to send trade offers and set lineups straight from Monte.
            </T>
            <Btn size="sm" label="Connect Sleeper" onPress={() => setConnecting(true)} style={{ minHeight: 40 }} />
          </>
        )}
      </Card>

      <View style={[line, { paddingVertical: 14, borderRadius: R.card }]}>
        <View style={{ flex: 1 }}>
          <T v="small" c="mute">
            {guest ? 'Guest mode' : 'Sleeper account'}
          </T>
          <T v="bold">{guest ? `Looking at ${hide ? 'a friend' : guest.name}’s leagues` : hide ? 'You' : settings.displayName}</T>
        </View>
        {guest ? <Btn size="sm" label="My leagues" onPress={exitGuest} /> : <Btn size="sm" label="Switch user" onPress={switchUser} />}
      </View>
    </ScrollView>
  )
}
