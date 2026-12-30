import RAPIER from '@dimforge/rapier3d-compat'
import { pack } from '../shared/codec.ts'
import {
  BOLT_ID, CAT, GLASS_ID, HANDLE_ID, KEITH, POINT, PROP, SNAKE, findGrab, pinsFor, rotate, unrotate, type Grab,
} from '../shared/grab.ts'
import { EXCLUDER, FRONT, HALL, inRect, lineOfSight, makeHouse, solidGates, type Door, type House, type Vec } from '../shared/house.ts'
import { ORNAMENTS, propDef, type PropDef, type PropKind } from '../shared/props.ts'
import { CAT_STATES, FREE, HELD, KEITH_STATES, LIMP, type Award, type GameEvent, type Mine, type Mode, type PropInfo, type PropRow, type SnakeRow } from '../shared/protocol.ts'
import { makeRng, range, shuffle } from '../shared/rng.ts'
import { bellyOf, boltNeeds, has, jawOf, lengthOf, liftOf, nightSeconds, paceOf, puffOf, snackGoal, tasksFor, wireGap, type Perks, type TaskKind } from '../shared/rules.ts'
import { KEY, LUMP, RADIUS, TICK, coilIn, fatten, lunge, newSnake, stepSnake, type Input, type Snake } from '../shared/snake.ts'
import type { Box } from '../shared/solids.ts'
import { Cat } from './cat.ts'
import { Keeper } from './keeper.ts'
import { Navigation } from './navigation.ts'

await RAPIER.init()

export interface Thing {
  id: number; kind: PropKind; def: PropDef; body: RAPIER.RigidBody
  was: Vec
  /** Speed we may have given it ourselves this step */
  pushed: number
  quiet: number
  sent: string
}
interface Swallowed { kind: PropKind; at: number }
interface Stats { boxed: number; fooled: number; posed: number; trips: number; bites: number; crawled: number; smashed: number; gulped: number }

export interface Player {
  id: number
  snake: Snake
  perks: Perks
  input: Input
  queue: Input[]
  acked: number
  credit: number
  mode: Mode
  limp: number
  mouth: Grab | null
  tail: Grab | null
  belly: Swallowed[]
  load: number
  /** How sure Keith is that it isn't a rope, 0 to 1 */
  sus: number
  /** Seconds he'll go on believing that it is */
  fooled: number
  still: number
  /** Ticks since anything arrived from them */
  dry: number
  speed: number
  falling: number
  out: boolean
  hissWait: number
  shoutWait: number
  stats: Stats
}

const newStats = (): Stats => ({ boxed: 0, fooled: 0, posed: 0, trips: 0, bites: 0, crawled: 0, smashed: 0, gulped: 0 })
const JAW = 34

export class Sim {
  readonly house: House
  readonly night: number
  readonly players = new Map<number, Player>()
  readonly things = new Map<number, Thing>()
  events: GameEvent[] = []
  tick = 0
  running = false
  timeLeft = 0
  open = 0
  dark = false
  tasks: TaskKind[]
  progress: number[]
  plates: Vec[] = []
  goal = 0
  keeper: Keeper | null = null
  cat: Cat | null = null
  ended = false
  propsChanged = true
  private crew = 1
  private allOutFor = 0
  private nextId = 1
  private gates: Box[] = []
  private gateBodies: (RAPIER.RigidBody | null)[] = []
  private readonly glass = new Float64Array(6)
  private readonly clipped: boolean[] = new Array(6).fill(false)
  private readonly handleFor = new Map<number, number>()
  private readonly world: RAPIER.World
  private readonly rng: () => number

  constructor(seed: number, night: number) {
    this.night = night
    this.house = makeHouse(seed, night)
    this.rng = makeRng(seed ^ 0x5bd1e995)
    this.tasks = tasksFor(night)
    this.progress = this.tasks.map(() => 0)
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    this.world.timestep = TICK
    this.solid({ x: 0, y: -0.5, z: 0, hx: 60, hy: 0.5, hz: 60 })
    for (const b of this.house.solids.boxes) this.solid(b)
    // Everyone's glass is open while the crew gets together, and the way out is blocked
    this.open = 0b111111
    this.house.doors.forEach((d) => { if (d.ajar) this.open |= 1 << d.gate })
    this.gateBodies = this.house.gates.map(() => null)
    this.house.gates.forEach((_, i) => this.hang(i))
    this.gates = solidGates(this.house, this.open)
    for (const [kind, x, z] of [['ball', -2, 1.6], ['duck', -2.6, 0.3], ['box', -1.3, -0.4], ['book', -3, 2.8]] as const) this.add(kind, x, 0.2, z)
  }

  private solid(b: Box): RAPIER.RigidBody {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(b.x, b.y, b.z))
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setFriction(0.6), body)
    return body
  }

  private hang(i: number) {
    const old = this.gateBodies[i]
    if (old) this.world.removeRigidBody(old)
    const g = this.house.gates[i]!
    const b = this.open >> i & 1 ? g.open : g.shut
    this.gateBodies[i] = b ? this.solid(b) : null
  }

  private setGate(i: number, open: boolean) {
    if ((this.open >> i & 1) === (open ? 1 : 0)) return
    this.open ^= 1 << i
    this.hang(i)
    this.gates = solidGates(this.house, this.open)
  }

  add(kind: PropKind, x: number, y: number, z: number, yaw = 0): Thing {
    const def = propDef(kind)
    const [w, h, d] = def.size
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .setAngularDamping(def.round ? 1 : 0.5).setLinearDamping(0.1).setCcdEnabled(true))
    const r = Math.min(w, h, d) * 0.12
    const shape = kind === 'ball' ? RAPIER.ColliderDesc.ball(w / 2).setRestitution(0.7) : RAPIER.ColliderDesc.roundCuboid(w / 2 - r, h / 2 - r, d / 2 - r, r).setRestitution(0.1)
    this.world.createCollider(shape.setMass(def.mass).setFriction(0.5), body)
    const thing: Thing = { id: this.nextId++, kind, def, body, was: [0, 0, 0], pushed: 0, quiet: 1.5, sent: '' }
    this.things.set(thing.id, thing)
    this.propsChanged = true
    return thing
  }

  private remove(thing: Thing) {
    this.world.removeRigidBody(thing.body)
    this.things.delete(thing.id)
    for (const p of this.players.values()) {
      if (p.mouth?.[0] === PROP && p.mouth[1] === thing.id) p.mouth = null
      if (p.tail?.[0] === PROP && p.tail[1] === thing.id) p.tail = null
    }
    this.propsChanged = true
  }

  dispose() { this.world.free() }

  // ---- Coming and going ----

  addPlayer(id: number, perks: Perks): Player {
    const player: Player = {
      id, perks, snake: newSnake(lengthOf(perks), puffOf(perks)), input: { keys: 0, yaw: 0, pitch: 0 }, queue: [], acked: 0, credit: 10, mode: FREE, limp: 0,
      mouth: null, tail: null, belly: [], load: 0, sus: 0, fooled: 0, still: 9, dry: 0, speed: 0, falling: 0, out: false, hissWait: 0, shoutWait: 0, stats: newStats(),
    }
    this.players.set(id, player)
    this.intoTank(player)
    if (this.running) { this.glass[id] = 0; this.setGate(id, false) }
    return player
  }

  removePlayer(id: number) {
    const p = this.players.get(id)
    if (!p) return
    if (this.keeper?.target === id) this.keeper.drop()
    this.spit(p)
    this.letGoOf(id)
    this.players.delete(id)
    // Whoever is left has to be able to finish without them
    if (this.running && this.players.size && this.players.size < this.crew) { this.crew = this.players.size; this.wire() }
  }

  /** Grows a snake to match what it has picked */
  regrow(id: number) {
    const p = this.players.get(id)
    if (!p) return
    const old = p.snake, s = newSnake(lengthOf(p.perks), puffOf(p.perks))
    for (let i = 0; i < s.n; i++) for (let k = 0; k < 3; k++) {
      const j = Math.min(i, old.n - 1)
      s.p[i * 3 + k] = old.p[j * 3 + k]! + (k === 1 ? Math.max(0, i - old.n + 1) * 0.02 : 0)
    }
    s.phase = old.phase
    p.snake = s
  }

  private intoTank(p: Player) {
    const t = this.house.tanks[p.id]!
    coilIn(p.snake, t.x0, t.z0, t.x1, t.z1, t.y + 0.002)
    p.snake.r.fill(RADIUS)
    p.mode = FREE
    p.mouth = p.tail = null
    p.sus = p.fooled = p.falling = 0
  }

  private letGoOf(id: number) {
    for (const p of this.players.values()) {
      if (p.mouth?.[0] === SNAKE && p.mouth[1] === id) p.mouth = null
      if (p.tail?.[0] === SNAKE && p.tail[1] === id) p.tail = null
    }
  }

  /** Lights out: everyone back behind glass, and the night begins */
  start() {
    this.running = true
    this.crew = Math.max(1, this.players.size)
    this.timeLeft = nightSeconds(this.night)
    this.goal = snackGoal(this.crew, this.night)
    for (const p of this.players.values()) { this.intoTank(p); p.stats = newStats(); p.snake.puff = puffOf(p.perks) }
    for (let i = 0; i < 6; i++) { this.glass[i] = 0; this.setGate(i, false) }
    this.setGate(EXCLUDER, true)
    this.stock()
    this.wire()
    const nav = new Navigation(this.house)
    this.keeper = new Keeper(this, nav, this.night)
    if (this.night >= 2) this.cat = new Cat(this, nav)
  }

  /** Puts the wires as far apart as this many snakes can manage between them */
  private wire() {
    if (!this.tasks.includes('wires')) return
    const x = this.house.length - 1.5, z = HALL - 0.42
    this.plates = [[x, 0.01, z], [x - wireGap(this.crew), 0.01, z]]
  }

  private stock() {
    const spots = shuffle(this.rng, this.house.rooms.filter((r) => r.kind !== 'reptile').flatMap((r) => r.spots.map((s) => ({ ...s, room: r }))))
    const take = (test: (s: (typeof spots)[number]) => boolean) => {
      const i = spots.findIndex(test)
      return spots.splice(i >= 0 ? i : Math.max(0, spots.findIndex((s) => s.hard < 3)), 1)[0]!
    }
    const place = (kind: PropKind, s: { x: number; y: number; z: number }) => this.add(kind, s.x, s.y + propDef(kind).size[1] / 2 + 0.005, s.z, range(this.rng, -0.6, 0.6))
    if (this.tasks.includes('key')) place('key', take((s) => s.hard > 0 && s.y < (this.night > 3 ? 1.2 : 0.95)))
    let snacks = 0
    // A couple more than anyone needs, and none of the first ones hard to get to
    while (snacks < this.goal + 3) {
      const rat = snacks > 2 && this.rng() < 0.3
      place(rat ? 'rat' : this.rng() < 0.5 ? 'mouse' : 'egg', take((s) => (snacks < this.goal ? s.hard < 2 : s.hard >= 1 && s.hard < 4)))
      snacks += rat ? 2 : 1
    }
    for (const s of spots) if (this.rng() < 0.7) place(ORNAMENTS[Math.floor(this.rng() * ORNAMENTS.length)]!, s)
    for (const r of this.house.rooms) {
      if (r.kind === 'bedroom' || r.kind === 'living') this.add('slipper', r.x0 + 1.9, 0.1, (r.z0 + r.z1) / 2 + 0.7, this.rng() * 3)
      if (r.kind === 'utility' || r.kind === 'study') this.add('box', r.x0 + 1.3, 0.2, (r.z0 + r.z1) / 2 + (r.z0 < 0 ? 1.2 : -1.2), this.rng())
    }
  }

  // ---- What players do ----

  private end(p: Player, tail: boolean): Vec {
    const i = tail ? (p.snake.n - 1) * 3 : 0
    return [p.snake.p[i]!, p.snake.p[i + 1]!, p.snake.p[i + 2]!]
  }

  private *propViews() {
    for (const t of this.things.values()) {
      const at = t.body.translation()
      yield { id: t.id, kind: t.kind, at: [at.x, at.y, at.z] as Vec, turn: t.body.rotation() }
    }
  }

  grab(id: number, tail: boolean) {
    const p = this.players.get(id)
    if (!p || p.mode !== FREE) return
    if (tail ? p.tail : p.mouth) { if (tail) p.tail = null; else p.mouth = null; return }
    const at = this.end(p, tail)
    if (!tail) {
      // A mouth reaches a little ahead of the nose
      const i = p.snake.p
      const d = Math.hypot(i[0]! - i[3]!, i[1]! - i[4]!, i[2]! - i[5]!) || 1
      for (let k = 0; k < 3; k++) at[k] = at[k]! + (i[k]! - i[k + 3]!) / d * 0.07
    }
    const g = findGrab(id, at, {
      house: this.house, open: this.open, props: this.propViews(), snakes: [...this.players.values()].map((o) => ({ id: o.id, n: o.snake.n, p: o.snake.p })),
      keith: this.keeper && { x: this.keeper.x, z: this.keeper.z, down: this.keeper.state === 'down' }, cat: this.cat,
    }, tail)
    if (!g) { this.events.push({ e: 'miss', who: id }); return }
    // Holding one thing at both ends would tie a knot in the sums
    const other = tail ? p.mouth : p.tail
    if (g[0] === PROP && other?.[0] === PROP && other[1] === g[1]) return
    this.events.push({ e: 'grab', who: id, what: g[0], tail })
    if (g[0] === KEITH) { if (this.keeper?.bitten(p)) p.stats.bites++; return }
    if (g[0] === CAT) { this.cat?.scare(); return }
    if (g[0] === POINT && g[1] >= GLASS_ID) { this.openGlass(g[1] - GLASS_ID); return }
    if (tail) p.tail = g
    else p.mouth = g
    if (g[0] === PROP) this.things.get(g[1])!.body.wakeUp()
  }

  gulp(id: number) {
    const p = this.players.get(id)
    if (!p || p.mode !== FREE) return
    if (p.mouth?.[0] === PROP) {
      const thing = this.things.get(p.mouth[1])
      if (!thing?.def.swallow || p.belly.length >= bellyOf(p.perks)) { this.events.push({ e: 'miss', who: id }); return }
      p.belly.push({ kind: thing.kind, at: 1 })
      p.stats.gulped++
      this.events.push({ e: 'gulp', who: id, kind: thing.kind })
      this.remove(thing)
    } else if (!p.mouth && p.belly.length) this.cough(p)
  }

  private cough(p: Player) {
    const last = p.belly.pop()
    if (!last) return
    const [x, y, z] = this.end(p, false), s = p.snake.p
    const dx = x - s[3]!, dz = z - s[5]!, d = Math.hypot(dx, dz) || 1
    const thing = this.add(last.kind, x + dx / d * 0.12, y + 0.08, z + dz / d * 0.12)
    thing.body.setLinvel({ x: dx / d * 1.4, y: 1, z: dz / d * 1.4 }, true)
    this.events.push({ e: 'cough', who: p.id, kind: last.kind })
  }
  private spit(p: Player) { while (p.belly.length) this.cough(p) }

  lunge(id: number) {
    const p = this.players.get(id)
    if (p && p.mode === FREE && lunge(p.snake)) this.events.push({ e: 'lunge', who: id })
  }

  hiss(id: number) {
    const p = this.players.get(id)
    if (!p || p.hissWait > 0) return
    p.hissWait = 1.5
    this.events.push({ e: 'hiss', who: id })
    const [x, , z] = this.end(p, false)
    const reach = 6 + 4 * has(p.perks, 'rattle')
    this.noise(x, z, reach)
    if (this.cat && Math.hypot(this.cat.x - x, this.cat.z - z) < 1.6) this.cat.scare()
  }

  shout(id: number, n: number) {
    const p = this.players.get(id)
    if (!p || p.shoutWait > 0) return
    p.shoutWait = 0.8
    this.events.push({ e: 'shout', who: id, n })
  }

  noise(x: number, z: number, radius: number) { if (this.running) this.keeper?.hear(x, z, radius) }

  /** Nothing solid between two places */
  clear(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    return lineOfSight(this.gates, x0, y0, z0, x1, y1, z1) && lineOfSight(this.house.solids.boxes, x0, y0, z0, x1, y1, z1)
  }

  openDoor(door: Door, by: number) {
    if (this.open >> door.gate & 1) return
    this.setGate(door.gate, true)
    for (const p of this.players.values()) {
      const i = this.house.doors.indexOf(door)
      for (const end of ['mouth', 'tail'] as const) if (p[end]?.[0] === POINT && Math.floor((p[end]![1] - HANDLE_ID) / 2) === i) p[end] = null
    }
    this.events.push({ e: 'door', at: [door.x, 1, door.z], by })
    if (by >= 0) this.noise(door.x, door.z, 3)
  }

  private openGlass(i: number) {
    this.setGate(i, true)
    this.clipped[i] = false
    this.glass[i] = 0
    this.events.push({ e: 'glass', tank: i, open: true })
  }

  // ---- What Keith does ----

  catch(p: Player) {
    this.spit(p)
    p.mode = HELD
    p.mouth = p.tail = null
    p.sus = 0
    this.letGoOf(p.id)
    this.events.push({ e: 'caught', who: p.id, at: this.end(p, false) })
  }

  box(p: Player) {
    this.intoTank(p)
    p.acked += p.queue.length
    p.queue = []
    p.stats.boxed++
    this.glass[p.id] = 0
    this.clipped[p.id] = true
    this.setGate(p.id, false)
    this.events.push({ e: 'boxed', who: p.id }, { e: 'glass', tank: p.id, open: false })
  }

  // ---- The simulation ----

  step() {
    this.tick++
    for (const p of this.players.values()) this.stepPlayer(p)
    this.pushProps()
    this.holdProps()
    this.world.step()
    this.settle()
    if (!this.running || this.ended) return
    this.keeper?.step(this.tick)
    this.cat?.step()
    this.kickProps()
    this.stepTasks()
    this.timeLeft -= TICK
    const all = [...this.players.values()]
    this.allOutFor = all.length && all.every((p) => p.out) ? this.allOutFor + TICK : 0
    if (this.timeLeft <= 0 || this.allOutFor > 1.6) this.ended = true
  }

  private stepPlayer(p: Player) {
    const { snake } = p
    p.hissWait -= TICK
    p.shoutWait -= TICK
    p.fooled -= TICK
    p.credit = Math.min(20, p.credit + 1)
    if (p.queue.length > 40) p.acked += p.queue.splice(0, p.queue.length - 40).length
    const turns = p.queue.length > 5 && p.credit >= 2 ? 2 : p.queue.length ? 1 : 0

    this.digest(p)
    p.load = this.loadOf(p)
    const others: number[] = []
    const holders = []
    for (const o of this.players.values()) {
      if (o === p) continue
      for (let i = 0; i < o.snake.n; i++) others.push(o.snake.p[i * 3]!, o.snake.p[i * 3 + 1]!, o.snake.p[i * 3 + 2]!, o.snake.r[i]!)
      holders.push({ id: o.id, n: o.snake.n, p: o.snake.p, mouth: o.mouth, tail: o.tail })
    }
    const pins = pinsFor(p.id, snake.n, p.mouth, p.tail, holders, (id, local) => {
      const t = this.things.get(id)
      if (!t) return null
      const o = rotate(t.body.rotation(), local), at = t.body.translation()
      return { at: [at.x + o[0], at.y + o[1], at.z + o[2]], mass: t.def.mass }
    })
    if (this.keeper?.state === 'carry' && this.keeper.target === p.id) { const [x, y, z] = this.keeper.hand; pins.push({ i: this.keeper.grip, x, y, z, k: 1 }) }
    if (this.cat?.state === 'play' && this.cat.target === p.id) pins.push({ i: this.cat.joint, x: this.cat.x - Math.sin(this.cat.yaw) * 0.25, y: 0.06, z: this.cat.z - Math.cos(this.cat.yaw) * 0.25, k: 1 })
    const env = { solids: this.house.solids, gates: this.gates, others, pins, load: p.load, lift: liftOf(p.perks), speed: paceOf(p.perks), puff: puffOf(p.perks) }

    const x0 = snake.p[0]!, y0 = snake.p[1]!, z0 = snake.p[2]!
    p.dry = turns ? 0 : p.dry + 1
    // The body carries on even for someone whose browser has stopped
    if (!turns) { if (p.dry > 15) stepSnake(snake, { ...p.input, keys: p.mode === FREE ? p.input.keys & KEY.stiff : 0 }, env) } else for (let i = 0; i < turns; i++) {
      p.input = p.queue.shift()!
      p.acked++
      p.credit--
      stepSnake(snake, p.mode === FREE ? p.input : { ...p.input, keys: 0 }, env)
    }
    if (p.mode === LIMP) { p.limp -= TICK; if (p.limp <= 0) p.mode = FREE }

    const mid = (snake.n >> 1) * 3
    const v = Math.max(Math.hypot(snake.v[0]!, snake.v[1]!, snake.v[2]!), Math.hypot(snake.v[mid]!, snake.v[mid + 1]!, snake.v[mid + 2]!))
    p.speed += (v - p.speed) * 0.15
    const trying = p.input.keys & (KEY.forward | KEY.back | KEY.left | KEY.right) && p.mode === FREE
    p.still = p.speed < 0.22 && !trying ? p.still + TICK : 0
    p.stats.crawled += Math.min(0.2, Math.hypot(snake.p[0]! - x0, snake.p[1]! - y0, snake.p[2]! - z0))
    const drop = snake.v[mid + 1]!
    if (p.falling < -2.6 && drop > p.falling * 0.3) {
      this.events.push({ e: 'thud', at: [snake.p[mid]!, snake.p[mid + 1]!, snake.p[mid + 2]!], hard: -p.falling })
      this.noise(snake.p[mid]!, snake.p[mid + 2]!, 3.5)
    }
    p.falling = drop
    this.letGoIfTorn(p)
    if (!this.running) return
    const { exit } = this.house
    const out = p.mode === FREE && inRect(exit, snake.p[0]!, snake.p[2]!) && inRect(exit, snake.p[mid]!, snake.p[mid + 2]!, 0.6)
    if (out && !p.out) this.events.push({ e: 'out', who: p.id })
    p.out = out
    this.pushGlass(p)
  }

  /** Moves what's been swallowed along, and fattens the joints it's passing */
  private digest(p: Player) {
    const { snake } = p
    p.belly.forEach((b, i) => { b.at = Math.min(Math.floor(snake.n * (0.72 - i * 0.13)), b.at + 7 * TICK) })
    fatten(snake.r, snake.n, p.belly.map((b) => Math.round(b.at)))
  }

  private loadOf(p: Player): number {
    let mass = 0
    for (const g of [p.mouth, p.tail]) {
      if (g?.[0] === PROP) mass += this.things.get(g[1])?.def.mass ?? 0
      if (g?.[0] === SNAKE) mass += 1.6
    }
    return Math.min(1, mass / (4 * jawOf(p.perks)))
  }

  private letGoIfTorn(p: Player) {
    for (const end of ['mouth', 'tail'] as const) {
      const g = p[end]
      if (!g) continue
      const at = this.end(p, end === 'tail')
      if (g[0] === SNAKE) {
        const o = this.players.get(g[1])
        if (!o || g[2] >= o.snake.n || Math.hypot(at[0] - o.snake.p[g[2] * 3]!, at[1] - o.snake.p[g[2] * 3 + 1]!, at[2] - o.snake.p[g[2] * 3 + 2]!) > 0.5) p[end] = null
      } else if (g[0] === PROP) {
        const t = this.things.get(g[1])
        if (!t) { p[end] = null; continue }
        const o = rotate(t.body.rotation(), [g[2], g[3], g[4]]), c = t.body.translation()
        if (Math.hypot(c.x + o[0] - at[0], c.y + o[1] - at[1], c.z + o[2] - at[2]) > 0.45) p[end] = null
      }
    }
  }

  private pushGlass(p: Player) {
    const i = p.id
    if (this.open >> i & 1) return
    const t = this.house.tanks[i]!, x = p.snake.p[0]!
    const pushing = p.input.keys & (KEY.forward | KEY.left | KEY.right) && x > t.glass[0] - 0.19 && x < t.glass[0] + 0.1 && p.snake.p[1]! > t.y && inRect(t, x, p.snake.p[2]!, 0.2)
    const before = this.glass[i]!
    this.glass[i] = pushing ? before + TICK / (this.clipped[i] ? 3.2 : 1.1) * (p.snake.lunge > 0 ? 3 : 1) : Math.max(0, before - TICK * 0.3)
    if (this.glass[i]! >= 1) this.openGlass(i)
  }

  /** Bodies brushing past things push them, but only so hard */
  private pushProps() {
    for (const t of this.things.values()) {
      const at = t.body.translation(), size = t.def.size
      const reach = Math.hypot(size[0], size[1], size[2]) / 2 + LUMP
      let turn: ReturnType<RAPIER.RigidBody['rotation']> | null = null
      for (const p of this.players.values()) {
        const s = p.snake
        const heldAtMouth = p.mouth?.[0] === PROP && p.mouth[1] === t.id, heldAtTail = p.tail?.[0] === PROP && p.tail[1] === t.id
        for (let i = 0; i < s.n; i++) {
          const j = i * 3
          const dx = s.p[j]! - at.x, dy = s.p[j + 1]! - at.y, dz = s.p[j + 2]! - at.z
          if (Math.abs(dx) > reach || Math.abs(dy) > reach || Math.abs(dz) > reach) continue
          if ((heldAtMouth && i < 3) || (heldAtTail && i > s.n - 4)) continue
          turn ??= t.body.rotation()
          const l = unrotate(turn, [dx, dy, dz])
          const on = l.map((v, k) => Math.max(-size[k]! / 2, Math.min(size[k]! / 2, v))) as Vec
          let n: Vec = [l[0] - on[0], l[1] - on[1], l[2] - on[2]]
          let d = Math.hypot(...n)
          let deep: number
          if (d > 1e-5) { deep = s.r[i]! - d; n = [n[0] / d, n[1] / d, n[2] / d] } else {
            const gap = l.map((v, k) => size[k]! / 2 - Math.abs(v))
            const k = gap.indexOf(Math.min(...gap))
            n = [0, 0, 0]
            n[k] = Math.sign(l[k]!) || 1
            deep = s.r[i]! + gap[k]!
            d = 1
          }
          if (deep <= 0) continue
          const w = rotate(turn, n), o = rotate(turn, on)
          const point = { x: at.x + o[0], y: at.y + o[1], z: at.z + o[2] }
          const v = t.body.velocityAtPoint(point)
          const closing = (v.x - s.v[j]!) * w[0] + (v.y - s.v[j + 1]!) * w[1] + (v.z - s.v[j + 2]!) * w[2]
          const want = Math.min(2.5, deep * 14) + Math.max(0, closing)
          const impulse = Math.min(want * t.def.mass * 0.5, 0.35)
          t.body.applyImpulseAtPoint({ x: -w[0] * impulse, y: -w[1] * impulse, z: -w[2] * impulse }, point, true)
          t.pushed += impulse / t.def.mass
          // Something with a bit of weight pushes back
          if (t.def.mass > 0.6) { s.p[j] = s.p[j]! + w[0] * deep * 0.3; s.p[j + 1] = s.p[j + 1]! + w[1] * deep * 0.3; s.p[j + 2] = s.p[j + 2]! + w[2] * deep * 0.3 }
        }
      }
    }
  }

  private holdProps() {
    for (const p of this.players.values()) {
      for (const end of ['mouth', 'tail'] as const) {
        const g = p[end]
        if (g?.[0] !== PROP) continue
        const t = this.things.get(g[1])
        if (!t) continue
        const s = p.snake, i = end === 'mouth' ? 0 : s.n - 1, j = end === 'mouth' ? 1 : s.n - 2
        const dx = s.p[i * 3]! - s.p[j * 3]!, dy = s.p[i * 3 + 1]! - s.p[j * 3 + 1]!, dz = s.p[i * 3 + 2]! - s.p[j * 3 + 2]!, d = Math.hypot(dx, dy, dz) || 1
        const goal: Vec = [s.p[i * 3]! + dx / d * 0.05, s.p[i * 3 + 1]! + dy / d * 0.05, s.p[i * 3 + 2]! + dz / d * 0.05]
        const o = rotate(t.body.rotation(), [g[2], g[3], g[4]]), at = t.body.translation()
        const point = { x: at.x + o[0], y: at.y + o[1], z: at.z + o[2] }
        const v = t.body.velocityAtPoint(point)
        const limit = JAW * jawOf(p.perks) * TICK
        const pull = (to: number, from: number, now: number) => Math.max(-limit, Math.min(limit, (Math.max(-4.5, Math.min(4.5, (to - from) * 22)) - now) * t.def.mass * 0.55))
        t.body.applyImpulseAtPoint({ x: pull(goal[0], point.x, v.x), y: pull(goal[1], point.y, v.y) + 9.81 * t.def.mass * TICK, z: pull(goal[2], point.z, v.z) }, point, true)
        const spin = t.body.angvel()
        t.body.setAngvel({ x: spin.x * 0.86, y: spin.y * 0.86, z: spin.z * 0.86 }, true)
        t.pushed += 3
      }
    }
  }

  /** Listens for things that stopped dead */
  private settle() {
    for (const t of this.things.values()) {
      if (t.body.isSleeping()) { t.pushed = 0; t.was = [0, 0, 0]; continue }
      const v = t.body.linvel()
      const hit = Math.hypot(v.x - t.was[0], v.y - t.was[1], v.z - t.was[2]) - t.pushed
      t.quiet -= TICK
      t.was = [v.x, v.y, v.z]
      t.pushed = 0
      const at = t.body.translation()
      if (at.y < -2) { t.body.setTranslation({ x: 1.5, y: 1, z: HALL / 2 }, true); t.body.setLinvel({ x: 0, y: 0, z: 0 }, true); continue }
      if (hit < 1.3 || t.quiet > 0) continue
      t.quiet = 0.12
      const where: Vec = [at.x, at.y, at.z]
      if (t.def.breaks && hit > t.def.breaks) {
        this.events.push({ e: 'smash', kind: t.kind, at: where })
        this.noise(at.x, at.z, 9)
        this.blame(at.x, at.z)
        this.remove(t)
      } else {
        this.events.push({ e: 'knock', kind: t.kind, at: where, hard: hit })
        this.noise(at.x, at.z, Math.min(7, 1 + hit * (0.7 + t.def.mass)))
      }
    }
  }

  private blame(x: number, z: number) {
    let who: Player | null = null, near = 2.5
    for (const p of this.players.values()) for (let i = 0; i < p.snake.n; i += 3) {
      const d = Math.hypot(p.snake.p[i * 3]! - x, p.snake.p[i * 3 + 2]! - z)
      if (d < near) { near = d; who = p }
    }
    if (who) who.stats.smashed++
  }

  /** Slippered feet and whatever is lying about */
  private kickProps() {
    const k = this.keeper
    if (!k || k.state === 'telly' || this.tick % 4) return
    for (const t of this.things.values()) {
      const at = t.body.translation()
      const dx = at.x - k.x, dz = at.z - k.z, d = Math.hypot(dx, dz)
      if (d > 0.32 || at.y > 0.5) continue
      t.body.applyImpulse({ x: dx / (d || 1) * t.def.mass, y: t.def.mass * 0.4, z: dz / (d || 1) * t.def.mass }, true)
      t.pushed += 2
    }
  }

  // ---- Getting the front door open ----

  private stepTasks() {
    if (this.open >> FRONT & 1) return
    this.handles()
    this.tasks.forEach((task, i) => {
      if (this.progress[i]! >= 1) return
      const now = task === 'bolt' ? this.pullBolt(this.progress[i]!) : task === 'wires' ? this.joinWires(this.progress[i]!) : this.turnKey()
      this.progress[i] = now
      if (now < 1) return
      const at = task === 'bolt' ? this.house.bolt : task === 'key' ? this.house.lock : this.plates[0]!
      this.events.push({ e: 'task', task, at })
      if (task === 'bolt') for (const p of this.players.values()) for (const end of ['mouth', 'tail'] as const) if (p[end]?.[0] === POINT && p[end]![1] === BOLT_ID) p[end] = null
    })
    if (this.progress.every((v) => v >= 1)) {
      this.setGate(FRONT, true)
      const at: Vec = [this.house.length, 1, HALL / 2]
      this.events.push({ e: 'free', at })
      this.noise(at[0] - 1, at[2], 12)
    }
  }

  private handles() {
    this.house.doors.forEach((door, i) => {
      if (this.open >> door.gate & 1) return
      const by = [...this.players.values()].find((p) => [p.mouth, p.tail].some((g) => g?.[0] === POINT && g[1] >= HANDLE_ID && g[1] < BOLT_ID && Math.floor((g[1] - HANDLE_ID) / 2) === i))
      const held = by ? (this.handleFor.get(i) ?? 0) + TICK * jawOf(by.perks) : 0
      this.handleFor.set(i, held)
      if (held > 0.8) this.openDoor(door, by!.id)
    })
  }

  /** Everyone pulling on the bolt, or on someone who is */
  private pullBolt(done: number): number {
    const on = new Set<number>()
    for (let found = true; found;) {
      found = false
      for (const p of this.players.values()) {
        if (on.has(p.id) || ![p.mouth, p.tail].some((g) => (g?.[0] === POINT && g[1] === BOLT_ID) || (g?.[0] === SNAKE && on.has(g[1])))) continue
        on.add(p.id)
        found = true
      }
    }
    let pull = 0
    for (const id of on) { const p = this.players.get(id)!; if (p.input.keys & KEY.back || (p.tail && p.input.keys & KEY.forward)) pull += jawOf(p.perks) }
    const needs = Math.min(boltNeeds(this.crew), boltNeeds(this.players.size))
    if (pull >= needs) return Math.min(1, done + TICK / 2.6)
    // It gives a little however few are pulling, so it's plain what it wants
    return pull > 0 ? Math.min(Math.max(done - TICK * 0.2, 0.3 * pull / needs), done + TICK / 3) : Math.max(0, done - TICK * 0.4)
  }

  /** Whether snakes join one bare wire to the other */
  private joinWires(done: number): number {
    const all = [...this.players.values()].filter((p) => p.mode === FREE)
    const onPlate = (p: Player, plate: Vec) => {
      for (let i = 0; i < p.snake.n; i++) if (p.snake.p[i * 3 + 1]! < 0.16 && Math.hypot(p.snake.p[i * 3]! - plate[0], p.snake.p[i * 3 + 2]! - plate[2]) < 0.19) return true
      return false
    }
    // Bodies push each other a little way apart, and a spark can jump that
    const touching = (a: Player, b: Player) => {
      if ([a.mouth, a.tail].some((g) => g?.[0] === SNAKE && g[1] === b.id) || [b.mouth, b.tail].some((g) => g?.[0] === SNAKE && g[1] === a.id)) return true
      for (let i = 0; i < a.snake.n; i++) for (let j = 0; j < b.snake.n; j++) {
        if (Math.hypot(a.snake.p[i * 3]! - b.snake.p[j * 3]!, a.snake.p[i * 3 + 1]! - b.snake.p[j * 3 + 1]!, a.snake.p[i * 3 + 2]! - b.snake.p[j * 3 + 2]!) < 0.22) return true
      }
      return false
    }
    const live = all.filter((p) => onPlate(p, this.plates[0]!))
    for (let i = 0; i < live.length; i++) for (const p of all) if (!live.includes(p) && touching(live[i]!, p)) live.push(p)
    if (!live.some((p) => onPlate(p, this.plates[1]!))) return Math.max(0, done - TICK)
    if (done + TICK / 0.7 < 1) return done + TICK / 0.7
    for (const p of live) {
      p.mode = LIMP
      p.limp = 1.8
      p.mouth = p.tail = null
      for (let i = 0; i < p.snake.n; i++) { p.snake.v[i * 3] = (Math.random() - 0.5) * 5; p.snake.v[i * 3 + 1] = 2 + Math.random() * 2; p.snake.v[i * 3 + 2] = (Math.random() - 0.5) * 5 }
    }
    this.dark = true
    this.events.push({ e: 'zap', who: live.map((p) => p.id), at: this.plates[0]! })
    this.noise(this.plates[0]![0], this.plates[0]![2], 9)
    return 1
  }

  private turnKey(): number {
    const [x, y, z] = this.house.lock
    for (const t of this.things.values()) {
      if (t.kind !== 'key') continue
      const at = t.body.translation()
      if (Math.hypot(at.x - x, at.y - y, at.z - z) > 0.42) continue
      this.remove(t)
      return 1
    }
    return 0
  }

  // ---- What it all adds up to ----

  snacks(): number {
    let total = 0
    for (const p of this.players.values()) if (p.out || !this.ended) for (const b of p.belly) total += propDef(b.kind).snack ?? 0
    for (const t of this.things.values()) { const at = t.body.translation(); if (t.def.snack && inRect(this.house.exit, at.x, at.z, 0.5)) total += t.def.snack }
    return total
  }

  awards(): Award[] {
    const all = [...this.players.values()], list: Award[] = []
    const best = (title: string, value: (s: Stats) => number, least: number, detail: (v: number) => string) => {
      const top = all.map((p) => ({ who: p.id, v: value(p.stats) })).sort((a, b) => b.v - a.v)[0]
      if (top && top.v >= least) list.push({ title, who: top.who, detail: detail(top.v) })
    }
    const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)
    best('Best rope', (s) => s.fooled, 1, (v) => `fooled Keith ${times(v)}`)
    best('Tripwire', (s) => s.trips, 1, (v) => `put him on the floor ${times(v)}`)
    best('Danger noodle', (s) => s.bites, 1, (v) => `bit his ankles ${times(v)}`)
    best('Back in the box', (s) => s.boxed, 1, (v) => `got put away ${times(v)}`)
    best('Clumsy', (s) => s.smashed, 2, (v) => `${v} ornaments, all gone`)
    best('Eyes bigger than belly', (s) => s.gulped, 2, (v) => `swallowed ${v} things whole`)
    best('Most miles', (s) => s.crawled, 60, (v) => `slithered ${Math.round(v)} metres`)
    return shuffle(Math.random, list).slice(0, 4)
  }

  // ---- What gets sent ----

  propInfo(): PropInfo[] { return [...this.things.values()].map(({ id, kind }) => ({ id, kind })) }
  private row(t: Thing): PropRow {
    const p = t.body.translation(), q = t.body.rotation(), r = (v: number) => Math.round(v * 1000) / 1000
    return [t.id, r(p.x), r(p.y), r(p.z), r(q.x), r(q.y), r(q.z), r(q.w)]
  }
  allRows(): PropRow[] { return [...this.things.values()].map((t) => this.row(t)) }
  movedRows(): PropRow[] {
    const rows: PropRow[] = []
    for (const t of this.things.values()) {
      if (t.body.isSleeping() && t.sent) continue
      const row = this.row(t), text = row.join()
      if (text !== t.sent) { t.sent = text; rows.push(row) }
    }
    return rows
  }
  snakeRows(): SnakeRow[] {
    const r3 = (g: Grab | null): Grab | 0 => g ? g.map((v) => Math.round(v * 1000) / 1000) as Grab : 0
    return [...this.players.values()].map((p) => [p.id, p.mode, Math.round(p.sus * 100), p.input.keys, p.belly.map((b) => Math.round(b.at)), r3(p.mouth), r3(p.tail), pack(p.snake.p)])
  }
  mine(p: Player): Mine {
    const s = p.snake
    return { phase: s.phase, puff: s.puff, winded: s.winded, lunge: s.lunge, load: p.load, p: pack(s.p), v: pack(s.v) }
  }
  keithRow(): number[] { const k = this.keeper; return k ? [...k.stateRow.map((v) => Math.round(v * 1000) / 1000), KEITH_STATES.indexOf(k.state)] : [] }
  catRow(): number[] { const c = this.cat; return c ? [Math.round(c.x * 1000) / 1000, Math.round(c.z * 1000) / 1000, Math.round(c.yaw * 1000) / 1000, CAT_STATES.indexOf(c.state)] : [] }
}

