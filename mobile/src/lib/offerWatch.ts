// Alerts on the phone (new offers, lineup trouble, waiver results, failing claims, trade deadlines,
// big plays by your starters): local notifications with no server, so the phone wakes itself.
// The native MonteWatch module (modules/monte-watch) sets an exact alarm, which Android delivers
// even in Doze; the alarm starts a foreground service that runs `watchLoop` below with no screen.
// The loop checks, sets the next alarm and ends, unless a game with your players is live: then it
// stays up and reads the play feed every half minute until the game is over.
// Android's own background job (15 minutes apart at best, when it chooses) stays as a second way
// in, and the check also runs whenever the app comes to the front. Nothing runs after a force-stop.
import * as BackgroundTask from 'expo-background-task'
import * as Notifications from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { requireOptionalNativeModule } from 'expo'
import { AppRegistry, AppState, Linking } from 'react-native'
import { compareVersions } from '@monte/core/appUpdate'
import { offerMessage } from '@monte/core/offerWatch'
import { appVersion, unannouncedUpdate } from './appUpdate'
import { monte } from './monte'
import { cacheRead, cacheWrite } from './storage'

const TASK = 'monte-offer-check'
const CHANNEL = 'offers'
const UPDATE_CHANNEL = 'updates'
const ALERT_CHANNEL = 'alerts'
/** GitHub is asked about new versions at most this often, however often the check runs. */
const UPDATE_EVERY_MS = 6 * 60 * 60 * 1000
let updateCheckedAt = 0
const INTERVAL_MIN = 15
/** The last tapped notification already acted on (Android keeps returning it on every launch). */
const HANDLED_KEY = 'notification-handled.txt'

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
})

/** A new version on GitHub, announced once. The tap opens its download. */
async function notifyUpdate() {
  if (Date.now() - updateCheckedAt < UPDATE_EVERY_MS) return
  updateCheckedAt = Date.now()
  const u = await unannouncedUpdate()
  if (!u) return
  await Notifications.setNotificationChannelAsync(UPDATE_CHANNEL, { name: 'App updates', importance: Notifications.AndroidImportance.DEFAULT })
  await Notifications.scheduleNotificationAsync({ content: { title: `Monte ${u.version} is ready`, body: 'Tap to download it.', data: { url: u.url } }, trigger: { channelId: UPDATE_CHANNEL } })
}

const PRESENCE_CHANNEL = 'presence'

/** Watched league-mates who just showed up on Sleeper. Its own channel, so it can be muted alone. */
async function notifyPresence() {
  const found = await monte.newPresence()
  if (!found.length) return
  await Notifications.setNotificationChannelAsync(PRESENCE_CHANNEL, { name: 'League-mates on Sleeper', importance: Notifications.AndroidImportance.HIGH })
  for (const m of found)
    await Notifications.scheduleNotificationAsync({ content: { title: m.title, body: m.body, data: m.leagueId ? { leagueId: m.leagueId } : {} }, trigger: { channelId: PRESENCE_CHANNEL } })
}

const MESSAGE_CHANNEL = 'messages'

/** New DMs and league chat messages (opt-in). Its own channel, so it can be muted alone. The tap opens the chat. */
async function notifyMessages() {
  const found = await monte.newMessages()
  if (!found.length) return
  await Notifications.setNotificationChannelAsync(MESSAGE_CHANNEL, { name: 'Messages', importance: Notifications.AndroidImportance.HIGH })
  for (const m of found) await Notifications.scheduleNotificationAsync({ content: { title: m.title, body: m.body, data: { chatKey: m.chatKey } }, trigger: { channelId: MESSAGE_CHANNEL } })
}

const PLAY_CHANNEL = 'plays'

/** Big plays by your starters. Says whether a game of theirs is live and when the next one kicks off. */
async function notifyBigPlays() {
  const found = await monte.newBigPlays()
  if (found.messages.length) {
    await Notifications.setNotificationChannelAsync(PLAY_CHANNEL, { name: 'Big plays', importance: Notifications.AndroidImportance.HIGH })
    for (const m of found.messages) await Notifications.scheduleNotificationAsync({ content: { title: m.title, body: m.body, data: { leagueId: m.leagueId } }, trigger: { channelId: PLAY_CHANNEL } })
  }
  return found
}

// The loop, the background job and the app coming to the front can all ask at once: they share one
// check, or two of them would each find the same offer new.
let checking: Promise<void> | null = null
function checkAndNotify(): Promise<void> {
  checking ??= runCheck().finally(() => (checking = null))
  return checking
}

async function runCheck() {
  await notifyUpdate().catch(() => undefined)
  await notifyPresence().catch(() => undefined)
  await notifyMessages().catch(() => undefined)
  const { fresh, all, hideNames } = await monte.newOffers()
  for (const o of fresh) {
    const { title, body } = offerMessage(o, hideNames)
    await Notifications.scheduleNotificationAsync({ content: { title, body, data: { leagueId: o.leagueId } }, trigger: { channelId: CHANNEL } })
  }
  const alerts = await monte.newAlerts(all)
  if (!alerts.length) return
  await Notifications.setNotificationChannelAsync(ALERT_CHANNEL, { name: 'Lineup, waivers and deadlines', importance: Notifications.AndroidImportance.HIGH })
  for (const m of alerts)
    await Notifications.scheduleNotificationAsync({ content: { title: m.title, body: m.body, data: m.leagueId ? { leagueId: m.leagueId } : {} }, trigger: { channelId: ALERT_CHANNEL } })
}

type WatchModule = {
  start(): boolean
  stop(): void
  scheduleAt(atMs: number): void
  setStatus(text: string): void
  batteryExempt(): boolean
  askBatteryExempt(): boolean
}
/** Null in a build made before the module existed, and off Android. */
const Watch = requireOptionalNativeModule<WatchModule>('MonteWatch')

/** Offers, waivers, lineups and the rest: this often. */
const CHECK_MS = INTERVAL_MIN * 60 * 1000
/** The play feed while a game of yours is live. */
const LIVE_MS = 30 * 1000
/** This many failed reads in a row (five minutes without Sleeper) and the loop leaves it to the next alarm. */
const MAX_MISSES = 10
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

let looping = false
/** One wake: check, then either set the next alarm and end, or stay with a live game. Never throws. */
async function watchLoop(): Promise<void> {
  if (looping || !Watch) return
  looping = true
  try {
    // First, in case the process dies before the end: there is always a next alarm.
    Watch.scheduleAt(Date.now() + CHECK_MS)
    let checkedAt = 0
    let misses = 0
    for (;;) {
      const s = await monte.getSettings()
      if (!s.notifyOffers && !s.watchOnline?.length) return
      if (Date.now() - checkedAt >= CHECK_MS) {
        checkedAt = Date.now()
        await checkAndNotify().catch(() => undefined)
        Watch.scheduleAt(Date.now() + CHECK_MS)
      }
      const plays = await notifyBigPlays().catch(() => null)
      misses = plays ? 0 : misses + 1
      // One line a look, for `adb logcat -s ReactNativeJS` when alerts are said to be late.
      console.log(`[watch] ${plays ? `${plays.messages.length} plays, ${plays.watching ? 'live' : 'idle'}` : 'no answer from Sleeper'}`)
      // A read that failed mid-game is tried again: the game is still on.
      const live = plays ? plays.watching : misses <= MAX_MISSES && checkedAt > 0 && wasLive
      wasLive = live
      if (!live) {
        // Up in time for the kickoff, or for the next check, whichever is first.
        const kickoff = plays?.nextKickoff ? Math.max(plays.nextKickoff + LIVE_MS, Date.now() + 60 * 1000) : Infinity
        Watch.scheduleAt(Math.min(checkedAt + CHECK_MS, kickoff))
        return
      }
      Watch.setStatus('Watching your players in live games')
      await sleep(LIVE_MS)
    }
  } catch {
    /* the alarm set at the top brings it back */
  } finally {
    looping = false
  }
}
let wasLive = false

// Registered at module scope for the same reason as the task below: the service starts it with no screen.
AppRegistry.registerHeadlessTask('MonteWatch', () => watchLoop)

// Must be defined at module scope, and this file imported from index.ts (not a route): Android
// starts the task without any screen, and expo-router loads routes only when it renders them.
TaskManager.defineTask(TASK, async () => {
  try {
    await checkAndNotify()
    return BackgroundTask.BackgroundTaskResult.Success
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed
  }
})

/** Ask for permission and start checking. False means the system said no. */
export async function enableOfferAlerts(): Promise<boolean> {
  // Android 13 shows the permission prompt only once a channel exists.
  await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Trade offers', importance: Notifications.AndroidImportance.HIGH })
  const granted = (await Notifications.getPermissionsAsync()).granted || (await Notifications.requestPermissionsAsync()).granted
  if (!granted) return false
  await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: INTERVAL_MIN })
  Watch?.start()
  // Without this Android cuts the network and the clock from under the watch once the phone dozes.
  if (Watch && !Watch.batteryExempt()) Watch.askBatteryExempt()
  return true
}

export async function disableOfferAlerts(): Promise<void> {
  Watch?.stop()
  if (await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK)
}

/** Whether Android lets the watch run while the phone dozes; null where there is no watch (an older build). */
export const batteryExempt = (): boolean | null => (Watch ? Watch.batteryExempt() : null)
export const askBatteryExempt = (): void => void Watch?.askBatteryExempt()

/** While the app runs: check on each return to the front, and open the league or the chat a tapped alert is about. */
export function watchOffers(openLeague: (leagueId: string) => void, openChat: (chatKey: string) => void): () => void {
  // Each time at the front also restarts the watch, so an alarm lost to an update or a kill comes back.
  const check = () => {
    void checkAndNotify().catch(() => undefined)
    void monte.getSettings().then(s => (s.notifyOffers || s.watchOnline?.length) && Watch?.start())
  }
  // getLastNotificationResponseAsync returns the last tap on every launch, however old: acting on
  // it each time reopened a stale "Monte 1.7.1 is ready" download after 1.7.2 was out. So a tap is
  // handled once, and an update link only opens while its version is newer than this app.
  const open = async (r: Notifications.NotificationResponse | null) => {
    if (!r) return
    const id = r.notification.request.identifier
    if ((await cacheRead(HANDLED_KEY).catch(() => null)) === id) return
    await cacheWrite(HANDLED_KEY, id).catch(() => undefined)
    const data = r.notification.request.content.data
    if (typeof data?.url === 'string' && data.url.startsWith('https://github.com/')) {
      const version = /Monte-(\d+\.\d+\.\d+)\.apk$/i.exec(data.url)?.[1]
      if (!version || compareVersions(version, appVersion) > 0) void Linking.openURL(data.url)
      return
    }
    if (typeof data?.chatKey === 'string') return openChat(data.chatKey)
    const leagueId = data?.leagueId
    if (typeof leagueId === 'string') openLeague(leagueId)
  }
  check()
  void Notifications.getLastNotificationResponseAsync().then(open)
  const state = AppState.addEventListener('change', s => s === 'active' && check())
  const tap = Notifications.addNotificationResponseReceivedListener(r => void open(r))
  return () => {
    state.remove()
    tap.remove()
  }
}
