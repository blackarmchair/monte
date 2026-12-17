// Pull to refresh, the same on every page: pulling down re-reads the open league, drops the
// service's short-lived caches, and runs every reader on the page that is showing.
//
// A reader joins with useRefreshable (or useAppRefreshable, for data every page shares). Tabs stay
// mounted behind the one on show, so a reader only runs while its own screen has focus.
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { RefreshControl, type RefreshControlProps } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useTheme } from '@/ui/theme'
import { monte } from './monte'
import { useApp } from './store'

type Reader = { run: () => unknown; shown: () => boolean }
const readers = new Set<Reader>()

function useReader(run: () => unknown, shown: boolean) {
  const latest = useRef({ run, shown })
  latest.current = { run, shown }
  useEffect(() => {
    const r: Reader = { run: () => latest.current.run(), shown: () => latest.current.shown }
    readers.add(r)
    return () => void readers.delete(r)
  }, [])
}

/** Re-run this read when its page is pulled down. Return the promise and the spinner waits for it.
 *  Only runs while the screen it is drawn in has focus. */
export function useRefreshable(run: () => unknown) {
  useReader(run, useShown())
}

/** Whether the screen this is drawn in has focus. A bottom sheet sits outside the navigator, where
 *  asking throws: it is on show for as long as it is open. */
function useShown(): boolean {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useIsFocused()
  } catch {
    return true
  }
}

/** The same for data held above the screens, which every page draws from: runs on any pull. */
export function useAppRefreshable(run: () => unknown) {
  useReader(run, true)
}

/** Pull to refresh for a scrolling page: `control` goes in the scroller's `refreshControl`. */
export function usePull(): { refreshing: boolean; onRefresh: () => void; control: ReactElement<RefreshControlProps> } {
  const t = useTheme()
  const { refreshLeague } = useApp()
  const [refreshing, setRefreshing] = useState(false)
  const onRefresh = () => {
    setRefreshing(true)
    monte.flush()
    void refreshLeague()
      .catch(() => undefined)
      .then(() => Promise.allSettled([...readers].filter(r => r.shown()).map(async r => r.run())))
      .finally(() => setRefreshing(false))
  }
  return { refreshing, onRefresh, control: <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.mute} colors={[t.acc]} /> }
}
