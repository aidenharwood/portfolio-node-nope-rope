import { inRect, roomAt, type House, type Room, type Vec } from '../shared/house.ts'
import { FREE, HELD, type KeithState } from '../shared/protocol.ts'
import { has } from '../shared/rules.ts'
import { TICK } from '../shared/snake.ts'
import type { Navigation } from './navigation.ts'
import type { Player, Sim } from './sim.ts'

const EYE = 1.62
const CONE = Math.cos(0.95)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const say = (list: readonly string[]) => list[Math.floor(Math.random() * list.length)]!

const LINES = {
  rope: ['Is that… a belt?', 'Did I always have that draught excluder?', 'Must be the hoover hose.', 'That’s my dressing gown cord, that is.', 'Is that a scarf?', 'One very long sock.', 'Do I own a rope?', 'Phone charger. Has to be.'],
  lamp: ['Was that lamp always there?', 'Modern art, is it?', 'Funny-looking coat hook.', 'Did I buy a flamingo?'],
  sure: ['Yeah. Belt.', 'I need to tidy up.', 'I need more sleep.', 'Never mind.', 'I’ll deal with it tomorrow.'],
  snake: ['SNAKE!', 'That’s not a rope!', 'Oi! Back in your tank!', 'Not again!', 'I KNEW it!'],
  heard: ['Hello?', 'What was that?', 'Who’s there?', 'Better not be the vase.'],
  lost: ['Where’d you go?', 'Come out, noodle.', 'It was right here…', 'I’ll find you.'],
  boxed: ['And stay in.', 'Lid’s clipped this time.', 'Night night, noodle.'],
  empty: ['Why is that tank empty?!', 'One, two… wait.', 'Oh no. Oh no no no.'],
  trip: ['WAAAGH!', 'WHO LEFT THAT TH—', 'My BACK!'],
  bitten: ['YEOWCH!', 'My ANKLE!', 'It BIT me!'],
  up: ['Ow. Ow. Ow.', 'I’m fine. I’m fine.', 'I should’ve got a hamster.'],
  trod: ['What am I standing on?', 'Squishy…'],
  telly: ['Ooh, it’s starting.', 'Five more minutes.', 'Cup of tea, then.'],
}

/** Keith. He sees rather than listens, and he badly wants it to have been a draught excluder. */
export class Keeper {
  x: number
  z: number
  yaw: number
  state: KeithState = 'telly'
  /** Seconds left of whatever he's doing */
  timer: number
  /** Knows there are snakes about */
  alert = false
  target = -1
  /** Which joint of the target he has hold of */
  grip = 0
  private readonly house: House
  private readonly nav: Navigation
  private readonly sim: Sim
  private way: [number, number][] = []
  private lookYaw = 0
  private lost = 0
  private reaching = 0
  private repath = 0
  private last: Vec = [0, 0, 0]
  private rounds = 0
  private speechWait = 0
  private trodWait = 0
  private doorWait = 0
  private readonly pace: number

  constructor(sim: Sim, nav: Navigation, night: number) {
    this.sim = sim
    this.house = sim.house
    this.nav = nav
    this.x = this.house.chair.x
    this.z = this.house.chair.z
    this.yaw = this.house.chair.yaw
    this.timer = Math.max(10, 32 - night * 5)
    this.pace = 1 + Math.min(0.3, night * 0.04)
  }

  get stateRow() { return [this.x, this.z, this.yaw] }
  get hand(): Vec { return [this.x - Math.sin(this.yaw) * 0.42, 1.3, this.z - Math.cos(this.yaw) * 0.42] }

  speak(text: string, loud = false) {
    if (this.speechWait > 0 && !loud) return
    this.speechWait = 1.6
    this.sim.events.push({ e: 'say', text, at: [this.x, 1.9, this.z], loud })
  }

  private go(x: number, z: number) { this.way = this.nav.path(this.x, this.z, x, z) }

  private set(state: KeithState, timer = 0) {
    this.state = state
    this.timer = timer
    this.reaching = 0
  }

  /** Something made a noise */
  hear(x: number, z: number, radius: number) {
    if (this.state !== 'telly' && this.state !== 'walk' && this.state !== 'look') return
    // The telly is on quite loud
    const reach = this.state === 'telly' ? radius * 0.6 : radius
    if (Math.hypot(x - this.x, z - this.z) > reach || !inRect({ x0: -5, x1: this.house.length, z0: -4.4, z1: 6.6 }, x, z)) return
    this.speak(say(LINES.heard))
    this.set('walk')
    this.go(x, z)
  }

  /** How much of a snake he can see, 0 to 1, and the nearest bit */
  private sees(p: Player): { share: number; near: number; at: Vec } {
    const s = p.snake
    let seen = 0, near = Infinity
    const at: Vec = [0, 0, 0]
    const range = this.sim.dark ? 4.6 : 7
    for (let k = 0; k < 5; k++) {
      const i = Math.round(k * (s.n - 1) / 4) * 3
      const x = s.p[i]!, y = s.p[i + 1]!, z = s.p[i + 2]!
      const dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz)
      if (d > range) continue
      const facing = (-Math.sin(this.yaw) * dx - Math.cos(this.yaw) * dz) / (d || 1)
      if (facing < (this.state === 'telly' ? 0.85 : d < 1.1 ? -0.2 : CONE)) continue
      if (!this.sim.clear(this.x, EYE, this.z, x, y + 0.04, z)) continue
      seen++
      if (d < near) { near = d; at[0] = x; at[1] = y; at[2] = z }
    }
    return { share: seen / 5, near, at }
  }

  private inTank(p: Player) {
    const t = this.house.tanks[p.id]!
    return p.snake.p[0]! < t.x1 + 0.1 && p.snake.p[1]! > t.y - 0.05 && inRect(t, p.snake.p[0]!, p.snake.p[2]!, 0.12)
  }

  private watch() {
    for (const p of this.sim.players.values()) {
      if (p.mode === HELD || this.inTank(p) || p.snake.p[0]! > this.house.length + 1) { p.sus = 0; continue }
      const { share, near, at } = this.sees(p)
      const dt = TICK * 6
      const still = p.still > 0.35
      if (!share || (p.fooled > 0 && still)) { p.sus = Math.max(0, p.sus - 0.13 * dt); continue }
      const closeness = Math.max(0.3, Math.min(1.5, 1.7 - near / 5))
      const acting = 1 + 0.5 * has(p.perks, 'actor')
      const how = still ? 0.5 / acting : this.state === 'squint' && this.target === p.id ? 2.6 : p.snake.lunge > 0 || p.speed > 2 ? 1.3 : 0.85
      p.sus = Math.min(1, p.sus + (0.35 + 0.65 * share) * closeness * how * dt * (this.alert ? 1.25 : 1))
      if (still) p.stats.posed += dt
      if (p.sus >= 1 && !still) { this.spot(p, at); return }
      if (p.sus >= 0.5 && still && (this.state === 'walk' || this.state === 'look' || this.state === 'telly')) {
        this.target = p.id
        this.set('squint', 3.6 / acting)
        this.way = []
        this.speak(say(p.snake.p[1]! > 0.5 && p.snake.p[p.snake.n * 3 - 2]! < 0.2 ? LINES.lamp : LINES.rope), true)
      }
    }
  }

  private spot(p: Player, at: Vec) {
    if (this.state === 'carry' || this.state === 'down' || this.state === 'hop') return
    if (this.state === 'chase' && this.target === p.id) return
    // One snake at a time
    if (this.state === 'chase' && this.lost < 1) return
    this.target = p.id
    this.set('chase')
    this.last = at
    this.lost = 0
    this.repath = 0
    this.alert = true
    this.speak(say(LINES.snake), true)
    this.sim.events.push({ e: 'spotted', who: p.id })
  }

  bitten(by: Player) {
    if (this.state === 'down' || this.state === 'hop') return false
    this.drop()
    this.speak(say(LINES.bitten), true)
    this.sim.events.push({ e: 'bitten', who: by.id, at: [this.x, 0.3, this.z] })
    this.target = by.id
    this.alert = true
    this.set('hop', 1.7)
    return true
  }

  private trip(over: Player) {
    this.drop()
    this.set('down', 5.5)
    this.way = []
    over.stats.trips++
    this.speak(say(LINES.trip), true)
    this.sim.events.push({ e: 'trip', who: over.id, at: [this.x, 0.2, this.z] })
  }

  /** Lets go of whoever he's carrying */
  drop() {
    const p = this.sim.players.get(this.target)
    if (this.state === 'carry' && p?.mode === HELD) p.mode = FREE
  }

  private walk(speed: number): boolean {
    const next = this.way[0]
    if (!next) return true
    if (this.doorWait > 0) { this.doorWait -= TICK; return false }
    const dx = next[0] - this.x, dz = next[1] - this.z, d = Math.hypot(dx, dz)
    const turn = wrap(Math.atan2(-dx, -dz) - this.yaw)
    this.yaw = wrap(this.yaw + Math.max(-7 * TICK, Math.min(7 * TICK, turn)))
    if (d < 0.08) { this.way.shift(); return !this.way.length }
    // Turns on the spot before setting off the other way
    const pace = Math.min(speed * (Math.abs(turn) > 1.2 ? 0.25 : 1), d / TICK)
    for (const door of this.house.doors) {
      if (this.sim.open >> door.gate & 1 || Math.hypot(door.x - this.x, door.z - this.z) > 0.75) continue
      if ((door.x - this.x) * dx + (door.z - this.z) * dz < 0) continue
      this.sim.openDoor(door, -1)
      this.doorWait = 0.45
      return false
    }
    this.x += dx / d * pace * TICK
    this.z += dz / d * pace * TICK
    this.underfoot(speed)
    return false
  }

  private underfoot(speed: number) {
    this.trodWait -= TICK
    for (const p of this.sim.players.values()) {
      if (p.mode === HELD || (this.state === 'carry' && p.id === this.target)) continue
      const s = p.snake
      const tight = p.input.keys & 32 || p.mouth || p.tail
      for (let i = 0; i < s.n; i++) {
        if (s.p[i * 3 + 1]! > 0.55 || Math.hypot(s.p[i * 3]! - this.x, s.p[i * 3 + 2]! - this.z) > 0.2) continue
        if (tight && (speed > 1.6 || this.state === 'carry' || this.alert)) { this.trip(p); return }
        if (this.trodWait <= 0 && (this.state === 'walk' || this.state === 'look')) {
          this.trodWait = 3
          this.speak(say(LINES.trod), true)
          p.sus = Math.max(p.sus, 0.75)
        }
        break
      }
    }
  }

  private wander() {
    if (!this.alert && this.rounds >= 3) {
      this.rounds = 0
      this.set('walk')
      this.go(this.house.chair.x, this.house.chair.z)
      this.goingHome = true
      return
    }
    this.rounds++
    this.goingHome = false
    // Knowing they're out, he heads for wherever somebody is about half the time
    const about = [...this.sim.players.values()].filter((p) => p.mode === FREE && !this.inTank(p))
    let room: Room | undefined
    if (this.alert && about.length && Math.random() < 0.5) { const s = about[Math.floor(Math.random() * about.length)]!.snake; room = roomAt(this.house, s.p[0]!, s.p[2]!) }
    room ??= this.rounds === 2 ? this.house.rooms[0]! : this.house.rooms[Math.floor(Math.random() * this.house.rooms.length)]!
    this.set('walk')
    this.go(room.x0 + (room.x1 - room.x0) * (0.3 + Math.random() * 0.4), room.z0 + (room.z1 - room.z0) * (0.35 + Math.random() * 0.3))
  }
  private goingHome = false

  step(tick: number) {
    this.speechWait -= TICK
    if (this.state !== 'down' && this.state !== 'hop' && this.state !== 'carry' && tick % 6 === 0) this.watch()
    this.timer -= TICK
    const target = this.sim.players.get(this.target)
    const pace = this.pace

    switch (this.state) {
      case 'telly':
        if (this.timer <= 0) this.wander()
        break
      case 'walk':
        if (!this.walk((this.alert ? 1.5 : 1.15) * pace)) break
        if (this.goingHome) {
          this.goingHome = false
          this.yaw = this.house.chair.yaw
          this.set('telly', 14 + Math.random() * 10)
          this.speak(say(LINES.telly))
          break
        }
        this.set('look', 2.6)
        this.lookYaw = this.yaw
        if (!this.alert && inRect(this.house.rooms[0]!, this.x, this.z) && [...this.sim.players.values()].some((p) => !this.inTank(p))) {
          this.alert = true
          this.speak(say(LINES.empty), true)
        }
        break
      case 'look':
        this.yaw = this.lookYaw + Math.sin((2.6 - this.timer) * 2.4) * 1.5
        if (this.timer <= 0) this.wander()
        break
      case 'squint': {
        if (!target || target.mode !== FREE) { this.wander(); break }
        const s = target.snake, mid = (s.n >> 1) * 3
        const dx = s.p[mid]! - this.x, dz = s.p[mid + 2]! - this.z
        this.yaw = wrap(this.yaw + Math.max(-4 * TICK, Math.min(4 * TICK, wrap(Math.atan2(-dx, -dz) - this.yaw))))
        if (this.timer <= 0) {
          this.speak(say(LINES.sure), true)
          target.fooled = 9
          target.sus = 0.1
          target.stats.fooled++
          this.sim.events.push({ e: 'fooled', who: target.id })
          this.wander()
        }
        break
      }
      case 'chase': {
        if (!target || target.mode === HELD || target.snake.p[0]! > this.house.length + 1) { this.set('look', 2.6); this.lookYaw = this.yaw; break }
        const { share, at } = this.sees(target)
        if (share) { this.last = at; this.lost = 0 } else this.lost += TICK
        this.repath -= TICK
        if (this.repath <= 0) { this.repath = 0.35; this.go(this.last[0], this.last[2]) }
        this.walk((2.25 + 0.05 * this.sim.night) * pace)
        if (this.state !== 'chase') break
        const near = this.within(target)
        this.reaching = near >= 0 ? this.reaching + TICK : Math.max(0, this.reaching - TICK * 2)
        if (this.reaching > 0.38) { this.grip = near; this.catch(target); break }
        if (this.lost > 3.5) {
          target.sus = 0.3
          this.speak(say(LINES.lost), true)
          this.set('look', 2.6)
          this.lookYaw = this.yaw
        }
        break
      }
      case 'carry': {
        if (!target || target.mode !== HELD) { this.set('look', 2); this.lookYaw = this.yaw; break }
        if (!this.walk(1.45 * pace)) break
        if ((this.state as KeithState) !== 'carry') break
        this.sim.box(target)
        this.speak(say(LINES.boxed), true)
        this.target = -1
        this.set('look', 2)
        this.lookYaw = this.yaw + Math.PI
        break
      }
      case 'down':
        if (this.timer <= 0) { this.speak(say(LINES.up), true); this.set('look', 2.6); this.lookYaw = this.yaw }
        break
      case 'hop':
        if (this.timer <= 0) {
          if (target && target.mode === FREE) { this.set('chase'); this.lost = 0; this.repath = 0; this.last = [target.snake.p[0]!, 0, target.snake.p[2]!] } else this.wander()
        }
        break
    }
  }

  /** The joint of a snake he could get a hand to, or -1 */
  private within(p: Player): number {
    const s = p.snake
    for (let k = 0; k < s.n; k++) {
      const i = (k + (s.n >> 1)) % s.n
      const x = s.p[i * 3]!, y = s.p[i * 3 + 1]!, z = s.p[i * 3 + 2]!
      if (y > 2.1 || Math.hypot(x - this.x, z - this.z) > 0.62) continue
      if (this.sim.clear(this.x, 1.0, this.z, x, y + 0.05, z)) return i
    }
    return -1
  }

  private catch(p: Player) {
    this.sim.catch(p)
    this.set('carry')
    const t = this.house.tanks[p.id]!
    this.go(t.glass[0] + 0.7, t.glass[2])
  }
}
