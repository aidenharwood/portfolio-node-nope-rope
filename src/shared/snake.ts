import type { Box, Solids } from './solids.ts'

export const TICK = 1 / 60
/** Distance between one joint of a snake and the next */
export const LINK = 0.1
export const RADIUS = 0.055
/** A joint with something swallowed in it. Too fat for the gap under a door. */
export const LUMP = 0.105
export const MAX_NODES = 40
const TOP_SPEED = 4.5
const GRAVITY = 9.8

export const KEY = { forward: 1, back: 2, left: 4, right: 8, dart: 16, stiff: 32 } as const

export interface Input { keys: number; yaw: number; pitch: number }

export interface Snake {
  n: number
  /** Joints, head first: x, y, z of each */
  p: Float64Array
  v: Float64Array
  r: Float64Array
  /** Where it is in its side-to-side wiggle */
  phase: number
  puff: number
  winded: boolean
  /** Seconds of a lunge left, then seconds until the next, counted below zero */
  lunge: number
}

/** Something holding a joint in place. Strength 1 is immovable. */
export interface Pin { i: number; x: number; y: number; z: number; k: number }

export interface Env {
  solids: Solids
  /** Doors, glass and the like: solid only for now */
  gates: readonly Box[]
  /** x, y, z, r of other snakes' joints */
  others: ArrayLike<number>
  pins: readonly Pin[]
  /** 0 is nothing to drag, 1 is as much as it can manage */
  load: number
  /** Share of the body it can hold up in the air */
  lift: number
  speed: number
  puff: number
}

export function newSnake(n: number, puff = 4): Snake {
  return { n, p: new Float64Array(n * 3), v: new Float64Array(n * 3), r: new Float64Array(n).fill(RADIUS), phase: 0, puff, winded: false, lunge: -2 }
}

/** Lays a snake down in rows inside a rectangle, head at the front */
export function coilIn(s: Snake, x0: number, z0: number, x1: number, z1: number, y: number) {
  const along = z1 - z0, rowGap = 0.13
  let x = x1, z = z0, dir = 1, turned = 0
  for (let i = 0; i < s.n; i++) {
    s.p[i * 3] = Math.max(x0, x)
    s.p[i * 3 + 1] = y + s.r[i]!
    s.p[i * 3 + 2] = z
    if (turned > 0) { x -= LINK; turned -= LINK; if (turned <= 0) dir = -dir } else {
      z += dir * LINK
      if (z > z0 + along || z < z0) { z -= dir * LINK; x -= LINK; turned = rowGap - LINK; if (turned <= 0) dir = -dir }
    }
  }
  s.v.fill(0)
}

const from = new Float64Array(MAX_NODES * 3)
const support = new Int8Array(MAX_NODES)
const weight = new Float64Array(MAX_NODES)
/** How firmly each joint is held up by the ones resting on something, 0 to 1 */
const muscle = new Float64Array(MAX_NODES)
const touch: number[] = [0, 0, 0, 0]

/** How far a ball overlaps a box, and which way is out, left in `touch`. Returns whether it does. */
function overlap(x: number, y: number, z: number, r: number, b: Box): boolean {
  const dx = x - b.x, dy = y - b.y, dz = z - b.z
  const ax = Math.abs(dx) - b.hx, ay = Math.abs(dy) - b.hy, az = Math.abs(dz) - b.hz
  if (ax >= r || ay >= r || az >= r) return false
  if (ax <= 0 && ay <= 0 && az <= 0) {
    // Inside: out by the nearest face
    touch[0] = touch[1] = touch[2] = 0
    if (ax >= ay && ax >= az) { touch[0] = Math.sign(dx) || 1; touch[3] = r - ax } else if (ay >= az) { touch[1] = Math.sign(dy) || 1; touch[3] = r - ay } else { touch[2] = Math.sign(dz) || 1; touch[3] = r - az }
    return true
  }
  const nx = ax > 0 ? ax * Math.sign(dx) : 0, ny = ay > 0 ? ay * Math.sign(dy) : 0, nz = az > 0 ? az * Math.sign(dz) : 0
  const d = Math.sqrt(nx * nx + ny * ny + nz * nz)
  if (d >= r) return false
  touch[0] = nx / d; touch[1] = ny / d; touch[2] = nz / d; touch[3] = r - d
  return true
}

/** Whether the straight line between two points goes through a box */
export function crosses(b: Box, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  let t0 = 0, t1 = 1
  const slab = (a: number, d: number, c: number, h: number) => {
    if (Math.abs(d) < 1e-9) return Math.abs(a - c) < h
    let u = (c - h - a) / d, w = (c + h - a) / d
    if (u > w) { const t = u; u = w; w = t }
    if (u > t0) t0 = u
    if (w < t1) t1 = w
    return t0 < t1
  }
  return slab(x0, x1 - x0, b.x, b.hx) && slab(y0, y1 - y0, b.y, b.hy) && slab(z0, z1 - z0, b.z, b.hz)
}

const nearGates: Box[] = []
const nearOthers: number[] = []

/**
 * One step of a snake. The browser runs it for its own snake at once, the server runs it again on
 * the same input, and the two agree because nothing here depends on anything else.
 *
 * The body is a chain of balls. Joints resting on something push along the body, so it follows its
 * own head like a train, and the front part can rear up as long as enough is left on the ground.
 */
export function stepSnake(s: Snake, input: Input, env: Env) {
  const { n, p, v, r } = s
  const k = input.keys
  const { solids, pins } = env

  // Only what is anywhere near matters
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (let i = 0; i < n; i++) {
    const x = p[i * 3]!, z = p[i * 3 + 2]!
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (z < z0) z0 = z
    if (z > z1) z1 = z
  }
  nearGates.length = nearOthers.length = 0
  for (const g of env.gates) if (g.x + g.hx > x0 - 0.3 && g.x - g.hx < x1 + 0.3 && g.z + g.hz > z0 - 0.3 && g.z - g.hz < z1 + 0.3) nearGates.push(g)
  const o = env.others
  for (let j = 0; j < o.length; j += 4) if (o[j]! > x0 - 0.3 && o[j]! < x1 + 0.3 && o[j + 2]! > z0 - 0.3 && o[j + 2]! < z1 + 0.3) nearOthers.push(o[j]!, o[j + 1]!, o[j + 2]!, o[j + 3]!)

  // What each joint is resting on: 0 nothing, 1 something it can climb, 2 something under it
  let first = n
  for (let i = n - 1; i >= 0; i--) {
    const at = i * 3
    support[i] = resting(p[at]!, p[at + 1]!, p[at + 2]!, r[i]! + 0.014, solids, v, at)
    if (support[i]) first = i
  }

  // What the player wants
  const ahead = (k & KEY.forward ? 1 : 0)
  const back = k & KEY.back && !ahead ? 1 : 0
  const aside = (k & KEY.right ? 1 : 0) - (k & KEY.left ? 1 : 0)
  const stiff = (k & KEY.stiff) !== 0
  s.lunge = Math.max(-2, s.lunge - TICK)
  const lunging = s.lunge > 0
  const moving = !stiff && (ahead > 0 || aside !== 0 || lunging)
  const dart = (k & KEY.dart) !== 0 && moving && !s.winded
  if (dart) {
    s.puff = Math.max(0, s.puff - TICK * (1 + env.load))
    if (s.puff === 0) s.winded = true
  } else {
    s.puff = Math.min(env.puff, s.puff + TICK * 0.7)
    if (s.winded && s.puff > 1.2) s.winded = false
  }
  let speed = lunging ? 4.4 : (dart ? 3.1 : 1.65) * env.speed * (1 - 0.65 * env.load)

  // A little looking down is only the camera
  let climb = input.pitch + 0.24
  climb = Math.abs(climb) < 0.17 ? 0 : climb - Math.sign(climb) * 0.17
  climb = Math.max(-1.4, Math.min(1.45, climb * 1.35))
  const wiggle = moving && !lunging ? Math.sin(s.phase) * (dart ? 0.34 : 0.5) * Math.cos(climb) : 0
  const go = Math.atan2(-aside, ahead || (lunging && !aside) ? 1 : 0)
  const yaw = input.yaw + go + wiggle
  const flat = Math.cos(climb)
  const dx = -Math.sin(yaw) * flat, dy = Math.sin(climb), dz = -Math.cos(yaw) * flat
  if (moving) s.phase = (s.phase + TICK * speed * 5.2) % (Math.PI * 2)

  const reach = env.lift * n * (lunging ? 1.3 : 1)
  let hold = first >= n ? 0 : 1 - (first - reach) / 3
  hold = Math.max(0, Math.min(1, hold))
  // Reared up as far as it goes: stop pushing, or it would fold up
  if (moving && dy > 0.12 && support[0] !== 1) speed *= Math.max(0, Math.min(1, (reach - first + 1) / 1.5))
  const hanging = pins.length > 0 && first >= n

  // A stretch with something under both ends holds itself up too, which is how it gets up onto things
  for (let i = 0; i < n; i++) muscle[i] = i < first ? hold : support[i] ? 1 : 0
  for (let i = first; i < n; i++) {
    if (support[i]) continue
    let end = i
    while (end < n && !support[end]) end++
    if (end < n) {
      const strong = Math.max(0, Math.min(1, 1 - (end - i - reach) / 3)) * 0.85
      for (let j = i; j < end; j++) muscle[j] = strong
    }
    i = end
  }

  const grip = 1 - Math.exp(-13 * TICK), rest = Math.exp(-13 * TICK)
  for (let i = 0; i < n; i++) {
    const at = i * 3
    const strong = muscle[i]!
    if (strong > 0) {
      if (moving || back) {
        let tx = dx, ty = dy, tz = dz
        if (back) {
          const j = Math.min(i, n - 2) * 3
          tx = p[j + 3]! - p[j]!; ty = p[j + 4]! - p[j + 1]!; tz = p[j + 5]! - p[j + 2]!
        } else if (i > 0) { tx = p[at - 3]! - p[at]!; ty = p[at - 2]! - p[at + 1]!; tz = p[at - 1]! - p[at + 2]! }
        const pace = (back ? 0.7 : 1) * speed / (Math.hypot(tx, ty, tz) || 1)
        const g = grip * strong
        v[at] = v[at]! + (tx * pace - v[at]!) * g
        v[at + 1] = v[at + 1]! + (ty * pace - v[at + 1]!) * g
        v[at + 2] = v[at + 2]! + (tz * pace - v[at + 2]!) * g
      } else {
        const f = 1 - (1 - rest) * strong
        v[at] = v[at]! * f
        v[at + 1] = v[at + 1]! * f
        v[at + 2] = v[at + 2]! * f
      }
    } else if (i === 0 && moving && hanging) {
      // Dangling by the tail: swing towards wherever it's looking
      v[0] = v[0]! + dx * 7 * TICK
      v[1] = v[1]! + dy * 5 * TICK
      v[2] = v[2]! + dz * 7 * TICK
    }
    if (support[i] !== 1) v[at + 1] = v[at + 1]! - GRAVITY * TICK * (support[i] ? 1 : 1 - strong)
    weight[i] = support[i] && (stiff || !(moving || back)) ? 0.3 : 1
    from[at] = p[at]!
    from[at + 1] = p[at + 1]!
    from[at + 2] = p[at + 2]!
    p[at] = p[at]! + v[at]! * TICK
    p[at + 1] = p[at + 1]! + v[at + 1]! * TICK
    p[at + 2] = p[at + 2]! + v[at + 2]! * TICK
  }
  for (const pin of pins) if (pin.k >= 1) weight[pin.i] = 0

  for (let round = 0; round < 8; round++) {
    for (const pin of pins) {
      const at = pin.i * 3
      p[at] = p[at]! + (pin.x - p[at]!) * pin.k
      p[at + 1] = p[at + 1]! + (pin.y - p[at + 1]!) * pin.k
      p[at + 2] = p[at + 2]! + (pin.z - p[at + 2]!) * pin.k
    }
    if (round % 2) for (let i = n - 2; i >= 0; i--) link(p, i, i + 1, LINK, 1, 0)
    else for (let i = 0; i < n - 1; i++) link(p, i, i + 1, LINK, 1, 0)
    if (stiff) {
      for (const gap of [2, 5, 9]) for (let i = 0; i + gap < n; i++) link(p, i, i + gap, LINK * gap, 0.5, 1)
    } else for (let i = 0; i + 2 < n; i++) link(p, i, i + 2, LINK * 1.72, 0.35, 1)
    if (round % 3 === 0) {
      for (let i = 0; i + 4 < n; i++) for (let j = i + 4; j < n; j++) apart(p, i, j, r[i]! + r[j]!)
      for (let i = 0; i < n; i++) for (let j = 0; j < nearOthers.length; j += 4) aside_(p, i, r[i]!, nearOthers, j)
    }
    for (let i = 0; i < n; i++) {
      const at = i * 3
      if (p[at + 1]! < r[i]!) p[at + 1] = r[i]!
      for (const b of solids.near(p[at]!, p[at + 2]!)) push(p, at, r[i]!, b)
      for (const b of nearGates) push(p, at, r[i]!, b)
    }
  }

  const still = !moving && !back
  for (let i = 0; i < n; i++) {
    const at = i * 3
    // Never through anything, however hard it was pulled
    if (blocked(solids, at, p)) { p[at] = from[at]!; p[at + 1] = from[at + 1]!; p[at + 2] = from[at + 2]! }
    let mx = p[at]! - from[at]!, my = p[at + 1]! - from[at + 1]!, mz = p[at + 2]! - from[at + 2]!
    if (still && support[i] && mx * mx + my * my + mz * mz < 1e-6) {
      p[at] = from[at]!; p[at + 1] = from[at + 1]!; p[at + 2] = from[at + 2]!
      mx = my = mz = 0
    }
    const fast = Math.hypot(mx, my, mz) / TICK
    const cap = fast > TOP_SPEED ? TOP_SPEED / fast : 1
    v[at] = mx / TICK * cap
    v[at + 1] = my / TICK * cap
    v[at + 2] = mz / TICK * cap
  }
}

/** Sets how thick each joint is, given which ones have something swallowed in them */
export function fatten(r: Float64Array, n: number, lumps: readonly number[]) {
  r.fill(RADIUS)
  for (const at of lumps) for (let k = -1; k <= 1; k++) if (at + k > 0 && at + k < n) r[at + k] = Math.max(r[at + k]!, k ? 0.08 : LUMP)
}

/** Starts a lunge if it's ready for one */
export function lunge(s: Snake): boolean {
  if (s.lunge > -1) return false
  s.lunge = 0.24
  return true
}

function resting(x: number, y: number, z: number, r: number, solids: Solids, v: Float64Array, at: number): number {
  if (y < r) return 2
  let best = 0
  const test = (b: Box) => {
    if (!overlap(x, y, z, r, b)) return
    if (touch[1]! > 0.4) best = 2
    else if (b.climb && best < 1) {
      best = 1
      // Clings on
      v[at] = v[at]! - touch[0]! * 0.25
      v[at + 2] = v[at + 2]! - touch[2]! * 0.25
    }
  }
  for (const b of solids.near(x, z)) test(b)
  for (const b of nearGates) test(b)
  for (let j = 0; j < nearOthers.length && best < 2; j += 4) {
    const ex = x - nearOthers[j]!, ey = y - nearOthers[j + 1]!, ez = z - nearOthers[j + 2]!, d = Math.hypot(ex, ey, ez)
    if (d < r + nearOthers[j + 3]! + 0.01 && ey > d * 0.35) best = 2
  }
  return best
}

function link(p: Float64Array, i: number, j: number, length: number, strength: number, onlyIfShort: number) {
  const a = i * 3, b = j * 3
  const dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6
  if (onlyIfShort && d >= length) return
  const wa = weight[i]!, wb = weight[j]!
  const sum = wa + wb
  if (!sum) return
  const c = ((d - length) / d / sum) * strength
  p[a] = p[a]! + dx * c * wa; p[a + 1] = p[a + 1]! + dy * c * wa; p[a + 2] = p[a + 2]! + dz * c * wa
  p[b] = p[b]! - dx * c * wb; p[b + 1] = p[b + 1]! - dy * c * wb; p[b + 2] = p[b + 2]! - dz * c * wb
}

function apart(p: Float64Array, i: number, j: number, length: number) {
  const a = i * 3, b = j * 3
  const dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!
  const d2 = dx * dx + dy * dy + dz * dz
  if (d2 >= length * length || d2 < 1e-9) return
  const d = Math.sqrt(d2), c = ((d - length) / d) * 0.25
  // Crossing itself goes over the top, not sideways
  p[a] = p[a]! + dx * c; p[a + 1] = p[a + 1]! + dy * c; p[a + 2] = p[a + 2]! + dz * c
  p[b] = p[b]! - dx * c; p[b + 1] = p[b + 1]! - dy * c; p[b + 2] = p[b + 2]! - dz * c
  if (Math.abs(dy) < 0.02) p[a + 1] = p[a + 1]! + 0.004
}

function aside_(p: Float64Array, i: number, r: number, others: number[], j: number) {
  const at = i * 3
  const dx = p[at]! - others[j]!, dy = p[at + 1]! - others[j + 1]!, dz = p[at + 2]! - others[j + 2]!
  const length = r + others[j + 3]!
  const d2 = dx * dx + dy * dy + dz * dz
  if (d2 >= length * length || d2 < 1e-9) return
  const d = Math.sqrt(d2), c = ((length - d) / d) * 0.5
  p[at] = p[at]! + dx * c; p[at + 1] = p[at + 1]! + dy * c + (Math.abs(dy) < 0.03 ? 0.006 : 0); p[at + 2] = p[at + 2]! + dz * c
}

function push(p: Float64Array, at: number, r: number, b: Box) {
  if (!overlap(p[at]!, p[at + 1]!, p[at + 2]!, r, b)) return
  const d = touch[3]!
  p[at] = p[at]! + touch[0]! * d
  p[at + 1] = p[at + 1]! + touch[1]! * d
  p[at + 2] = p[at + 2]! + touch[2]! * d
}

function blocked(solids: Solids, at: number, p: Float64Array): boolean {
  const x0 = from[at]!, y0 = from[at + 1]!, z0 = from[at + 2]!, x1 = p[at]!, y1 = p[at + 1]!, z1 = p[at + 2]!
  for (const b of solids.near(x1, z1)) if (crosses(b, x0, y0, z0, x1, y1, z1)) return !inside(b, x0, y0, z0)
  for (const b of nearGates) if (crosses(b, x0, y0, z0, x1, y1, z1)) return !inside(b, x0, y0, z0)
  return false
}

const inside = (b: Box, x: number, y: number, z: number) => Math.abs(x - b.x) < b.hx && Math.abs(y - b.y) < b.hy && Math.abs(z - b.z) < b.hz
