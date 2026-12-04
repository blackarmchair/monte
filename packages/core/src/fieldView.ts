// The field as a broadcast camera sees it, and a play drawn on it: pure geometry, so the desktop
// (SVG) and the phone (react-native-svg) draw the same scene from the same numbers.
// A point on the field is [x, w, h] in yards: x from the away team's goal line (-10 and 110 are the
// backs of the end zones), w across the field from the near sideline (0) to the far one (53.33),
// h above the turf. The camera sits high behind the near sideline, so the far side is narrower.
import type { NflPlay } from './nflLive'

export type P3 = [x: number, w: number, h: number]
export type XY = [x: number, y: number]
export const FIELD_W = 160 / 3
const MID = FIELD_W / 2

export type Camera = {
  /** the picture's size, in the units `pt` returns */
  width: number
  height: number
  pt: (x: number, w: number, h?: number) => XY
  /** picture units per yard for something standing at this spot */
  scale: (x: number, w: number) => number
  /** an SVG matrix that lays flat artwork (in yards, y towards the camera) on the turf at this spot */
  flat: (x: number, w: number) => string
}

/** A camera 46 yards behind the near sideline and 66 up, aimed at midfield, fitted to `width`. */
export function fieldCamera(width = 1200, headroom = 0.2): Camera {
  const D = 46
  const HC = 66
  const pitch = Math.atan(HC / (D + MID))
  const cos = Math.cos(pitch)
  const sin = Math.sin(pitch)
  const raw = (x: number, w: number, h = 0): [number, number, number] => {
    const dx = x - 50
    const dy = w + D
    const dz = h - HC
    const depth = dy * cos - dz * sin
    return [dx / depth, -(dy * sin + dz * cos) / depth, depth]
  }
  const corners = [raw(-10, 0), raw(110, 0), raw(-10, FIELD_W), raw(110, FIELD_W)]
  const minX = Math.min(...corners.map(c => c[0]))
  const maxX = Math.max(...corners.map(c => c[0]))
  const minY = Math.min(...corners.map(c => c[1]))
  const maxY = Math.max(...corners.map(c => c[1]))
  const pad = width * 0.015
  const k = (width - 2 * pad) / (maxX - minX)
  const top = (maxY - minY) * k * headroom + pad
  const pt = (x: number, w: number, h = 0): XY => {
    const r = raw(x, w, h)
    return [pad + (r[0] - minX) * k, top + (r[1] - minY) * k]
  }
  const r2 = (v: number) => Math.round(v * 1000) / 1000
  return {
    width,
    height: Math.round(top + (maxY - minY) * k + pad),
    pt,
    scale: (x, w) => k / raw(x, w)[2],
    flat: (x, w) => {
      const o = pt(x, w)
      const ex = pt(x + 1, w)
      const ey = pt(x, w - 1)
      return `matrix(${r2(ex[0] - o[0])} ${r2(ex[1] - o[1])} ${r2(ey[0] - o[0])} ${r2(ey[1] - o[1])} ${r2(o[0])} ${r2(o[1])})`
    },
  }
}

const f1 = (v: number) => Math.round(v * 10) / 10
const poly = (pts: XY[]) => pts.map(p => `${f1(p[0])},${f1(p[1])}`).join(' ')
const path = (pts: XY[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${f1(p[0])} ${f1(p[1])}`).join('')

export type FieldArt = {
  /** five-yard bands of turf, alternating shade; end zones are 'away' and 'home' */
  bands: Array<{ points: string; kind: 'a' | 'b' | 'away' | 'home' }>
  /** yard lines (every five; `major` on the tens), the sidelines and the goal lines */
  lines: Array<{ x1: number; y1: number; x2: number; y2: number; major: boolean }>
  /** the numbers along both sidelines, laid on the turf */
  numbers: Array<{ text: string; matrix: string }>
  /** where each end zone's lettering goes, laid on the turf and turned to read along it */
  zones: Array<{ side: 'away' | 'home'; matrix: string }>
  /** the whole field, end zones included, as one polygon */
  outline: string
  /** both goal posts as line segments, back to front */
  posts: Array<{ x1: number; y1: number; x2: number; y2: number }>
}

export function fieldArt(cam: Camera): FieldArt {
  const quad = (x0: number, x1: number) => poly([cam.pt(x0, 0), cam.pt(x1, 0), cam.pt(x1, FIELD_W), cam.pt(x0, FIELD_W)])
  const bands: FieldArt['bands'] = [{ points: quad(-10, 0), kind: 'away' }]
  for (let x = 0; x < 100; x += 5) bands.push({ points: quad(x, x + 5), kind: (x / 5) % 2 ? 'b' : 'a' })
  bands.push({ points: quad(100, 110), kind: 'home' })
  const seg = (a: XY, b: XY) => ({ x1: f1(a[0]), y1: f1(a[1]), x2: f1(b[0]), y2: f1(b[1]) })
  const lines: FieldArt['lines'] = []
  for (let x = 0; x <= 100; x += 5) lines.push({ ...seg(cam.pt(x, 0), cam.pt(x, FIELD_W)), major: x % 10 === 0 })
  for (const w of [0, FIELD_W]) lines.push({ ...seg(cam.pt(-10, w), cam.pt(110, w)), major: true })
  for (const x of [-10, 110]) lines.push({ ...seg(cam.pt(x, 0), cam.pt(x, FIELD_W)), major: true })
  const numbers: FieldArt['numbers'] = []
  for (let x = 10; x <= 90; x += 10) for (const w of [9, FIELD_W - 6]) numbers.push({ text: String(x <= 50 ? x : 100 - x), matrix: cam.flat(x, w) })
  // A goal post: the stem at the back line, the crossbar 10 feet up and 18.5 feet wide, uprights to 35 feet.
  const post = (x: number) => {
    const half = 18.5 / 6
    const bar = 10 / 3
    const tip = 35 / 3
    return [
      seg(cam.pt(x, MID, 0), cam.pt(x, MID, bar)),
      seg(cam.pt(x, MID - half, bar), cam.pt(x, MID + half, bar)),
      seg(cam.pt(x, MID + half, bar), cam.pt(x, MID + half, tip)),
      seg(cam.pt(x, MID - half, bar), cam.pt(x, MID - half, tip)),
    ]
  }
  return {
    bands,
    lines,
    numbers,
    zones: [
      { side: 'away', matrix: cam.flat(-5, MID) },
      { side: 'home', matrix: cam.flat(105, MID) },
    ],
    outline: quad(-10, 110),
    posts: [...post(-10), ...post(110)],
  }
}

/** One stretch of a play: the ball in the air (a pass, a kick) or carried along the ground. */
export type Leg = { kind: 'air' | 'ground'; from: P3; to: P3; /** the arc's height, yards */ apex: number }

/** Which side of the formation the call names: +1 the offence's left, -1 its right, 0 the middle or unsaid. */
const sideOf = (text: string) => (/\bleft\b/i.test(text) ? 1 : /\bright\b/i.test(text) ? -1 : 0)

/** A play as legs to draw. Where the feed is silent (how far a pass travelled sideways, where a
 *  runner cut) the picture is a sketch: the yard lines are real, the lane is read from the call. */
export function playLegs(p: Pick<NflPlay, 'type' | 'text' | 'team' | 'from' | 'to' | 'air' | 'gained'>, home: string): Leg[] {
  if (p.from == null) return []
  const dir = p.team === home ? -1 : 1
  const from = p.from
  const to = p.to ?? from
  const side = sideOf(p.text)
  // facing the way the offence drives, its left is the far sideline when it drives right
  const lane = (yards: number) => MID + dir * side * yards
  const clampX = (x: number) => Math.max(-9, Math.min(109, x))
  const type = p.type
  if (/field_goal|extra_point/.test(type)) {
    const missed = /miss|block|no_good/.test(type)
    return [{ kind: 'air', from: [clampX(from - dir * 7), MID, 0], to: [dir > 0 ? 110 : -10, missed ? MID + 9 : MID, missed ? 3 : 6], apex: 13 }]
  }
  if (/kickoff|punt/.test(type)) {
    const land = to !== from ? to : clampX(from + dir * 45)
    return [{ kind: 'air', from: [from, MID, 0], to: [land, MID, 0], apex: 20 }]
  }
  if (/^pass/.test(type) && !/sack/.test(type)) {
    const wide = lane(/deep/i.test(p.text) ? 16 : 12)
    const complete = /complete/.test(type) && !/incomplete/.test(type)
    const air = p.air ?? (complete ? (to - from) * dir * 0.6 : 10)
    const origin: P3 = [clampX(from - dir * 6), MID, 1.8]
    const land = clampX(from + dir * air)
    const dist = Math.hypot(land - origin[0], wide - MID)
    const legs: Leg[] = [{ kind: 'air', from: origin, to: [land, wide, complete ? 1.5 : 0], apex: Math.max(3, Math.min(15, dist * 0.32)) }]
    if (complete && Math.abs(to - land) >= 1) legs.push({ kind: 'ground', from: [land, wide, 0], to: [to, wide + (MID - wide) * 0.25, 0], apex: 0 })
    return legs
  }
  if (to === from) return []
  const reach = /\bend\b/i.test(p.text) ? 14 : /\btackle\b/i.test(p.text) ? 8 : /\bguard\b/i.test(p.text) ? 4 : side ? 8 : 0
  return [{ kind: 'ground', from: [from, MID, 0], to: [to, /sack|kneel/.test(type) ? MID : lane(reach), 0], apex: 0 }]
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** Where a leg is at `u` (0 to 1): a parabola through the air, or a run that bends out to its lane early. */
export function legPoint(l: Leg, u: number): P3 {
  if (l.kind === 'air') return [lerp(l.from[0], l.to[0], u), lerp(l.from[1], l.to[1], u), lerp(l.from[2], l.to[2], u) + 4 * l.apex * u * (1 - u)]
  const bend = 1 - (1 - u) * (1 - u)
  return [lerp(l.from[0], l.to[0], u), lerp(l.from[1], l.to[1], bend), 0]
}
const legLength = (l: Leg) => Math.hypot(l.to[0] - l.from[0], l.to[1] - l.from[1]) + (l.kind === 'air' ? l.apex : 0)

/** How long the play takes to draw, ms: longer plays take longer, within reason. */
export const playDuration = (legs: Leg[]) => (legs.length ? Math.max(700, Math.min(2200, 500 + 28 * legs.reduce((s, l) => s + legLength(l), 0))) : 0)

export type PlayFrame = {
  /** each pass or kick so far: its arc, and its track along the ground */
  arcs: Array<{ d: string; shadow: string }>
  /** each run so far, an arrow lying on the turf */
  ribbons: string[]
  /** the ball while it's in the air */
  ball: { x: number; y: number; r: number; shadowX: number; shadowY: number } | null
  /** where the play has got to on the turf, and how big things standing there look */
  tip: { x: number; y: number; scale: number }
  /** where it started (the passer, the kicker), for a second marker */
  origin: { x: number; y: number; scale: number }
  /** whoever ends up with the ball has it: false while a pass is still in the air */
  held: boolean
}

/** A run's arrow on the turf from the leg's start to `u`: a ribbon with a head, projected. */
function ribbon(cam: Camera, l: Leg, u: number): string {
  const N = 14
  const pts: P3[] = Array.from({ length: N + 1 }, (_, i) => legPoint(l, (u * i) / N))
  const len = pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0)
  if (len < 0.3) return ''
  const head = Math.min(3.2, len * 0.6)
  const halfW = 0.8
  const headW = 2.1
  const left: XY[] = []
  const right: XY[] = []
  let run = 0
  let tx = 1
  let tw = 0
  for (let i = 0; i <= N; i++) {
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(N, i + 1)]
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    tx = (b[0] - a[0]) / n
    tw = (b[1] - a[1]) / n
    if (i) run += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    if (run > len - head && i < N) continue
    const [x, w] = i === N ? [pts[N][0] - tx * head, pts[N][1] - tw * head] : pts[i]
    left.push(cam.pt(x - tw * halfW, w + tx * halfW))
    right.push(cam.pt(x + tw * halfW, w - tx * halfW))
  }
  const tipP = pts[N]
  const bx = tipP[0] - tx * head
  const bw = tipP[1] - tw * head
  return poly([...left, cam.pt(bx - tw * headW, bw + tx * headW), cam.pt(tipP[0], tipP[1]), cam.pt(bx + tw * headW, bw - tx * headW), ...right.reverse()])
}

/** The play at `t` (0 = the snap, 1 = over), ready to draw. */
export function playFrame(cam: Camera, legs: Leg[], t: number, fallback: P3): PlayFrame {
  const at = (p: P3) => ({ x: f1(cam.pt(p[0], p[1])[0]), y: f1(cam.pt(p[0], p[1])[1]), scale: cam.scale(p[0], p[1]) })
  if (!legs.length) return { arcs: [], ribbons: [], ball: null, tip: at(fallback), origin: at(fallback), held: true }
  const total = legs.reduce((s, l) => s + legLength(l), 0) || 1
  const frame: PlayFrame = { arcs: [], ribbons: [], ball: null, tip: at(legs[0].from), origin: at(legs[0].from), held: legs[0].kind === 'ground' }
  let t0 = 0
  for (const l of legs) {
    const span = legLength(l) / total
    const u = Math.max(0, Math.min(1, (t - t0) / span))
    t0 += span
    if (u <= 0) continue
    if (l.kind === 'air') {
      const N = 24
      const air: XY[] = []
      const ground: XY[] = []
      for (let i = 0; i <= N; i++) {
        const p = legPoint(l, (u * i) / N)
        air.push(cam.pt(p[0], p[1], p[2]))
        ground.push(cam.pt(p[0], p[1], 0))
      }
      frame.arcs.push({ d: path(air), shadow: path(ground) })
      const p = legPoint(l, u)
      if (u < 1) {
        const s = cam.pt(p[0], p[1], p[2])
        const g = cam.pt(p[0], p[1], 0)
        frame.ball = { x: f1(s[0]), y: f1(s[1]), r: cam.scale(p[0], p[1]) * 0.9, shadowX: f1(g[0]), shadowY: f1(g[1]) }
      }
      frame.held = u >= 1
      // whoever is waiting for it stands where it comes down
      frame.tip = at(l.to)
    } else {
      const r = ribbon(cam, l, u)
      if (r) frame.ribbons.push(r)
      frame.tip = at(legPoint(l, u))
      frame.held = true
    }
  }
  return frame
}
