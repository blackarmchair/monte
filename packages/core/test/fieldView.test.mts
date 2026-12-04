import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { FIELD_W, fieldArt, fieldCamera, legPoint, playDuration, playFrame, playLegs } from '../src/fieldView.ts'

const play = (over: Record<string, unknown>) => ({ type: 'rush', text: '', team: 'KC', from: 40, to: 48, air: null, gained: 8, ...over }) as Parameters<typeof playLegs>[0]

describe('field camera', () => {
  const cam = fieldCamera(1200)
  it('fits the field to the picture, the far sideline narrower and higher', () => {
    const nearL = cam.pt(-10, 0)
    const nearR = cam.pt(110, 0)
    const farL = cam.pt(-10, FIELD_W)
    const farR = cam.pt(110, FIELD_W)
    assert.ok(nearL[0] >= 0 && nearR[0] <= 1200)
    assert.ok(nearR[0] - nearL[0] > (farR[0] - farL[0]) * 1.3)
    assert.ok(farL[1] < nearL[1])
    assert.ok(nearL[1] <= cam.height && farL[1] > 0)
    // something in the air sits above its own shadow, and nearer things look bigger
    assert.ok(cam.pt(50, 20, 10)[1] < cam.pt(50, 20, 0)[1])
    assert.ok(cam.scale(50, 0) > cam.scale(50, FIELD_W))
  })
  it('lays out the turf', () => {
    const art = fieldArt(cam)
    assert.equal(art.bands.length, 22)
    assert.equal(art.numbers.length, 18)
    assert.equal(art.posts.length, 8)
    assert.match(art.zones[0].matrix, /^matrix\(/)
  })
})

describe('play legs', () => {
  it('draws a run on the ground, out to the side the call names', () => {
    const [leg, ...rest] = playLegs(play({ text: 'K.Walker rushed left end for 8 yards.' }), 'LAR')
    assert.equal(rest.length, 0)
    assert.equal(leg.kind, 'ground')
    assert.equal(leg.to[0], 48)
    // KC is away and drives right, so its left is the far sideline
    assert.ok(leg.to[1] > FIELD_W / 2)
    const home = playLegs(play({ team: 'LAR', from: 60, to: 52, text: 'rushed left end' }), 'LAR')[0]
    assert.ok(home.to[1] < FIELD_W / 2)
  })
  it('draws a completion as a throw then the run after the catch', () => {
    const legs = playLegs(play({ type: 'pass_complete', text: 'pass short right complete', to: 55, air: 6, gained: 15 }), 'LAR')
    assert.deepEqual(legs.map(l => l.kind), ['air', 'ground'])
    assert.equal(legs[0].from[0], 34)
    assert.equal(legs[0].to[0], 46)
    assert.equal(legs[1].to[0], 55)
    assert.ok(legPoint(legs[0], 0.5)[2] > 2)
    assert.equal(legPoint(legs[1], 0.5)[2], 0)
  })
  it('stops an incompletion where it fell, sends a kick through the posts, and leaves a timeout alone', () => {
    assert.deepEqual(playLegs(play({ type: 'pass_incomplete', text: 'pass incomplete deep left', to: 40, air: 22 }), 'LAR').map(l => l.kind), ['air'])
    const fg = playLegs(play({ type: 'field_goal', from: 75, to: 75 }), 'LAR')[0]
    assert.equal(fg.to[0], 110)
    assert.ok(fg.to[2] > 3)
    assert.deepEqual(playLegs(play({ from: null }), 'LAR'), [])
    assert.deepEqual(playLegs(play({ to: 40 }), 'LAR'), [])
  })
})

describe('play frames', () => {
  const cam = fieldCamera(1200)
  const legs = playLegs(play({ type: 'pass_complete', text: 'pass deep left complete', to: 70, air: 20, gained: 30 }), 'LAR')
  it('grow from the snap to the whistle', () => {
    const start = playFrame(cam, legs, 0, [40, 26, 0])
    assert.equal(start.arcs.length, 0)
    assert.equal(start.held, false)
    const mid = playFrame(cam, legs, 0.3, [40, 26, 0])
    assert.equal(mid.arcs.length, 1)
    assert.ok(mid.ball)
    assert.equal(mid.held, false)
    const end = playFrame(cam, legs, 1, [40, 26, 0])
    assert.equal(end.ribbons.length, 1)
    assert.equal(end.ball, null)
    assert.equal(end.held, true)
    assert.ok(end.tip.x > mid.origin.x)
    assert.ok(playDuration(legs) >= 700 && playDuration(legs) <= 2200)
  })
  it('stand still for a row with nothing to draw', () => {
    const f = playFrame(cam, [], 0.5, [40, 26, 0])
    assert.deepEqual([f.arcs.length, f.ribbons.length, f.held], [0, 0, true])
    assert.equal(playDuration([]), 0)
  })
})
