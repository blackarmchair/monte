// Monte's mobile building blocks, in the broadcast look: Barlow at 15px, meta at 13px; headings,
// labels and buttons in heavy upper-case Barlow Condensed, scores in its italic; square-cornered
// blocks on surf, portraits on a tile of the team's colour, heat chips, and no 1px dividers: items
// sit 6 to 8px apart. Colours only from the theme.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Keyboard,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import SliderBase from '@react-native-community/slider'
import { Image } from 'expo-image'
import { useFocusEffect } from 'expo-router'
import { TEMPLATE_URL } from '@monte/core/appUpdate'
import { useApp } from '@/lib/store'
import { usePull } from '@/lib/refresh'
import { edgeFade, font, grad, heat, ON_COLOR, R, rankHeat, ring, teamColor, useTheme, type Palette } from './theme'
import { Icon } from './icons'
import { useOverlay } from './overlay'

export type Tone = 'ink' | 'ink2' | 'mute' | 'acc' | 'pos' | 'neg' | 'warn'

// ---- text ---------------------------------------------------------------------------------
type Variant = 'body' | 'medium' | 'semi' | 'bold' | 'small' | 'smallSemi' | 'label' | 'title' | 'head' | 'cap' | 'num'
const VARIANT: Record<Variant, TextStyle> = {
  body: { fontFamily: font.sans, fontSize: 15, lineHeight: 21 },
  medium: { fontFamily: font.sansMed, fontSize: 15, lineHeight: 21 },
  semi: { fontFamily: font.sansSemi, fontSize: 15, lineHeight: 21 },
  bold: { fontFamily: font.sansBold, fontSize: 15, lineHeight: 21 },
  small: { fontFamily: font.sans, fontSize: 13, lineHeight: 18 },
  smallSemi: { fontFamily: font.sansSemi, fontSize: 13, lineHeight: 18 },
  /** bio keys and table heads: small uppercase */
  label: { fontFamily: font.cond, fontSize: 13, letterSpacing: 0.5, textTransform: 'uppercase' },
  /** verdicts and hero lines */
  head: { fontFamily: font.sansBold, fontSize: 24, lineHeight: 29, letterSpacing: -0.24 },
  /** page and sheet titles */
  title: { fontFamily: font.cond, fontSize: 24, lineHeight: 27, letterSpacing: 0.4, textTransform: 'uppercase' },
  /** button and tab words, slot tags */
  cap: { fontFamily: font.cond, fontSize: 16, lineHeight: 19, letterSpacing: 0.4, textTransform: 'uppercase' },
  /** scores and other big numbers */
  num: { fontFamily: font.num, fontSize: 30, lineHeight: 30 },
}

export function T(props: {
  v?: Variant
  c?: Tone
  color?: string
  size?: number
  /** tabular figures */
  num?: boolean
  style?: StyleProp<TextStyle>
  lines?: number
  children: ReactNode
  onPress?: () => void
}) {
  const t = useTheme()
  const v = props.v ?? 'body'
  const color = props.color ?? t[props.c ?? (v === 'label' ? 'mute' : 'ink')]
  return (
    <Text
      numberOfLines={props.lines}
      onPress={props.onPress}
      style={[
        VARIANT[v],
        { color },
        props.size ? { fontSize: props.size, lineHeight: Math.round(props.size * (v === 'num' ? 0.95 : v === 'title' || v === 'cap' || v === 'label' ? 1.12 : props.size >= 24 ? 1.15 : 1.35)) } : null,
        props.num ? { fontVariant: ['tabular-nums'] } : null,
        props.style,
      ]}
    >
      {props.children}
    </Text>
  )
}

/** A section heading over a list: condensed capitals, with an optional right-hand slot. */
export function Section(props: { title: string; right?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 4 }, props.style]}>
      <T v="title" size={22}>
        {props.title}
      </T>
      {props.right}
    </View>
  )
}

// ---- layout -------------------------------------------------------------------------------
type Scrollable = { scrollTo?: (o: { y: number; animated: boolean }) => void; scrollToOffset?: (o: { offset: number; animated: boolean }) => void }
/** Coming back to a tab starts it at the top. */
export function useTopOnFocus<R extends Scrollable>() {
  const ref = useRef<R>(null)
  useFocusEffect(
    useCallback(() => {
      const r = ref.current
      if (r?.scrollToOffset) r.scrollToOffset({ offset: 0, animated: false })
      else r?.scrollTo?.({ y: 0, animated: false })
    }, []),
  )
  return ref
}

/**
 * The on-screen keyboard's height, 0 when it's down. Android runs edge-to-edge (Expo 57), so the
 * window no longer shrinks for the keyboard: a scroll view pads its bottom by this to reach fields
 * and results that would sit under it.
 */
export function useKeyboardHeight() {
  const [h, setH] = useState(0)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => setH(e.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardDidHide', () => setH(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return h
}

/** A scrolling screen body: 16px gutters, 4px under the header. `bottom` clears a floating bar.
 *  Pulling down refreshes the page (see lib/refresh), unless `onRefresh` says what to do instead. */
export function Screen(props: {
  children: ReactNode
  onRefresh?: () => void
  refreshing?: boolean
  gap?: number
  bottom?: number
  pad?: boolean
  contentStyle?: StyleProp<ViewStyle>
  scrollRef?: React.Ref<ScrollView>
}) {
  const t = useTheme()
  const pull = usePull()
  return (
    <ScrollView
      ref={props.scrollRef}
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={[
        { paddingHorizontal: props.pad === false ? 0 : 16, paddingTop: 4, paddingBottom: (props.bottom ?? 0) + 28, gap: props.gap ?? 12 },
        props.contentStyle,
      ]}
      refreshControl={props.onRefresh ? <RefreshControl refreshing={!!props.refreshing} onRefresh={props.onRefresh} tintColor={t.mute} colors={[t.acc]} /> : pull.control}
      keyboardShouldPersistTaps="handled"
    >
      {props.children}
    </ScrollView>
  )
}

/** A plain card on surf. */
export function Card(props: { children: ReactNode; style?: StyleProp<ViewStyle>; pad?: number; gap?: number; onPress?: () => void; radius?: number }) {
  const t = useTheme()
  const style: StyleProp<ViewStyle> = [{ backgroundColor: t.surf, borderRadius: props.radius ?? R.card, padding: props.pad ?? 16, gap: props.gap ?? 6 }, props.style]
  return props.onPress ? (
    <Pressable onPress={props.onPress} style={({ pressed }) => [style, pressed && { opacity: 0.85 }]}>
      {props.children}
    </Pressable>
  ) : (
    <View style={style}>{props.children}</View>
  )
}

/** The top-of-screen hero card: 20px radius, 20px padding. */
export const Hero = (props: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) => (
  <Card radius={R.hero} pad={20} gap={props.gap ?? 10} style={props.style}>
    {props.children}
  </Card>
)

/** The colour of the card a portrait sits in: its tile takes it. */
const TileColor = createContext<string | null>(null)

/**
 * A list card: a block on surf. `color` (team or NFL colour) goes to the portrait tile inside it
 * (see Headshot), not to the card. `selected` rings it in the accent (yours / picked), `candidate` thinly.
 */
export function GradCard(props: {
  children: ReactNode
  color: string | null
  selected?: boolean
  candidate?: boolean
  /** yours, on a list where the ring already means "selected": an accent bar down the left edge */
  mine?: boolean
  dim?: boolean
  onPress?: () => void
  onLongPress?: () => void
  minHeight?: number
  style?: StyleProp<ViewStyle>
  accessibilityLabel?: string
}) {
  const t = useTheme()
  const base: StyleProp<ViewStyle> = [
    {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: props.minHeight ?? 68,
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: R.card,
      opacity: props.dim ? 0.35 : 1,
    },
    { backgroundColor: t.surf },
    props.selected ? ring(t) : props.candidate ? ring(t, true) : props.mine ? ({ boxShadow: `inset 4px 0 0 ${t.acc}` } as ViewStyle) : null,
    props.style,
  ]
  if (!props.onPress && !props.onLongPress)
    return (
      <TileColor.Provider value={props.color}>
        <View style={base}>{props.children}</View>
      </TileColor.Provider>
    )
  return (
    <TileColor.Provider value={props.color}>
    <Pressable
      onPress={props.onPress}
      onLongPress={props.onLongPress}
      delayLongPress={480}
      accessibilityLabel={props.accessibilityLabel}
      style={({ pressed }) => [base, pressed && { opacity: props.dim ? 0.3 : 0.8 }]}
    >
      {props.children}
    </Pressable>
    </TileColor.Provider>
  )
}

export const Row = (props: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle>; wrap?: boolean; align?: ViewStyle['alignItems'] }) => (
  <View style={[{ flexDirection: 'row', alignItems: props.align ?? 'center', gap: props.gap ?? 8, flexWrap: props.wrap ? 'wrap' : 'nowrap' }, props.style]}>{props.children}</View>
)

/** Name over a meta line, truncating: the middle of almost every card. */
export function Stack2(props: { title: ReactNode; sub?: ReactNode; size?: number; titleC?: Tone; subC?: Tone; style?: StyleProp<ViewStyle>; right?: ReactNode }) {
  return (
    <View style={[{ flex: 1, minWidth: 0 }, props.style]}>
      <Row gap={8} style={{ minWidth: 0 }}>
        <T v="bold" size={props.size ?? 16} c={props.titleC} lines={1} style={{ flexShrink: 1 }}>
          {props.title}
        </T>
        {props.right}
      </Row>
      {props.sub != null && props.sub !== '' && (
        <T v="small" c={props.subC ?? 'ink2'} lines={1}>
          {props.sub}
        </T>
      )}
    </View>
  )
}

// ---- controls -----------------------------------------------------------------------------
// Three levels, each with its own look so a stack of them reads as a hierarchy: Tabs (words on a
// rule) are a screen's sections, Seg (blocks) is a mode within one, Pills (tinted chips) filter a list.

/** A screen's sections: condensed capitals on a rule, the chosen one underlined in the accent. */
/** `tight` trims the side padding so five tabs fit a narrow phone. */
export function Tabs<V extends string>(props: { value: V; options: Array<{ value: V; label: string }>; onChange: (v: V) => void; style?: StyleProp<ViewStyle>; tight?: boolean }) {
  const t = useTheme()
  return (
    <View style={[{ flexDirection: 'row', alignSelf: 'stretch' }, props.style]}>
      {props.options.map(o => {
        const on = o.value === props.value
        return (
          <Pressable
            key={o.value}
            onPress={() => props.onChange(o.value)}
            accessibilityRole="tab"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            style={{ flexGrow: 1, flexShrink: 1, minHeight: 44, paddingHorizontal: props.tight ? 4 : 8, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text numberOfLines={1} style={{ fontFamily: font.cond, textTransform: 'uppercase', letterSpacing: 0.4, fontSize: 16, color: on ? t.ink : t.mute }}>
              {o.label}
            </Text>
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: on ? 3 : 1, backgroundColor: on ? t.acc : t.surf2 }} />
          </Pressable>
        )
      })}
    </View>
  )
}

/** Segmented control: a row of blocks, the chosen one ink. `fill` spreads it out. */
export function Seg<V extends string | number>(props: {
  value: V
  options: Array<{ value: V; label: string }>
  onChange: (v: V) => void
  fill?: boolean
  /** with `fill`: size each option to its label, so a long one isn't cut off to keep them equal */
  fit?: boolean
  /** track colour; surf2 inside a surf card */
  track?: string
  style?: StyleProp<ViewStyle>
}) {
  const t = useTheme()
  return (
    <View style={[{ flexDirection: 'row', gap: 4, alignSelf: props.fill ? 'stretch' : 'flex-start' }, props.style]}>
      {props.options.map(o => {
        const on = o.value === props.value
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => props.onChange(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={{
              flex: props.fill && !props.fit ? 1 : undefined,
              flexGrow: props.fit ? 1 : undefined,
              minHeight: props.fill ? 40 : 36,
              paddingHorizontal: props.fit ? 8 : 12,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: R.btn,
              backgroundColor: on ? t.ink : props.track ?? t.surf,
            }}
          >
            <Text numberOfLines={1} style={{ fontFamily: font.cond, textTransform: 'uppercase', letterSpacing: 0.4, fontSize: props.fill ? 16 : 15, color: on ? t.bg : t.mute }}>
              {o.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** Filter chips; the chosen one is tinted in the accent. Scrolls sideways unless `bare`. */
export function Pills<V extends string>(props: {
  value: V
  options: Array<{ value: V; label: string }>
  onChange: (v: V) => void
  padX?: number
  bare?: boolean
  small?: boolean
  /** wrap onto more lines instead of scrolling sideways (short sets inside a card) */
  wrap?: boolean
  /** what the row sits on, for the fade at a clipped edge; defaults to the page background */
  on?: string
  /** an unselected pill's fill; surf2 for a row inside a surf card, where the default would vanish */
  track?: string
}) {
  const t = useTheme()
  const [view, setView] = useState({ w: 0, content: 0, x: 0 })
  const pills = props.options.map(o => {
    const on = o.value === props.value
    return (
      <Pressable
        key={o.value}
        onPress={() => props.onChange(o.value)}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        style={{
          minHeight: props.small ? 36 : 38,
          minWidth: 36,
          paddingHorizontal: props.small ? 8 : 14,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 6,
          backgroundColor: on ? t.accTint : props.track ?? t.surf,
          // the tint alone is faint on the page's black, so the chosen chip is also ringed
          ...(on ? ring(t, true) : null),
        }}
      >
        <Text style={{ fontFamily: font.sansSemi, fontSize: props.small ? 13 : 14, color: on ? t.ink : t.ink2 }}>{o.label}</Text>
      </Pressable>
    )
  })
  if (props.bare) return <>{pills}</>
  if (props.wrap) return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{pills}</View>
  // A row that runs off the screen gets a fade at the clipped edge, so it reads as scrollable.
  const bg = props.on ?? t.bg
  const moreRight = view.content - view.w - view.x > 4
  const moreLeft = view.x > 4
  const fade = { position: 'absolute', top: 0, bottom: 0, width: 32 } as const
  return (
    <View style={{ flexGrow: 0 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: 6, paddingHorizontal: props.padX ?? 0 }}
        scrollEventThrottle={32}
        // Read the event now: the updater runs later, after React Native has nulled nativeEvent.
        onLayout={e => {
          const w = e.nativeEvent.layout.width
          setView(v => ({ ...v, w }))
        }}
        onContentSizeChange={w => setView(v => ({ ...v, content: w }))}
        onScroll={e => {
          const x = e.nativeEvent.contentOffset.x
          setView(v => ({ ...v, x }))
        }}
      >
        {pills}
      </ScrollView>
      {moreLeft && <View pointerEvents="none" style={[fade, { left: 0 }, edgeFade(bg, 'left')]} />}
      {moreRight && <View pointerEvents="none" style={[fade, { right: 0 }, edgeFade(bg, 'right')]} />}
    </View>
  )
}

/**
 * A secondary choice (a sort, a view) as one quiet line, "Sort Lineup ⌄", that opens its options in
 * the sheet: a second selector row under a screen's tabs reads as another set of tabs.
 */
export function Choice<V extends string>(props: { label: string; value: V; options: Array<{ value: V; label: string }>; onChange: (v: V) => void }) {
  const t = useTheme()
  const { openSheet, closeSheet } = useOverlay()
  const current = props.options.find(o => o.value === props.value)?.label ?? ''
  const open = () =>
    openSheet(
      <View style={{ gap: 8 }}>
        <T v="title" style={{ paddingBottom: 4 }}>
          {props.label}
        </T>
        {props.options.map(o => (
          <Pressable
            key={o.value}
            onPress={() => {
              props.onChange(o.value)
              closeSheet()
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: o.value === props.value }}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, borderRadius: R.card, backgroundColor: t.surf, opacity: pressed ? 0.8 : 1 })}
          >
            <T v="semi" size={16} style={{ flex: 1 }}>
              {o.label}
            </T>
            <Check on={o.value === props.value} />
          </Pressable>
        ))}
      </View>,
    )
  return (
    <Pressable onPress={open} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${props.label}: ${current}`} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, opacity: pressed ? 0.7 : 1 })}>
      <T v="small" c="mute">
        {props.label}
      </T>
      <T v="smallSemi">{current}</T>
      <Icon name="chevronDown" size={13} color={t.mute} stroke={2.4} />
    </Pressable>
  )
}

/** Block buttons, worded in condensed capitals: primary is accent, secondary sits on surf2, link is accent text. */
export function Btn(props: {
  label: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'link'
  disabled?: boolean
  size?: 'sm' | 'md' | 'lg'
  full?: boolean
  /** background for a secondary button that sits on bg rather than a card */
  bg?: string
  style?: StyleProp<ViewStyle>
}) {
  const t = useTheme()
  const kind = props.kind ?? 'secondary'
  if (kind === 'link')
    return (
      <Pressable onPress={props.onPress} disabled={props.disabled} hitSlop={10} style={[{ minHeight: 36, justifyContent: 'center' }, props.style]}>
        <Text style={{ fontFamily: font.sansSemi, fontSize: 14, color: props.disabled ? t.mute : t.acc }}>{props.label}</Text>
      </Pressable>
    )
  const primary = kind === 'primary'
  const h = props.size === 'sm' ? 36 : props.size === 'lg' ? 52 : 44
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      style={({ pressed }) => [
        {
          minHeight: h,
          paddingHorizontal: props.size === 'sm' ? 14 : 18,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: R.btn,
          // a primary that can't be pressed goes neutral rather than a faded accent
          backgroundColor: primary && !props.disabled ? t.acc : props.bg ?? t.surf2,
          alignSelf: props.full ? 'stretch' : 'flex-start',
          opacity: props.disabled && !primary ? 0.45 : pressed ? 0.8 : 1,
        },
        props.style,
      ]}
    >
      <Text numberOfLines={1} style={{ fontFamily: font.cond, textTransform: 'uppercase', letterSpacing: 0.4, fontSize: props.size === 'lg' ? 19 : props.size === 'sm' ? 16 : 17, color: primary ? (props.disabled ? t.mute : t.accInk) : t.ink }}>
        {props.label}
      </Text>
    </Pressable>
  )
}

/** On/off switch: 46×28 track in acc (on) or surf2 (off). */
export function Toggle({ on }: { on: boolean }) {
  const t = useTheme()
  return (
    <View style={{ width: 46, height: 28, borderRadius: 6, backgroundColor: on ? t.acc : t.surf2 }}>
      <View style={{ position: 'absolute', top: 3, left: on ? 21 : 3, width: 22, height: 22, borderRadius: 4, backgroundColor: on ? t.accInk : t.mute }} />
    </View>
  )
}

export function Slider(props: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; onDone?: (v: number) => void }) {
  const t = useTheme()
  return (
    <SliderBase
      style={{ flex: 1, height: 40 }}
      value={props.value}
      minimumValue={props.min}
      maximumValue={props.max}
      step={props.step}
      onValueChange={props.onChange}
      onSlidingComplete={props.onDone}
      minimumTrackTintColor={t.acc}
      maximumTrackTintColor={t.surf2}
      thumbTintColor={t.acc}
    />
  )
}

/** A round text field on surf. */
export function Field(props: TextInputProps & { icon?: ReactNode; boxStyle?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  const { icon, boxStyle, style, ...rest } = props
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 16, borderRadius: 6, backgroundColor: t.surf }, boxStyle]}>
      {icon}
      <TextInput
        placeholderTextColor={t.mute}
        autoCorrect={false}
        style={[{ flex: 1, minWidth: 0, color: t.ink, fontFamily: font.sans, fontSize: 16, paddingVertical: 10 }, style]}
        {...rest}
      />
    </View>
  )
}

/** A − value + stepper. */
export function Stepper(props: { value: number; onDec: () => void; onInc: () => void }) {
  const t = useTheme()
  const b = (label: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      accessibilityLabel={label === '−' ? 'Earlier' : 'Later'}
      style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: t.surf2, opacity: pressed ? 0.7 : 1 })}
    >
      <Text style={{ fontFamily: font.sans, fontSize: 18, color: t.ink }}>{label}</Text>
    </Pressable>
  )
  return (
    <Row gap={10}>
      {b('−', props.onDec)}
      <T v="bold" size={18} num style={{ width: 28, textAlign: 'center' }}>
        {props.value}
      </T>
      {b('+', props.onInc)}
    </Row>
  )
}

/** A check circle: accent with a drawn check when on (the ✓ glyph renders as a root sign in some Android fonts). */
export function Check({ on, off }: { on: boolean; off?: string }) {
  const t = useTheme()
  return (
    <View style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: on ? t.acc : off ?? 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {on && <Icon name="check" size={16} stroke={2.6} color={t.accInk} />}
    </View>
  )
}

// ---- data display ---------------------------------------------------------------------------
export const toneColor = (t: Palette, tone: Tone | 'mute') => t[tone]

/** A heat-coloured number: `v` is 0 (bad) … 1 (good), or pass `colors` from rankHeat. */
export function HeatChip(props: {
  label: string
  v?: number
  colors?: { bg: string; fg: string }
  minWidth?: number
  height?: number
  size?: number
  style?: StyleProp<ViewStyle>
}) {
  const t = useTheme()
  const c = props.colors ?? heat(t, props.v ?? 0.5)
  const h = props.height ?? 34
  return (
    <View
      style={[
        { minWidth: props.minWidth ?? 58, height: h, paddingHorizontal: 10, borderRadius: h >= 32 ? R.chip : 8, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' },
        props.style,
      ]}
    >
      <Text numberOfLines={1} style={{ fontFamily: font.sansBold, fontSize: props.size ?? 15, color: c.fg, fontVariant: ['tabular-nums'] }}>
        {props.label}
      </Text>
    </View>
  )
}

/** Heat tiles in a row: small key over a big value (team ranks, roster change after a trade). */
export function HeatTiles({ items, size = 21 }: { items: Array<{ k: string; v: string; colors: { bg: string; fg: string } }>; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {items.map(x => (
        <View key={x.k} style={{ flex: 1, minWidth: 0, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 6, backgroundColor: x.colors.bg, alignItems: 'center', gap: 2 }}>
          <Text numberOfLines={1} style={{ fontFamily: font.sansSemi, fontSize: 12, color: x.colors.fg, opacity: 0.8 }}>
            {x.k}
          </Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.sansBold, fontSize: size, lineHeight: Math.round(size * 1.15), color: x.colors.fg, fontVariant: ['tabular-nums'] }}>
            {x.v}
          </Text>
        </View>
      ))}
    </View>
  )
}

/** Small status tag: Out / IR (bad), Q / D (warn), Taxi (mid). */
export function Tag({ label, tone }: { label: string; tone: 'bad' | 'warn' | 'mid' | 'acc' }) {
  const t = useTheme()
  const bg = tone === 'bad' ? t.bad : tone === 'warn' ? t.warn : tone === 'acc' ? t.acc : t.mid
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4, backgroundColor: bg, alignSelf: 'center' }}>
      <Text style={{ fontFamily: font.cond, textTransform: 'uppercase', letterSpacing: 0.3, fontSize: 13, color: tone === 'mid' ? t.ink2 : tone === 'acc' ? t.accInk : ON_COLOR }}>{label}</Text>
    </View>
  )
}

/** A tile on surf: small mute key over a big number (sheet vs market, You vs Them). */
export function StatTile(props: { k: string; v: string; color?: string; size?: number; sub?: string }) {
  const t = useTheme()
  return (
    <View style={{ flex: 1, minWidth: 0, padding: 14, borderRadius: R.card, backgroundColor: t.surf, gap: 2 }}>
      <T v="small" c="mute">
        {props.k}
      </T>
      <T v="bold" size={props.size ?? 26} num color={props.color} lines={1}>
        {props.v}
      </T>
      {!!props.sub && (
        <T v="small" c="ink2" lines={1}>
          {props.sub}
        </T>
      )}
    </View>
  )
}

/** "Hamilton Family FF" -> "HF"; "NoSkill" -> "NO"; a trailing number wins the second slot ("Team #4" -> "T4"). */
export function teamInitials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean)
  const numeric = words.slice(1).find(w => /^\d+$/.test(w))
  if (words.length === 1) return words[0].replace(/\d+$/, '').slice(0, 2).toUpperCase() || words[0].slice(0, 2).toUpperCase()
  return ((words[0]?.[0] ?? '?') + (numeric ?? words[1]?.[0] ?? '')).toUpperCase()
}

/** A picture, or `children` (initials) only when there is none or it failed to load. A cut-out
 *  portrait is see-through around the head, so initials left underneath showed behind it. */
function Over({ src, radius, top, children }: { src: string | null | undefined; radius: number; top?: boolean; children: ReactNode }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!src || failed === src) return <>{children}</>
  return (
    <Image
      source={src}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius }}
      contentFit="cover"
      contentPosition={top ? 'top' : 'center'}
      cachePolicy="disk"
      onError={() => setFailed(src)}
    />
  )
}

/**
 * A team: a square tile in its colour with two dark initials, and its Sleeper avatar on top when it
 * has one (Hide names strips avatars, so the initials show).
 */
export function TeamAvatar({ rid, name, size = 44, src }: { rid: number; name: string; size?: number; src?: string | null }) {
  const { context } = useApp()
  const avatar = src !== undefined ? src : context?.rosters.find(r => r.roster_id === rid)?.avatar
  return (
    <View style={{ width: size, height: size, borderRadius: R.chip, backgroundColor: teamColor(rid), alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <Over src={avatar} radius={R.chip}>
        <Text style={{ fontFamily: font.sansBold, fontSize: size >= 56 ? 18 : size >= 40 ? 13 : 11, color: ON_COLOR }}>{teamInitials(name)}</Text>
      </Over>
    </View>
  )
}

const initialsOf = (name: string) => {
  const parts = name.replace(/\s+(Jr|Sr|II|III|IV|V)\.?$/i, '').trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}
/** Sleeper's CDN: thumbs in lists, the full cut-out on the player hero, logos for defenses. */
export const headshotUrl = (id: string, full = false) =>
  /^\d+$/.test(id)
    ? `https://sleepercdn.com/content/nfl/players/${full ? '' : 'thumb/'}${id}.jpg`
    : `https://sleepercdn.com/images/team_logos/nfl/${id.toLowerCase()}.png`

/**
 * A player's Sleeper headshot on a square tile; his initials only when there is no picture. The
 * tile is `color`, else the colour of the card it sits in (his NFL team's on a player card), else surf2.
 */
export function Headshot({ id, name, size = 46, color }: { id: string | null | undefined; name: string; size?: number; color?: string | null }) {
  const t = useTheme()
  const inherited = useContext(TileColor)
  const bg = color ?? inherited
  return (
    <View style={{ width: size, height: size, borderRadius: R.chip, backgroundColor: bg ?? t.surf2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      <Over src={id ? headshotUrl(id) : null} radius={R.chip} top>
        <Text style={{ fontFamily: font.sansBold, fontSize: size >= 44 ? 13 : 12, color: bg ? '#FFFFFF' : t.ink2 }}>{initialsOf(name)}</Text>
      </Over>
    </View>
  )
}

/** The league's circle: its Sleeper avatar over its initials. */
export function LeagueAvatar({ label, src, size = 42 }: { label: string; src?: string | null; size?: number }) {
  const t = useTheme()
  return (
    <View style={{ width: size, height: size, borderRadius: R.chip, backgroundColor: t.surf2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <Over src={src} radius={R.chip}>
        <Text style={{ fontFamily: font.sansBold, fontSize: 12, color: t.ink }}>{label}</Text>
      </Over>
    </View>
  )
}

/** Mini histogram: one bar per slot, the projected one in the accent. */
export function Histogram(props: { dist: number[]; at: number; height: number; gap?: number; dim?: string }) {
  const t = useTheme()
  const mx = Math.max(...props.dist, 1e-9)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: props.gap ?? 2, height: props.height }}>
      {props.dist.map((p, i) => (
        <View key={i} style={{ flex: 1, height: Math.max(2, (p / mx) * props.height), borderRadius: 2, backgroundColor: i + 1 === props.at ? t.acc : props.dim ?? t.surf2 }} />
      ))}
    </View>
  )
}

// ---- states ---------------------------------------------------------------------------------
export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const t = useTheme()
  return (
    <Card gap={10}>
      <T size={14} color={t.neg}>
        {message}
      </T>
      {onRetry && <Btn size="sm" label="Retry" onPress={onRetry} />}
    </Card>
  )
}

/** A short line on a surf card: warnings, tips, roster-full notes. */
export function Notice({ message, tone = 'warn', style }: { message: string; tone?: 'warn' | 'mute' | 'pos' | 'acc'; style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  return (
    <View style={[{ backgroundColor: tone === 'acc' ? t.accTint : t.surf, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 12 }, style]}>
      <T v="smallSemi" size={14} color={tone === 'mute' ? t.ink2 : t[tone]}>
        {message}
      </T>
    </View>
  )
}

/** A secondary block that stays shut until asked for: its title, a count, and a chevron. */
export function Fold({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  const t = useTheme()
  const [open, setOpen] = useState(false)
  return (
    <View style={{ gap: 8 }}>
      <Pressable
        onPress={() => setOpen(o => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 16, borderRadius: R.card, backgroundColor: t.surf, opacity: pressed ? 0.8 : 1 })}
      >
        <T v="semi" style={{ flex: 1 }}>
          {title}
        </T>
        {count != null && (
          <T v="small" c="mute" num>
            {count}
          </T>
        )}
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <Icon name="chevronDown" size={14} color={t.mute} stroke={2.4} />
        </View>
      </Pressable>
      {open && children}
    </View>
  )
}

/** A status line with no card of its own: what a Notice says when nothing needs doing about it. */
export function Note({ message, tone = 'warn' }: { message: string; tone?: 'warn' | 'mute' | 'pos' }) {
  const t = useTheme()
  return (
    <T v="small" color={tone === 'mute' ? t.ink2 : t[tone]}>
      {message}
    </T>
  )
}

/** How a screen's numbers are worked out, behind a quiet link instead of a paragraph under the list. */
export function About({ title, children, label = 'How this is worked out' }: { title: string; children: ReactNode; label?: string }) {
  const { openSheet } = useOverlay()
  const open = () =>
    openSheet(
      <View style={{ gap: 10 }}>
        <T v="title">{title}</T>
        <T c="ink2" style={{ lineHeight: 22 }}>
          {children}
        </T>
      </View>,
    )
  return (
    <Pressable onPress={open} hitSlop={8} accessibilityRole="button" style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
      <T v="small" c="mute" style={{ textDecorationLine: 'underline' }}>
        {label}
      </T>
    </Pressable>
  )
}

export function Loading({ label }: { label?: string }) {
  const t = useTheme()
  return (
    <Row gap={10} style={{ paddingVertical: 28, paddingHorizontal: 16, justifyContent: 'center' }}>
      <ActivityIndicator color={t.mute} />
      {!!label && (
        // Shrinks, so a long label wraps beside the spinner instead of running off the screen.
        <T c="mute" size={14} style={{ flexShrink: 1 }}>
          {label}
        </T>
      )}
    </Row>
  )
}

export function Empty({ message, style }: { message: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Card style={[{ alignItems: 'center', padding: 18 }, style]}>
      <T c="mute" size={14} style={{ textAlign: 'center' }}>
        {message}
      </T>
    </Card>
  )
}

/** Sheet missing: every sheet-backed screen shows this instead of a raw error, with the pick's
 *  progress and any error right here, since this is where the user tapped. */
export function NeedsSheet({ inset = true }: { inset?: boolean }) {
  const { sheetBusy, sheetError, pickSheet } = useApp()
  return (
    <View style={inset ? { paddingHorizontal: 16, paddingTop: 4 } : null}>
      <Hero>
        <T v="head">Pick your rankings sheet</T>
        <T c="ink2">
          Download the sheet as Excel (Google Sheets: File → Download → Microsoft Excel), save it to Files or Drive, then pick it here. Pick it again whenever the
          sheet updates.
        </T>
        {sheetError && <ErrorBox message={sheetError} />}
        <Btn label={sheetBusy ? 'Reading the sheet…' : 'Pick the .xlsx'} kind="primary" onPress={pickSheet} disabled={sheetBusy} style={{ marginTop: 6 }} />
        <Btn kind="link" label="No sheet? Get a blank template ↗" onPress={() => void Linking.openURL(TEMPLATE_URL)} style={{ alignSelf: 'center' }} />
      </Hero>
    </View>
  )
}

// ---- formatting -------------------------------------------------------------------------------
// Commas by hand: Hermes may ship without Intl, where toLocaleString() drops the separators.
const commas = (n: number) => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
export const num = (v: number) => (Math.round(v) < 0 ? '−' : '') + commas(v)
/** "+1,234" / "−1,234" / "0" */
export const signed = (v: number) => (Math.round(v) > 0 ? '+' : Math.round(v) < 0 ? '−' : '') + commas(v)
/** 12345 -> "12.3k", 850 -> "850" */
export const kfmt = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)))
export const pad2 = (n: number) => String(n).padStart(2, '0')
export const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th']
export { rankHeat }
