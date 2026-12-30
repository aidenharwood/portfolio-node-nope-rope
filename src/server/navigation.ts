import { DEPTH, HALL, type House } from '../shared/house.ts'

const CELL = 0.2
/** How close to furniture somebody's middle can get */
const GIRTH = 0.2

/** Finds ways round the furniture for things that walk. Doors don't count: they can open them. */
export class Navigation {
  private readonly x0: number
  private readonly z0: number
  private readonly w: number
  private readonly d: number
  private readonly free: Uint8Array

  constructor(house: House) {
    this.x0 = -5; this.z0 = -DEPTH
    this.w = Math.ceil((house.length + 5) / CELL)
    this.d = Math.ceil((HALL + DEPTH * 2) / CELL)
    this.free = new Uint8Array(this.w * this.d).fill(1)
    for (const b of house.solids.boxes) {
      if (b.y - b.hy > 1.7 || b.y + b.hy < 0.1) continue
      const cx0 = Math.max(0, Math.ceil((b.x - b.hx - GIRTH - this.x0) / CELL - 0.5)), cx1 = Math.min(this.w - 1, Math.floor((b.x + b.hx + GIRTH - this.x0) / CELL - 0.5))
      const cz0 = Math.max(0, Math.ceil((b.z - b.hz - GIRTH - this.z0) / CELL - 0.5)), cz1 = Math.min(this.d - 1, Math.floor((b.z + b.hz + GIRTH - this.z0) / CELL - 0.5))
      for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) this.free[cz * this.w + cx] = 0
    }
    // Only what can be walked to from the hall
    const start = this.cell(1.5, HALL / 2)
    const seen = new Uint8Array(this.free.length)
    const stack = [start]
    seen[start] = 1
    while (stack.length) {
      const c = stack.pop()!
      for (const step of [1, -1, this.w, -this.w]) {
        const n = c + step
        if (n < 0 || n >= seen.length || seen[n] || !this.free[n] || (Math.abs(step) === 1 && Math.floor(n / this.w) !== Math.floor(c / this.w))) continue
        seen[n] = 1
        stack.push(n)
      }
    }
    this.free = seen
  }

  private cell(x: number, z: number) {
    const cx = Math.max(0, Math.min(this.w - 1, Math.floor((x - this.x0) / CELL))), cz = Math.max(0, Math.min(this.d - 1, Math.floor((z - this.z0) / CELL)))
    return cz * this.w + cx
  }
  private middle(c: number): [number, number] { return [this.x0 + (c % this.w + 0.5) * CELL, this.z0 + (Math.floor(c / this.w) + 0.5) * CELL] }

  /** The nearest place someone could stand */
  nearest(x: number, z: number): [number, number] {
    let best = -1, near = Infinity
    for (let c = 0; c < this.free.length; c++) {
      if (!this.free[c]) continue
      const [cx, cz] = this.middle(c), d = (cx - x) ** 2 + (cz - z) ** 2
      if (d < near) { near = d; best = c }
    }
    return this.middle(best)
  }

  private clear(x0: number, z0: number, x1: number, z1: number) {
    const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (CELL / 2))
    for (let i = 0; i <= steps; i++) if (!this.free[this.cell(x0 + (x1 - x0) * i / steps, z0 + (z1 - z0) * i / steps)]) return false
    return true
  }

  path(x0: number, z0: number, x1: number, z1: number): [number, number][] {
    const start = this.cell(...this.nearest(x0, z0)), goal = this.cell(...this.nearest(x1, z1))
    const [gx, gz] = this.middle(goal)
    const cost = new Float32Array(this.free.length).fill(Infinity), from = new Int32Array(this.free.length).fill(-1)
    const buckets: number[][] = [[start]]
    const guess = (c: number) => { const [x, z] = this.middle(c); return Math.hypot(x - gx, z - gz) / CELL }
    cost[start] = 0
    const base = guess(start)
    for (let b = 0; b < buckets.length; b++) {
      const bucket = buckets[b]
      if (!bucket) continue
      while (bucket.length) {
        const c = bucket.pop()!
        if (c === goal) { b = buckets.length; break }
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue
          const cx = c % this.w + dx, n = c + dx + dz * this.w
          if (cx < 0 || cx >= this.w || n < 0 || n >= this.free.length || !this.free[n]) continue
          if (dx && dz && (!this.free[c + dx] || !this.free[c + dz * this.w])) continue
          const t = cost[c]! + (dx && dz ? 1.414 : 1)
          if (t >= cost[n]!) continue
          cost[n] = t
          from[n] = c
          const at = Math.max(b, Math.floor(t + guess(n) - base))
          ;(buckets[at] ??= []).push(n)
        }
      }
    }
    if (from[goal] === -1) return [[gx, gz]]
    const way: [number, number][] = []
    for (let c = goal; c !== start && c >= 0; c = from[c]!) way.push(this.middle(c))
    way.reverse()
    // Cut the corners that don't need turning
    const out: [number, number][] = []
    let [px, pz] = [x0, z0]
    for (let i = 0; i < way.length; i++) {
      const next = way[i + 1]
      if (next && this.clear(px, pz, next[0], next[1])) continue
      out.push(way[i]!)
      ;[px, pz] = way[i]!
    }
    return out
  }
}
