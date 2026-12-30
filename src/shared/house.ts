import {
  TANK, Fitter, armchair, basin, bath, beanbag, bed, bedside, bin, bookshelf, chair, coatStand, cupboard, curtains, desk, filing, floorLamp, freezer,
  fridge, hallTable, ironing, loo, plant, rug, sofa, table, tanks, telly, towelRail, wallShelf, wardrobe, washer, worktop, type Lamp, type Part, type Spot,
} from './furniture.ts'
import { makeRng, pick, range, shuffle } from './rng.ts'
import { crosses } from './snake.ts'
import { Solids, type Box } from './solids.ts'

export type Vec = [number, number, number]
export interface Rect { x0: number; z0: number; x1: number; z1: number }
export type RoomKind = 'reptile' | 'hall' | 'living' | 'kitchen' | 'bedroom' | 'bathroom' | 'study' | 'utility'
export interface Room extends Rect { kind: RoomKind; spots: Spot[]; lamps: Lamp[] }
export interface Door { gate: number; x: number; z: number; /** Along x or z */ along: 'x' | 'z'; room: Room; ajar: boolean; handles: Vec[] }
/** Something solid only some of the time. Open is where a door's leaf goes. */
export interface Gate { shut: Box; open: Box | null }
export interface Tank extends Rect { y: number; glass: Vec }

export const WALL_HEIGHT = 2.6
export const HALL = 2.2
export const DEPTH = 4.4
export const WIDTH = 4.6
export const THICK = 0.12
/** Room under a door for a snake with nothing in it */
export const DOOR_GAP = 0.14
export const DOOR_HEIGHT = 2.05
export const HANDLE = 1.0

export interface House {
  seed: number
  rooms: Room[]
  parts: Part[]
  walls: Box[]
  solids: Solids
  /** Tanks 0 to 5, then the excluder under the first door, the front door, then the rest */
  gates: Gate[]
  tanks: Tank[]
  doors: Door[]
  /** The x of the front wall */
  length: number
  exit: Rect
  bolt: Vec
  lock: Vec
  chair: { x: number; z: number; yaw: number }
  windows: { x: number; z: number; w: number; north: boolean }[]
}

export const EXCLUDER = 6
export const FRONT = 7

const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number): Box => ({ x, y, z, hx, hy, hz })

/** A straight wall with openings in it: [middle, width, height] */
function wall(out: Box[], along: 'x' | 'z', at: number, from: number, to: number, openings: [number, number, number][]) {
  const add = (a: number, b: number, y0: number, y1: number) => {
    if (b - a < 0.001) return
    const mid = (a + b) / 2, half = (b - a) / 2, y = (y0 + y1) / 2, hy = (y1 - y0) / 2
    out.push(along === 'x' ? box(mid, y, at, half, hy, THICK / 2) : box(at, y, mid, THICK / 2, hy, half))
  }
  let from_ = from
  for (const [mid, width, height] of [...openings].sort((a, b) => a[0] - b[0])) {
    add(from_, mid - width / 2, 0, WALL_HEIGHT)
    add(mid - width / 2, mid + width / 2, height, WALL_HEIGHT)
    from_ = mid + width / 2
  }
  add(from_, to, 0, WALL_HEIGHT)
}

/** Rooms are drawn as if the door were in the wall at z = DEPTH, about x = 2.3, and are flipped to fit */
const ROOMS: Record<Exclude<RoomKind, 'reptile' | 'hall'>, (f: Fitter) => void> = {
  living: (f) => {
    f.at(2.3, 0.14, 0, curtains('#c4472f'))
    f.at(0.32, 2.2, 1, telly)
    f.at(3.9, 1.7, 3, sofa('#d99a2b', '#b87a1e'))
    f.at(2.0, 1.9, 0, table(1.1, 0.6, 0.42, '#7a4a2c', '#4a2f22'))
    f.at(2.2, 1.9, 0, rug(2.8, 2.2, '#7a2f4a', '#e0833a'))
    f.at(0.85, 0.36, 0, bookshelf(1.74, '#6b452c'))
    f.at(4.15, 0.45, 0, floorLamp('#ffc873'))
    f.at(4.2, 3.6, 0, plant)
  },
  kitchen: (f) => {
    f.at(0.45, 0.42, 0, fridge)
    f.at(1.45, 0.38, 0, worktop(1.2, '#7fb7a4', '#f0e6cf', 'hob')).at(2.75, 0.38, 0, worktop(1.4, '#7fb7a4', '#f0e6cf', 'sink')).at(3.95, 0.38, 0, worktop(1, '#7fb7a4', '#f0e6cf', 'plain'))
    f.at(1.45, 0.24, 0, cupboard(1.1, '#6aa28f')).at(3.95, 0.24, 0, cupboard(1, '#6aa28f'))
    f.at(2.3, 2.3, 0, table(1.2, 0.8, 0.74, '#efd9a8', '#c97b5a')).at(1.4, 2.3, 1, chair('#e07a5f')).at(3.2, 2.3, 3, chair('#e07a5f'))
    f.at(4.3, 3.9, 0, bin)
    f.lamp(2.3, 2.1, 2.3, '#ffe0a8', 4.5)
  },
  bedroom: (f) => {
    f.at(2.3, 0.14, 0, curtains('#6b5ab0'))
    f.at(1.1, 1.8, 1, bed('#e57f8c', '#f5d06a'))
    f.at(0.3, 0.6, 0, bedside)
    f.at(4.25, 1.9, 3, wardrobe('#c9a06a'))
    f.at(3.0, 2.0, 0, rug(1.5, 1.9, '#f0d9c8', '#b46a8f'))
    f.at(0.4, 3.7, 1, table(0.8, 0.42, 0.66, '#c9a06a', '#8a5a34'))
  },
  bathroom: (f) => {
    f.at(0.6, 1.6, 1, bath)
    f.at(2.9, 0.42, 0, loo)
    f.at(4.3, 1.9, 3, basin)
    f.at(1.9, 0.06, 0, towelRail('#ef8354'))
    f.at(2.1, 1.9, 0, rug(1, 0.7, '#ef8354', '#f7d9b0'))
    f.at(4.36, 3.4, 3, wallShelf(0.8, 0.9, '#d9b98a'))
    f.lamp(2.6, 2.2, 1.8, '#d8ffe6', 4)
  },
  study: (f) => {
    f.at(2.3, 0.14, 0, curtains('#3f6b52'))
    f.at(4.2, 1.8, 3, desk).at(3.45, 1.9, 1, chair('#44372f'))
    f.at(0.26, 1.5, 1, bookshelf(1.74, '#4f3423')).at(0.26, 2.75, 1, bookshelf(1.32, '#4f3423'))
    f.at(2.1, 2, 0, rug(1.8, 1.3, '#27493c', '#caa24a'))
    f.at(4.3, 0.4, 0, filing)
    f.at(0.45, 3.9, 0, floorLamp('#9fe0a8'))
  },
  utility: (f) => {
    f.at(0.45, 0.42, 0, washer('#6aa7c9')).at(1.12, 0.42, 0, washer('#d9825f'))
    f.at(0.78, 0.25, 0, wallShelf(1.3, 1.5, '#d9b98a'))
    f.at(2.6, 1.9, 0, ironing('#f2b84a'))
    f.at(4.25, 0.9, 3, bookshelf(1.32, '#d3cbb5'))
    f.at(3.3, 0.36, 0, freezer)
    f.at(0.35, 3.0, 1, table(1.0, 0.5, 0.74, '#d9b98a', '#8a5a34'))
    f.lamp(2.4, 2.2, 1.6, '#cfe4ff', 4)
  },
}

/** The same seed and night give the same house on both sides */
export function makeHouse(seed: number, night: number): House {
  const rng = makeRng(seed)
  const columns = night >= 3 ? 3 : 2
  const length = columns * WIDTH
  const walls: Box[] = [], parts: Part[] = [], rooms: Room[] = [], doors: Door[] = [], gates: Gate[] = [], windows: House['windows'] = []
  let chairAt = { x: 0, z: 0, yaw: 0 }

  // Where the snakes live
  const reptile: Room = { kind: 'reptile', x0: -5, z0: HALL / 2 - 2.6, x1: 0, z1: HALL / 2 + 2.6, spots: [], lamps: [] }
  {
    const f = new Fitter((x, z) => [reptile.x0 + x, reptile.z0 + z])
    f.at(0.4, 2.6, 1, tanks)
    f.at(2.5, 0.4, 0, freezer).at(3.8, 0.4, 0, table(1.1, 0.5, 0.74, '#d9b98a', '#5b4636'))
    f.at(2.4, 4.55, 0, beanbag('#8a5cff')).at(4.4, 4.7, 0, plant)
    f.at(2.6, 2.6, 0, rug(2, 1.6, '#2f6b4a', '#c8f04a'))
    f.at(3.5, 5.0, 2, wallShelf(1.1, 1.1, '#5b4636'))
    f.lamp(2.9, 2.3, 2.6, '#ffa070', 4.5)
    reptile.spots = f.spots; reptile.lamps = f.lamps
    parts.push(...f.parts)
  }
  rooms.push(reptile)
  const tankList: Tank[] = []
  for (let i = 0; i < 6; i++) {
    const y = TANK.floors[i < 3 ? 0 : 1]!, z = HALL / 2 + (1 - (i % 3)) * TANK.w, front = reptile.x0 + 0.4 + TANK.d / 2
    tankList.push({ x0: front - TANK.d + 0.1, x1: front - 0.09, z0: z - TANK.w / 2 + 0.12, z1: z + TANK.w / 2 - 0.12, y, glass: [front + 0.03, y + 0.2, z] })
    gates.push({ shut: box(front + 0.02, y + TANK.h / 2, z, 0.03, TANK.h / 2, TANK.w / 2 - TANK.wall / 2), open: null })
  }
  gates.push({ shut: box(-0.1, 0.07, HALL / 2, 0.06, 0.07, 0.5), open: null })
  gates.push({
    shut: box(length, DOOR_HEIGHT / 2, HALL / 2, 0.035, DOOR_HEIGHT / 2, 0.5),
    open: box(length + 0.5, DOOR_HEIGHT / 2, HALL / 2 + 0.53, 0.5, DOOR_HEIGHT / 2, 0.035),
  })

  const leaf = (DOOR_HEIGHT - DOOR_GAP) / 2, middle = DOOR_GAP + leaf
  const addDoor = (room: Room, x: number, z: number, along: 'x' | 'z', into: number, ajar: boolean) => {
    const shut = along === 'x' ? box(x, middle, z, 0.45, leaf, 0.03) : box(x, middle, z, 0.03, leaf, 0.45)
    const open = along === 'x' ? box(x - 0.47, middle, z + into * 0.47, 0.03, leaf, 0.45) : box(x + into * 0.47, middle, z + 0.47, 0.45, leaf, 0.03)
    const handles: Vec[] = [-1, 1].map((s) => (along === 'x' ? [x + 0.34, HANDLE, z + s * 0.1] : [x + s * 0.1, HANDLE, z - 0.34]))
    doors.push({ gate: gates.length, x, z, along, room, ajar, handles })
    gates.push({ shut, open })
  }
  addDoor(reptile, 0, HALL / 2, 'z', -1, false)

  // Rooms either side of a hall
  const extra = shuffle(rng, ['bedroom', 'bathroom', 'study', 'utility'] as const)
  const kinds = shuffle(rng, ['living', 'kitchen', ...extra.slice(0, columns * 2 - 2)] as (keyof typeof ROOMS)[])
  const northDoors: [number, number, number][] = [], southDoors: [number, number, number][] = []
  const partitions: { x: number; north: boolean }[] = []
  kinds.forEach((kind, i) => {
    const north = i % 2 === 0, column = i >> 1
    const x0 = column * WIDTH, z0 = north ? -DEPTH : HALL
    const flip = rng() < 0.5
    const f = new Fitter((x, z) => [x0 + (flip ? WIDTH - x : x), north ? z0 + z : z0 + DEPTH - z])
    ROOMS[kind](f)
    if (kind === 'living') {
      f.at(3.2, 3.05, 3, armchair('#5e8a7a', '#4a7265'))
      // Turned towards the telly on the other side of the room
      const [x, z] = f.point(3.2, 3.05), [tx, tz] = f.point(0.3, 2.2)
      chairAt = { x, z, yaw: Math.atan2(-(tx - x), -(tz - z)) }
    }
    const room: Room = { kind, x0, z0, x1: x0 + WIDTH, z1: z0 + DEPTH, spots: f.spots, lamps: f.lamps }
    rooms.push(room)
    parts.push(...f.parts)
    const doorX = x0 + WIDTH / 2
    ;(north ? northDoors : southDoors).push([doorX, 0.92, DOOR_HEIGHT])
    // The first door on the way is always one to get under or get open
    addDoor(room, doorX, north ? 0 : HALL, 'x', north ? -1 : 1, i > 0 && rng() < 0.45)
    windows.push({ x: doorX, z: north ? -DEPTH : HALL + DEPTH, w: 1.5, north })
    if (column > 0) partitions.push({ x: x0, north })
  })

  // A hall with not much in it
  {
    const f = new Fitter((x, z) => [x, z])
    f.at(WIDTH, 0.24, 0, hallTable)
    if (columns > 2) f.at(WIDTH * 2, 0.3, 0, coatStand)
    else f.at(0.55, 0.32, 0, coatStand)
    f.at(length / 2, HALL / 2, 0, rug(length - 2.4, 1, '#8c3b32', '#d9a441'))
    f.lamp(1.4, 2.2, HALL / 2, '#ffc58a', 3.4).lamp(length - 1.6, 2.2, HALL / 2, '#ffc58a', 3.4)
    rooms.push({ kind: 'hall', x0: 0, z0: 0, x1: length, z1: HALL, spots: f.spots, lamps: f.lamps })
    parts.push(...f.parts)
  }

  wall(walls, 'x', 0, 0, length, northDoors)
  wall(walls, 'x', HALL, 0, length, southDoors)
  wall(walls, 'x', -DEPTH, 0, length, [])
  wall(walls, 'x', HALL + DEPTH, 0, length, [])
  wall(walls, 'z', 0, -DEPTH, HALL + DEPTH, [[HALL / 2, 0.92, DOOR_HEIGHT]])
  wall(walls, 'z', length, -DEPTH, HALL + DEPTH, [[HALL / 2, 1.0, DOOR_HEIGHT]])
  // Holes behind the skirting, for anyone who can fit
  for (const { x, north } of partitions) {
    const z0 = north ? -DEPTH : HALL
    const holes: [number, number, number][] = rng() < 0.75 ? [[z0 + (north ? 3.7 : 0.7) + range(rng, -0.1, 0.1), 0.34, 0.3]] : []
    wall(walls, 'z', x, z0, z0 + DEPTH, holes)
  }
  wall(walls, 'x', reptile.z0, reptile.x0, 0, [])
  wall(walls, 'x', reptile.z1, reptile.x0, 0, [])
  wall(walls, 'z', reptile.x0, reptile.z0, reptile.z1, [])
  // Ceilings, and hedges round the front garden
  walls.push(box(length / 2, WALL_HEIGHT + 0.1, HALL / 2, length / 2, 0.1, DEPTH + HALL / 2), box(-2.5, WALL_HEIGHT + 0.1, HALL / 2, 2.5, 0.1, 2.6))
  const hedge = 0.35
  walls.push(box(length + 4.2, 0.7, HALL / 2 - 4, 4.2, 0.7, hedge), box(length + 4.2, 0.7, HALL / 2 + 4, 4.2, 0.7, hedge), box(length + 8.4, 0.7, HALL / 2, hedge, 0.7, 4))

  const solid = parts.filter((p) => p.solid).map((p): Box => ({ ...box(p.x, p.y, p.z, p.w / 2, p.h / 2, p.d / 2), ...(p.climb ? { climb: true } : {}) }))
  return {
    seed, rooms, parts, walls, solids: new Solids([...walls, ...solid]), gates, tanks: tankList, doors, length,
    exit: { x0: length + 2.6, x1: length + 8, z0: HALL / 2 - 3.6, z1: HALL / 2 + 3.6 },
    bolt: [length - 0.11, 0.2, HALL / 2 - 0.32], lock: [length - 0.1, 0.95, HALL / 2 + 0.38],
    chair: chairAt, windows,
  }
}

/** The gates that are solid now. A bit set in `open` means that gate is open. */
export function solidGates(house: House, open: number): Box[] {
  const list: Box[] = []
  house.gates.forEach((g, i) => { if (!(open >> i & 1)) list.push(g.shut); else if (g.open) list.push(g.open) })
  return list
}

export const inRect = (r: Rect, x: number, z: number, margin = 0) => x > r.x0 - margin && x < r.x1 + margin && z > r.z0 - margin && z < r.z1 + margin
export const roomAt = (house: House, x: number, z: number) => house.rooms.find((r) => inRect(r, x, z))

export function lineOfSight(boxes: readonly Box[], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  for (const b of boxes) if (crosses(b, x0, y0, z0, x1, y1, z1)) return false
  return true
}

/** How far a line gets before it hits something, 0 to 1 */
export function reachAlong(boxes: readonly Box[], from: Vec, to: Vec, r: number): number {
  let best = 1
  for (const b of boxes) {
    let t0 = 0, t1 = best
    for (let k = 0; k < 3 && t0 < t1; k++) {
      const c = [b.x, b.y, b.z][k]!, h = [b.hx, b.hy, b.hz][k]! + r, a = from[k]!, d = to[k]! - a
      if (Math.abs(d) < 1e-9) { if (Math.abs(a - c) >= h) t1 = -1; continue }
      let u = (c - h - a) / d, w = (c + h - a) / d
      if (u > w) [u, w] = [w, u]
      t0 = Math.max(t0, u)
      t1 = Math.min(t1, w)
    }
    if (t0 < t1) best = Math.min(best, t0)
  }
  return best
}

export { pick }
