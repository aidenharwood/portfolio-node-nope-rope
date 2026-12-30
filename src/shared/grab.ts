import { solidGates, type House, type Vec } from './house.ts'
import { propDef, type PropKind } from './props.ts'
import { crosses, type Pin } from './snake.ts'

/** What a mouth or a tail can have hold of */
export const POINT = 1, PROP = 2, SNAKE = 3, KEITH = 4, CAT = 5
/** Places with a meaning, as the id of a POINT. Anything else is -1: something thin enough to hang on to. */
export const HANDLE_ID = 100, BOLT_ID = 200, GLASS_ID = 300
/** [what, id, x, y, z]. A place in the world for a POINT, in its own space for a PROP, and the joint in x for a SNAKE. */
export type Grab = [number, number, number, number, number]

export interface Quat { x: number; y: number; z: number; w: number }
export interface PropLike { id: number; kind: PropKind; at: Vec; turn: Quat }
export interface SnakeLike { id: number; n: number; p: ArrayLike<number> }

export function rotate(q: Quat, v: Vec): Vec {
  const [x, y, z] = v
  const ix = q.w * x + q.y * z - q.z * y, iy = q.w * y + q.z * x - q.x * z, iz = q.w * z + q.x * y - q.y * x, iw = -q.x * x - q.y * y - q.z * z
  return [ix * q.w - iw * q.x - iy * q.z + iz * q.y, iy * q.w - iw * q.y - iz * q.x + ix * q.z, iz * q.w - iw * q.z - ix * q.y + iy * q.x]
}
export const unrotate = (q: Quat, v: Vec) => rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, v)

const REACH = 0.24

interface Around {
  house: House
  open: number
  props: Iterable<PropLike>
  snakes: Iterable<SnakeLike>
  keith: { x: number; z: number; down: boolean } | null
  cat: { x: number; z: number } | null
}

/** What a mouth or tail at this place would take hold of. Things first, then friends, then the house. */
export function findGrab(me: number, at: Vec, world: Around, tail: boolean): Grab | null {
  let best: Grab | null = null, near = REACH
  const [x, y, z] = at
  // Nobody bites through glass, or a door
  const gates = solidGates(world.house, world.open).filter((g) => Math.abs(g.x - x) < g.hx + 0.6 && Math.abs(g.z - z) < g.hz + 0.6)
  const reachable = (bx: number, by: number, bz: number) =>
    !gates.some((b) => crosses(b, x, y, z, bx, by, bz)) && !world.house.solids.near(x, z).some((b) => crosses(b, x, y, z, bx, by, bz))
  for (const prop of world.props) {
    const local = unrotate(prop.turn, [x - prop.at[0], y - prop.at[1], z - prop.at[2]])
    const size = propDef(prop.kind).size
    const on = local.map((v, i) => Math.max(-size[i]! / 2, Math.min(size[i]! / 2, v))) as Vec
    const d = Math.hypot(local[0] - on[0], local[1] - on[1], local[2] - on[2])
    if (d < near && reachable(...prop.at)) { near = d; best = [PROP, prop.id, ...(on.map((v) => Math.round(v * 1000) / 1000) as Vec)] }
  }
  if (best) return best

  const { house } = world
  const point = (id: number, p: Vec, reach: number) => {
    const d = Math.hypot(x - p[0], y - p[1], z - p[2])
    if (d < reach && d - reach + REACH < near) { near = d - reach + REACH; best = [POINT, id, ...p] }
  }
  house.doors.forEach((door, i) => {
    if (!(world.open >> door.gate & 1)) door.handles.forEach((h, side) => point(HANDLE_ID + i * 2 + side, h, 0.36))
  })
  if (!(world.open >> 7 & 1)) point(BOLT_ID, house.bolt, 0.36)
  if (!tail) house.tanks.forEach((t, i) => { if (!(world.open >> i & 1) && x > t.x1 + 0.12) point(GLASS_ID + i, [t.glass[0], Math.max(t.y, Math.min(t.y + 0.5, y)), Math.max(t.z0, Math.min(t.z1, z))], 0.3) })
  if (best) return best

  if (world.keith && !tail && y < 1.1 && Math.hypot(x - world.keith.x, z - world.keith.z) < 0.42) return [KEITH, 0, 0, 0, 0]
  if (world.cat && !tail && y < 0.5 && Math.hypot(x - world.cat.x, z - world.cat.z) < 0.4) return [CAT, 0, 0, 0, 0]
  for (const s of world.snakes) {
    if (s.id === me) continue
    for (let i = 0; i < s.n; i++) {
      const d = Math.hypot(x - s.p[i * 3]!, y - s.p[i * 3 + 1]!, z - s.p[i * 3 + 2]!) - 0.08
      if (d < near && reachable(s.p[i * 3]!, s.p[i * 3 + 1]!, s.p[i * 3 + 2]!)) { near = d; best = [SNAKE, s.id, i, 0, 0] }
    }
  }
  if (best) return best

  // Table legs, rails, lamp posts
  for (const b of house.solids.near(x, z)) {
    const thin = (b.hx < 0.052 ? 1 : 0) + (b.hy < 0.052 ? 1 : 0) + (b.hz < 0.052 ? 1 : 0)
    if (thin < 2) continue
    const on: Vec = [Math.max(b.x - b.hx, Math.min(b.x + b.hx, x)), Math.max(b.y - b.hy, Math.min(b.y + b.hy, y)), Math.max(b.z - b.hz, Math.min(b.z + b.hz, z))]
    const d = Math.hypot(x - on[0], y - on[1], z - on[2])
    if (d < near) { near = d; best = [POINT, -1, x + (on[0] - x) * 0.4, y + (on[1] - y) * 0.4, z + (on[2] - z) * 0.4] }
  }
  return best
}

/**
 * What is holding a snake's joints in place, from who has hold of what. The browser works this out
 * the same way for its own snake, from where it last saw everyone else.
 */
export function pinsFor(
  me: number, n: number, mouth: Grab | 0 | null, tail: Grab | 0 | null,
  others: Iterable<{ id: number; n: number; p: ArrayLike<number>; mouth: Grab | 0 | null; tail: Grab | 0 | null }>,
  propAt: (id: number, local: Vec) => { at: Vec; mass: number } | null,
): Pin[] {
  const pins: Pin[] = []
  const list = [...others]
  for (const [grab, i] of [[mouth, 0], [tail, n - 1]] as const) {
    if (!grab) continue
    if (grab[0] === POINT) pins.push({ i, x: grab[2], y: grab[3], z: grab[4], k: 1 })
    if (grab[0] === PROP) {
      const prop = propAt(grab[1], [grab[2], grab[3], grab[4]])
      if (prop && prop.mass > 0.6) pins.push({ i, x: prop.at[0], y: prop.at[1], z: prop.at[2], k: Math.min(0.25, prop.mass / 8) })
    }
    if (grab[0] === SNAKE) {
      const s = list.find((o) => o.id === grab[1]), j = grab[2] * 3
      if (s && j < s.n * 3) pins.push({ i, x: s.p[j]!, y: s.p[j + 1]!, z: s.p[j + 2]!, k: 0.4 })
    }
  }
  for (const s of list) {
    for (const [grab, end] of [[s.mouth, 0], [s.tail, s.n - 1]] as const) {
      if (grab && grab[0] === SNAKE && grab[1] === me && grab[2] < n) pins.push({ i: grab[2], x: s.p[end * 3]!, y: s.p[end * 3 + 1]!, z: s.p[end * 3 + 2]!, k: 0.4 })
    }
  }
  return pins
}
