// Picks: where your picks land (Pick odds) and how the rookie draft went (Draft).
import { ScrollView } from 'react-native'
import { usePull } from '@/lib/refresh'
import { useApp } from '@/lib/store'
import { Tabs, useTopOnFocus } from '@/ui/kit'
import { useTheme } from '@/ui/theme'
import DraftPanel from './Draft'
import PickOdds from './PickOdds'

export default function Picks() {
  const t = useTheme()
  const { picksSeg, setPicksSeg, context } = useApp()
  const scroll = useTopOnFocus<ScrollView>()
  const pull = usePull()
  return (
    <ScrollView
      ref={scroll}
      refreshControl={pull.control}
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 28, gap: 16 }}
      keyboardShouldPersistTaps="handled"
    >
      <Tabs
        value={picksSeg}
        onChange={v => {
          setPicksSeg(v)
          scroll.current?.scrollTo({ y: 0, animated: false })
        }}
        options={[
          { value: 'odds', label: 'Pick odds' },
          // just "Draft": it holds every season's, with the year picked inside
          { value: 'draft', label: 'Draft' },
        ]}
      />
      {picksSeg === 'odds' ? <PickOdds /> : <DraftPanel />}
    </ScrollView>
  )
}
