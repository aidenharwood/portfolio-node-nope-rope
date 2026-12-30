import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DOOR_GAP } from '../src/shared/house.ts'
import { KEY, LINK, LUMP, RADIUS, newSnake, stepSnake, type Env } from '../src/shared/snake.ts'
import { Solids, type Box } from '../src/shared/solids.ts'

const LEVEL = -0.24
const world = (...boxes: Box[]): Env => ({ solids: new Solids(boxes), gates: [], others: [], pins: [], load: 0, lift: 0.45, speed: 1, puff: 4 })
const straight = (n = 22, y = RADIUS) => { const s = newSnake(n); for (let i = 0; i < n; i++) { s.p[i * 3 + 1] = y; s.p[i * 3 + 2] = i * LINK } return s }
const run = (s: ReturnType<typeof newSnake>, env: Env, keys: number, pitch: number, seconds: number) => { for (let i = 0; i < seconds * 60; i++) stepSnake(s, { keys, yaw: 0, pitch }, env) }
const ledge = (h: number): Box => ({ x: 0, y: h - 0.03, z: -1.5, hx: 1, hy: 0.03, hz: 0.9 })
const door: Box = { x: 0, y: 1.1, z: -0.8, hx: 1, hy: 1.1 - DOOR_GAP, hz: 0.03 }

test('slithers forwards, backs up, and keeps its length', () => {
  const s = straight(), env = world()
  run(s, env, KEY.forward, LEVEL, 2)
  assert.ok(s.p[2]! < -2, `only got to ${s.p[2]}`)
  const at = s.p[2]!
  run(s, env, KEY.back, LEVEL, 1)
  assert.ok(s.p[2]! > at + 0.4)
  let length = 0
  for (let i = 1; i < s.n; i++) length += Math.hypot(s.p[i * 3]! - s.p[i * 3 - 3]!, s.p[i * 3 + 1]! - s.p[i * 3 - 2]!, s.p[i * 3 + 2]! - s.p[i * 3 - 1]!)
  assert.ok(Math.abs(length - 21 * LINK) < 0.05)
})

test('rears up high enough to reach a door handle, and no higher than its body allows', () => {
  const s = straight()
  run(s, world(), KEY.forward, 1.2, 1.5)
  assert.ok(s.p[1]! > 0.8 && s.p[1]! < 1.3, `reared to ${s.p[1]}`)
})

for (const h of [0.45, 0.74, 0.9]) test(`gets up onto something ${h} m high`, () => {
  const s = straight(), env = world(ledge(h))
  run(s, env, KEY.forward, LEVEL, 0.2)
  for (let i = 0; i < 90 && s.p[1]! < h + 0.12; i++) stepSnake(s, { keys: KEY.forward, yaw: 0, pitch: 1.2 }, env)
  run(s, env, KEY.forward, LEVEL, 1.4)
  run(s, env, 0, LEVEL, 1)
  assert.ok(s.p[1]! > h && s.p[2]! < -1, `ended at ${s.p[1]}, ${s.p[2]}`)
})

test('fits under a door, but not after dinner', () => {
  const thin = straight(), fat = straight(), env = world(door)
  fat.r[8] = fat.r[9] = LUMP
  run(thin, env, KEY.forward, LEVEL, 3)
  run(fat, env, KEY.forward, LEVEL, 3)
  assert.ok(thin.p[(thin.n - 1) * 3 + 2]! < -0.9, 'the thin one should be all the way through')
  assert.ok(fat.p[9 * 3 + 2]! > -0.8, 'the lump should be stuck')
})

test('nothing gets through a wall, however hard it lunges', () => {
  const env = world({ x: 0, y: 1, z: -0.5, hx: 30, hy: 1, hz: 0.03 })
  for (const pitch of [LEVEL, 0.4, 1.3]) {
    const s = straight()
    for (let i = 0; i < 400; i++) { if (i % 80 === 0) s.lunge = 0.24; stepSnake(s, { keys: KEY.forward | KEY.dart, yaw: Math.sin(i) * 0.5, pitch }, env); for (let k = 0; k < s.n; k++) assert.ok(s.p[k * 3 + 2]! > -0.5 || s.p[k * 3 + 1]! > 1.9) }
  }
})

test('the same steps give the same snake', () => {
  const a = straight(), b = straight(), env = world(ledge(0.4))
  for (let i = 0; i < 300; i++) { const input = { keys: i % 90 < 60 ? 1 : 32, yaw: i * 0.01, pitch: Math.sin(i / 30) }; stepSnake(a, input, env); stepSnake(b, input, env) }
  assert.deepEqual([...a.p], [...b.p])
})
