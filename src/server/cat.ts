import type { House } from '../shared/house.ts'
import { FREE, type CatState } from '../shared/protocol.ts'
import { TICK } from '../shared/snake.ts'
import type { Navigation } from './navigation.ts'
import type { Player, Sim } from './sim.ts'

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Susan. Anything that wriggles is a toy, and anything that stops wriggling is boring. */
export class Cat {
  x: number
  z: number
  yaw = 0
  state: CatState = 'sleep'
  target = -1
  /** Which joint is under her paw */
  joint = 0
  private timer = 14
  private bored = 0
  private repath = 0
  private meowed = 0
  private way: [number, number][] = []
  private readonly sim: Sim
  private readonly nav: Navigation
  private readonly house: House

  constructor(sim: Sim, nav: Navigation) {
    this.sim = sim
    this.nav = nav
    this.house = sim.house
    const rooms = this.house.rooms.slice(1)
    const room = rooms[Math.floor(Math.random() * rooms.length)]!
    ;[this.x, this.z] = nav.nearest((room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2)
  }

  scare() {
    if (this.state === 'flee') return
    this.state = 'flee'
    this.timer = 4
    this.bored = 14
    this.target = -1
    const room = this.house.rooms[Math.floor(Math.random() * this.house.rooms.length)]!
    this.way = this.nav.path(this.x, this.z, (room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2)
  }

  private walk(speed: number): boolean {
    const next = this.way[0]
    if (!next) return true
    const dx = next[0] - this.x, dz = next[1] - this.z, d = Math.hypot(dx, dz)
    this.yaw = wrap(this.yaw + Math.max(-10 * TICK, Math.min(10 * TICK, wrap(Math.atan2(-dx, -dz) - this.yaw))))
    if (d < 0.08) { this.way.shift(); return !this.way.length }
    // Shut doors stop her, whatever she says about it
    for (const door of this.house.doors) {
      if (!(this.sim.open >> door.gate & 1) && Math.hypot(door.x - this.x, door.z - this.z) < 0.45 && (door.x - this.x) * dx + (door.z - this.z) * dz > 0) { this.way = []; return true }
    }
    const step = Math.min(speed * TICK, d)
    this.x += dx / d * step
    this.z += dz / d * step
    return false
  }

  private prey(): Player | null {
    let best: Player | null = null, near = 3.6
    for (const p of this.sim.players.values()) {
      if (p.mode !== FREE || p.speed < 0.5) continue
      const tail = (p.snake.n - 3) * 3
      const d = Math.hypot(p.snake.p[tail]! - this.x, p.snake.p[tail + 2]! - this.z)
      if (d < near && p.snake.p[tail + 1]! < 0.5 && this.sim.clear(this.x, 0.3, this.z, p.snake.p[tail]!, p.snake.p[tail + 1]! + 0.05, p.snake.p[tail + 2]!)) { near = d; best = p }
    }
    return best
  }

  step() {
    this.timer -= TICK
    this.bored -= TICK
    const target = this.sim.players.get(this.target)
    if ((this.state === 'sleep' || this.state === 'stroll') && this.bored <= 0 && this.sim.tick % 12 === 0) {
      const p = this.prey()
      if (p) { this.target = p.id; this.state = 'stalk'; this.timer = 7; this.repath = 0 }
    }
    switch (this.state) {
      case 'sleep':
        if (this.timer > 0) break
        this.state = 'stroll'
        {
          const room = this.house.rooms[Math.floor(Math.random() * this.house.rooms.length)]!
          this.way = this.nav.path(this.x, this.z, room.x0 + (room.x1 - room.x0) * Math.random(), room.z0 + (room.z1 - room.z0) * Math.random())
        }
        break
      case 'stroll':
        if (this.walk(0.9)) { this.state = 'sleep'; this.timer = 5 + Math.random() * 8 }
        break
      case 'stalk': {
        if (!target || target.mode !== FREE || this.timer <= 0) { this.lose(4); break }
        const s = target.snake
        const from = Math.floor(s.n * 0.6)
        for (let i = from; i < s.n; i++) {
          if (Math.hypot(s.p[i * 3]! - this.x, s.p[i * 3 + 2]! - this.z) > 0.38 || s.p[i * 3 + 1]! > 0.5) continue
          this.joint = i
          this.state = 'play'
          this.timer = 6
          this.meowed = 0
          break
        }
        this.repath -= TICK
        if (this.repath <= 0) { this.repath = 0.3; this.way = this.nav.path(this.x, this.z, s.p[s.n * 3 - 9]!, s.p[s.n * 3 - 7]!) }
        this.walk(2.6)
        break
      }
      case 'play': {
        if (!target || target.mode !== FREE || this.timer <= 0) { this.lose(9); break }
        const dx = target.snake.p[this.joint * 3]! - this.x, dz = target.snake.p[this.joint * 3 + 2]! - this.z
        this.yaw = wrap(Math.atan2(-dx, -dz))
        this.meowed -= TICK
        if (this.meowed <= 0) {
          this.meowed = 2.2
          this.sim.events.push({ e: 'meow', at: [this.x, 0.3, this.z], who: target.id })
          this.sim.noise(this.x, this.z, 5)
        }
        // Playing dead is no fun at all
        if (target.still > 1.4) this.lose(12)
        break
      }
      case 'flee':
        if (this.walk(3.4) || this.timer <= 0) { this.state = 'sleep'; this.timer = 6; this.way = [] }
        break
    }
  }

  private lose(bored: number) {
    this.state = 'sleep'
    this.timer = 2
    this.target = -1
    this.bored = bored
    this.way = []
  }
}
