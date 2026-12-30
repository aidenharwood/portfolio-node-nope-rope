import * as THREE from 'three'
import { unpack } from '../shared/codec.ts'
import type { Lamp } from '../shared/furniture.ts'
import { BOLT_ID, CAT, GLASS_ID, HANDLE_ID, KEITH, POINT, PROP, SNAKE, findGrab, pinsFor, rotate, type Grab, type PropLike } from '../shared/grab.ts'
import { FRONT, inRect, lineOfSight, makeHouse, reachAlong, solidGates, type House, type Vec } from '../shared/house.ts'
import { propDef, type PropKind } from '../shared/props.ts'
import { CAT_STATES, FREE, HELD, KEITH_STATES, LIMP, type GameEvent, type KeithState, type Mode, type PropInfo, type PropRow, type RoomInfo, type Snapshot, type SnakeRow } from '../shared/protocol.ts'
import { SHOUTS, SKINS, bellyOf, has, lengthOf, liftOf, paceOf, puffOf, type Perks } from '../shared/rules.ts'
import { KEY, RADIUS, TICK, coilIn, fatten, newSnake, stepSnake, type Env, type Input, type Snake } from '../shared/snake.ts'
import type { Box } from '../shared/solids.ts'
import type { Sound } from './audio.ts'
import type { Controls } from './input.ts'
import type { Net } from './net.ts'
import type { Voice } from './voice.ts'
import { buildHouse, type HouseView } from './view/house.ts'
import { CatView, KeithView } from './view/keith.ts'
import { bareWire, propMesh, shardColour } from './view/props.ts'
import { SnakeView } from './view/snake.ts'

/** How far in the past everything but yourself is drawn, so there is always a newer place to move to */
const DELAY = 0.1

interface Sample { t: number; row: number[] }
interface Prop { info: PropInfo; mesh: THREE.Mesh; samples: Sample[] }
interface Friend {
  view: SnakeView; name: string; perks: Perks; samples: { t: number; row: SnakeRow; p: Float64Array }[]
  now: Float64Array; r: Float64Array; n: number; bite: number; label: HTMLElement
}
interface Shard { mesh: THREE.Mesh; v: THREE.Vector3; life: number }
interface Bubble { el: HTMLElement; at: () => Vec; until: number }
interface Marker { el: HTMLElement; at: Vec; show: () => boolean }

const mix = (a: number, b: number, f: number) => a + (b - a) * f
const spin = new THREE.Quaternion(), v3 = new THREE.Vector3()
const turnTo = (a: number, b: number, f: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * f

/** The two samples either side of a moment, and how far between them it is */
function around<T extends { t: number }>(samples: T[], t: number): [T, T, number] {
  for (let i = samples.length - 1; i > 0; i--) {
    const a = samples[i - 1]!, b = samples[i]!
    if (t >= a.t) return [a, b, Math.min(1, (t - a.t) / (b.t - a.t || 1))]
  }
  return [samples[0]!, samples[0]!, 0]
}

export interface Offer { mouth: string; tail: string; gulp: string }

export class Game {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.03, 80)
  me = -1
  room: RoomInfo | null = null
  latest: Snapshot | null = null
  mode: Mode = FREE
  offer: Offer = { mouth: '', tail: '', gulp: '' }
  onEvent: (e: GameEvent) => void = () => {}
  /** Fewer lights and softer edges, for phones */
  readonly light: boolean

  private readonly net: Net
  private readonly controls: Controls
  private readonly sound: Sound
  private readonly voice: Voice
  private readonly labels: HTMLElement
  private house: House
  private houseView: HouseView
  private gates: Box[] = []
  private gateMask = -1
  private readonly props = new Map<number, Prop>()
  private readonly friends = new Map<number, Friend>()
  private readonly keith = new KeithView()
  private readonly cat = new CatView()
  private keithSamples: Sample[] = []
  private catSamples: Sample[] = []
  private keithAt: Vec = [0, 0, 0]
  private keithStride = 0
  private readonly shards: Shard[] = []
  private bubbles: Bubble[] = []
  private markers: Marker[] = []
  private wires: THREE.Group[] = []

  private snake: Snake = newSnake(22)
  private mine: Friend | null = null
  private slip = new Float64Array(0)
  private drawn = new Float64Array(0)
  private before = new Float64Array(0)
  private pending: { s: number; input: Input }[] = []
  private sequence = 0
  private unsent: [number, number, number][] = []
  private spare = 0
  private offset: number | null = null
  private lastTick = 0
  private load = 0
  private shake = 0
  private back = 1.3
  private readonly eye = new THREE.Vector3()
  private morning = 0

  private readonly hemisphere = new THREE.HemisphereLight('#cfd8ff', '#8a6a52', 1.5)
  private readonly sun = new THREE.DirectionalLight('#ffe2bd', 1.5)
  private readonly lamps: THREE.PointLight[] = []
  private lampFor: Lamp[] = []
  private readonly torch = new THREE.SpotLight('#ffe9b8', 0, 11, 0.44, 0.5, 1.1)
  private readonly glow = new THREE.PointLight('#fff0d8', 0.35, 2.4, 1.5)
  private readonly night = new THREE.Color('#22305e')
  private readonly dawn = new THREE.Color('#ffad7d')
  private readonly clockStart = performance.now()
  private cast: { snakes: { s: Snake; view: SnakeView; turn: number }[]; env: Env } | null = null
  private ratio: number
  private slow = 0

  constructor(canvas: HTMLCanvasElement, labels: HTMLElement, net: Net, controls: Controls, sound: Sound, voice: Voice) {
    this.net = net
    this.controls = controls
    this.sound = sound
    this.voice = voice
    this.labels = labels
    this.light = controls.touch
    this.ratio = Math.min(window.devicePixelRatio, this.light ? 1.5 : 1.6)
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.light || window.devicePixelRatio < 2, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.scene.background = this.night.clone()
    this.scene.fog = new THREE.Fog('#22305e', 12, 46)

    this.sun.castShadow = true
    this.sun.shadow.mapSize.setScalar(this.light ? 1024 : 2048)
    const c = this.sun.shadow.camera
    c.left = c.bottom = -5; c.right = c.top = 5; c.near = 0.1; c.far = 6
    this.sun.shadow.bias = -0.0015
    this.sun.shadow.normalBias = 0.02
    this.scene.add(this.hemisphere, this.sun, this.sun.target, this.torch, this.torch.target, this.glow)
    // Lights are made once and moved about, because adding one makes every shader compile again
    for (let i = 0; i < (this.light ? 3 : 6); i++) { const l = new THREE.PointLight('#ffb866', 0, 6, 1.4); this.lamps.push(l); this.scene.add(l) }
    this.keith.group.visible = this.cat.group.visible = false
    this.scene.add(this.camera, this.keith.group, this.cat.group)

    this.house = makeHouse(20261, 1)
    this.houseView = buildHouse(this.house)
    this.scene.add(this.houseView.group)
    sound.clear = (x, y, z) => lineOfSight(this.house.solids.boxes, this.eye.x, this.eye.y, this.eye.z, x, y, z) && lineOfSight(this.gates, this.eye.x, this.eye.y, this.eye.z, x, y, z)
    window.addEventListener('resize', () => this.resize())
    this.resize()
  }

  private resize() {
    const w = window.innerWidth, h = window.innerHeight
    this.renderer.setPixelRatio(this.ratio)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    // Held upright, a phone needs a taller view to see enough to either side
    this.camera.fov = w >= h ? 68 : Math.min(88, 2 * Math.atan(Math.tan(0.54) / (w / h)) * 180 / Math.PI)
    this.camera.updateProjectionMatrix()
  }

  /** Gives up sharpness before smoothness */
  private pace(dt: number) {
    this.slow += (dt - this.slow) * 0.03
    const least = this.light ? 0.75 : 0.9
    if (this.slow > 0.024 && this.ratio > least && document.visibilityState === 'visible') { this.ratio = Math.max(least, this.ratio * 0.85); this.slow = 0.012; this.resize() }
  }

  // ---- What the server says ----

  setRoom(room: RoomInfo) {
    const moved = room.seed !== this.room?.seed || room.code !== this.room?.code
    const began = room.phase !== this.room?.phase
    this.room = room
    if (moved) { this.dropCast(); this.moveHouse(room) }
    const here = new Set(room.players.map((p) => p.id))
    for (const [id, f] of this.friends) if (!here.has(id)) { this.forget(f); this.friends.delete(id); this.voice.forget(id) }
    for (const p of room.players) {
      let f = this.friends.get(p.id)
      if (f && has(f.perks, 'rattle') !== has(p.perks, 'rattle')) { this.forget(f); this.friends.delete(p.id); f = undefined }
      if (!f) {
        const n = lengthOf(p.perks), label = document.createElement('div')
        label.className = 'name'
        label.textContent = p.name
        label.style.setProperty('--c', SKINS[p.skin]!.base)
        label.hidden = true
        this.labels.append(label)
        f = { view: new SnakeView(SKINS[p.skin]!, has(p.perks, 'rattle')), name: p.name, perks: { ...p.perks }, samples: [], now: new Float64Array(n * 3), r: new Float64Array(n).fill(RADIUS), n, bite: 0, label }
        f.view.group.visible = false
        this.scene.add(f.view.group)
        this.friends.set(p.id, f)
      }
      f.perks = { ...p.perks }
    }
    this.mine = this.friends.get(this.me) ?? null
    if (began || moved || room.plates[1]?.[0] !== this.wires[1]?.position.x) this.mark(room)
    if (began && room.phase === 'night') { this.controls.yaw = -Math.PI / 2; this.controls.pitch = -0.12 }
  }

  private forget(f: Friend) { f.view.dispose(); f.label.remove() }

  private mark(room: RoomInfo) {
    for (const m of this.markers) m.el.remove()
    this.markers = []
    for (const w of this.wires) w.removeFromParent()
    this.wires = room.plates.map((p) => { const w = bareWire(); w.position.set(p[0], 0, p[2]); this.scene.add(w); return w })
    const add = (text: string, at: Vec, show: () => boolean) => {
      const el = document.createElement('div')
      el.className = 'marker'
      el.append(document.createElement('i'), text)
      this.labels.append(el)
      this.markers.push({ el, at, show })
    }
    if (room.phase !== 'night') return
    const left = (task: string) => { const i = room.tasks.indexOf(task as never); return i >= 0 && (this.latest?.w[i] ?? 0) < 1 }
    add('Bolt', [this.house.bolt[0], 0.45, this.house.bolt[2]], () => left('bolt'))
    room.plates.forEach((p) => add('Bare wire', [p[0], 0.3, p[2]], () => left('wires')))
    add('Lock', [this.house.lock[0], 1.1, this.house.lock[2]], () => left('key') && this.carryingKey())
    add('Out!', [this.house.length + 4, 0.6, 1.1], () => this.isOpen(FRONT) && !inRect(this.house.exit, this.snake.p[0]!, this.snake.p[2]!))
  }

  private carryingKey() {
    const row = this.myRow(), g = row?.[5]
    return (!!g && g[0] === PROP && this.props.get(g[1])?.info.kind === 'key') || ![...this.props.values()].some((p) => p.info.kind === 'key')
  }

  private moveHouse(room: RoomInfo) {
    this.houseView.group.removeFromParent()
    this.houseView.dispose()
    this.house = makeHouse(room.seed, room.night)
    this.houseView = buildHouse(this.house)
    this.scene.add(this.houseView.group)
    this.clear()
    this.gateMask = -1
    this.setGates(0b111111)
    const t = this.house.tanks[Math.max(0, this.me)]!
    const perks = room.players.find((p) => p.id === this.me)?.perks ?? {}
    this.fresh(lengthOf(perks))
    coilIn(this.snake, t.x0, t.z0, t.x1, t.z1, t.y)
    this.before.set(this.snake.p)
    this.controls.yaw = -Math.PI / 2
    this.controls.pitch = -0.12
  }

  private fresh(n: number) {
    this.snake = newSnake(n)
    this.slip = new Float64Array(n * 3)
    this.drawn = new Float64Array(n * 3)
    this.before = new Float64Array(n * 3)
  }

  private setGates(open: number) {
    if (open === this.gateMask) return
    this.gateMask = open
    this.gates = solidGates(this.house, open)
  }
  private isOpen(gate: number) { return (this.gateMask >> gate & 1) === 1 }

  private clear() {
    for (const p of this.props.values()) p.mesh.removeFromParent()
    this.props.clear()
    for (const f of this.friends.values()) { f.samples = []; f.view.group.visible = false }
    this.keithSamples = []
    this.catSamples = []
    this.keith.group.visible = this.cat.group.visible = false
    for (const b of this.bubbles) b.el.remove()
    this.bubbles = []
    this.latest = null
    this.offset = null
    this.pending = []
    this.unsent = []
    this.sequence = 0
    this.load = 0
    this.mode = FREE
    this.morning = 0
  }

  /** Back to the title: nobody here, nothing held */
  leave() {
    this.clear()
    for (const [id, f] of this.friends) { this.forget(f); this.voice.forget(id) }
    this.friends.clear()
    for (const m of this.markers) m.el.remove()
    this.markers = []
    for (const w of this.wires) w.removeFromParent()
    this.wires = []
    this.room = null
    this.mine = null
    this.me = -1
  }

  setProps(infos: PropInfo[], rows: PropRow[]) {
    const kept = new Set(infos.map((i) => i.id))
    for (const [id, p] of this.props) if (!kept.has(id)) { p.mesh.removeFromParent(); this.props.delete(id) }
    infos.forEach((info, i) => {
      if (this.props.has(info.id)) return
      const mesh = propMesh(info.kind)
      this.scene.add(mesh)
      this.props.set(info.id, { info, mesh, samples: [{ t: this.lastTick, row: rows[i]! }] })
    })
  }

  applySnapshot(s: Snapshot) {
    const t = s.k * TICK, sample = t - performance.now() / 1000
    // Trust the quickest packets; drift back slowly in case the clocks differ
    this.offset = this.offset === null || sample > this.offset || sample < this.offset - 0.5 ? sample : this.offset + (sample - this.offset) * 0.02
    const last = this.lastTick
    const keep = <T>(list: T[], item: T) => { list.push(item); if (list.length > 12) list.shift() }
    for (const row of s.i) {
      const p = this.props.get(row[0]!)
      if (!p) continue
      const end = p.samples.at(-1)!
      // Things at rest aren't sent, so say it was still there a moment ago
      if (end.t < last) p.samples.push({ t: last, row: end.row })
      keep(p.samples, { t, row })
    }
    for (const row of s.s) { const f = this.friends.get(row[0]); if (f) keep(f.samples, { t, row, p: unpack(row[7]) }) }
    if (s.g.length) keep(this.keithSamples, { t, row: s.g })
    if (s.c.length) keep(this.catSamples, { t, row: s.c })
    this.lastTick = t
    this.latest = s
    this.setGates(s.o)
    this.reconcile(s)
    for (const e of s.ev) this.happen(e)
  }

  private myRow() { return this.mine?.samples.at(-1)?.row }

  /** Starts again from where the server says we were, and replays what it hasn't seen yet */
  private reconcile(s: Snapshot) {
    const row = this.myRow()
    if (!row) return
    const p = unpack(s.m.p), n = p.length / 3
    if (n !== this.snake.n) { this.fresh(n); this.before.set(p) }
    const was = Float64Array.from(this.snake.p)
    this.pending = this.pending.filter((q) => q.s > s.a)
    const { snake } = this
    snake.p.set(p)
    snake.v.set(unpack(s.m.v))
    snake.phase = s.m.phase; snake.puff = s.m.puff; snake.winded = s.m.winded; snake.lunge = s.m.lunge
    this.load = s.m.load
    this.mode = row[1]
    fatten(snake.r, n, row[4])
    if (this.mode === FREE) { const env = this.env(); for (const q of this.pending) stepSnake(snake, q.input, env) }
    const jump = Math.hypot(was[0]! - snake.p[0]!, was[1]! - snake.p[1]!, was[2]! - snake.p[2]!) > 1.2
    for (let i = 0; i < n * 3; i++) {
      const d = was[i]! - snake.p[i]!
      this.slip[i] = jump ? 0 : this.slip[i]! + d
      this.before[i] = jump ? snake.p[i]! : this.before[i]! - d
    }
  }

  /** What our own snake is up against, as far as we know */
  private env(): Env {
    const row = this.myRow(), others: number[] = [], holders = []
    for (const [id, f] of this.friends) {
      const last = f.samples.at(-1)
      if (id === this.me || !last) continue
      const n = last.p.length / 3
      for (let i = 0; i < n; i++) others.push(last.p[i * 3]!, last.p[i * 3 + 1]!, last.p[i * 3 + 2]!, RADIUS)
      holders.push({ id, n, p: last.p, mouth: last.row[5], tail: last.row[6] })
    }
    const pins = pinsFor(this.me, this.snake.n, row?.[5] ?? 0, row?.[6] ?? 0, holders, (id, local) => {
      const p = this.props.get(id)
      if (!p) return null
      const r = p.samples.at(-1)!.row, o = rotate({ x: r[4]!, y: r[5]!, z: r[6]!, w: r[7]! }, local)
      return { at: [r[1]! + o[0], r[2]! + o[1], r[3]! + o[2]], mass: propDef(p.info.kind).mass }
    })
    const c = this.latest?.c
    if (c?.length && CAT_STATES[c[3]!] === 'play') {
      // Susan's paw is somewhere on us if she's playing within arm's reach
      const x = c[0]! - Math.sin(c[2]!) * 0.25, z = c[1]! - Math.cos(c[2]!) * 0.25
      let near = 0.12, joint = -1
      for (let i = 0; i < this.snake.n; i++) { const d = Math.hypot(this.snake.p[i * 3]! - x, this.snake.p[i * 3 + 2]! - z); if (d < near) { near = d; joint = i } }
      if (joint >= 0) pins.push({ i: joint, x, y: 0.06, z, k: 1 })
    }
    const perks = this.mine?.perks ?? {}
    return { solids: this.house.solids, gates: this.gates, others, pins, load: this.load, lift: liftOf(perks), speed: paceOf(perks), puff: puffOf(perks) }
  }

  private headOf(id: number): Vec | null {
    const f = this.friends.get(id)
    return id === this.me ? null : f ? [f.now[0]!, f.now[1]!, f.now[2]!] : [0, -50, 0]
  }

  private happen(e: GameEvent) {
    const { sound } = this
    switch (e.e) {
      case 'knock': sound.knock(e.at, propDef(e.kind).mass, e.hard); break
      case 'smash': sound.smash(e.at); this.shatter(e.kind, e.at); break
      case 'thud': sound.thud(e.at, e.hard); this.jolt(e.at, e.hard * 0.05); break
      case 'grab': { const f = this.friends.get(e.who); if (f && !e.tail) f.bite = 0.25; sound.bite(this.headOf(e.who)); break }
      case 'miss': if (e.who === this.me) sound.miss(); if (this.friends.has(e.who)) this.friends.get(e.who)!.bite = 0.2; break
      case 'gulp': sound.gulp(this.headOf(e.who)); break
      case 'cough': sound.cough(this.headOf(e.who)); this.friends.get(e.who)!.bite = 0.35; break
      case 'lunge': sound.whoosh(this.headOf(e.who)); break
      case 'hiss': { const f = this.friends.get(e.who); if (f) { f.bite = 0.6; sound.hiss(this.headOf(e.who), has(f.perks, 'rattle') > 0) } break }
      case 'shout': {
        sound.shout(this.headOf(e.who), e.n, e.who)
        const f = this.friends.get(e.who)
        if (f) { f.bite = 0.5; this.bubble(SHOUTS[e.n]!, () => [f.now[0]!, f.now[1]! + 0.3, f.now[2]!], 2, 'mine') }
        break
      }
      case 'glass': sound.glass(this.house.tanks[e.tank]!.glass); break
      case 'door': sound.door(e.at); break
      case 'task': sound.task(); break
      case 'free': sound.free(); sound.door(e.at); break
      case 'zap': sound.zap(e.at); for (const id of e.who) { const f = this.friends.get(id); if (f) { f.view.zapped = 1.6; f.bite = 1.4 } } if (e.who.includes(this.me)) this.shake = 1; break
      case 'say': sound.mumble(e.at, e.text, e.loud); this.keith.speak(Math.min(2, e.text.length * 0.05)); if (Math.hypot(e.at[0] - this.eye.x, e.at[2] - this.eye.z) < (e.loud ? 12 : 8)) this.bubble(e.text, () => [this.keithAt[0], 2.02, this.keithAt[2]], 1.4 + e.text.length * 0.05, e.loud ? 'loud' : ''); break
      case 'spotted': if (e.who === this.me) { sound.sting(); this.shake = Math.max(this.shake, 0.4) } break
      case 'fooled': if (e.who === this.me) sound.phew(); break
      case 'caught': if (e.who === this.me) { sound.sting(); this.shake = 0.8 } sound.bite(e.at); break
      case 'trip': sound.crash(e.at); this.jolt(e.at, 1.2); break
      case 'bitten': sound.bite(e.at); sound.mumble([e.at[0], 1.8, e.at[2]], 'AAARGH', true); break
      case 'meow': sound.meow(e.at); break
      case 'out': sound.task(); break
      case 'boxed': break
    }
    this.onEvent(e)
  }

  private jolt(at: Vec, amount: number) { this.shake = Math.min(1, this.shake + Math.max(0, amount * (1 - this.eye.distanceTo(v3.set(...at)) / 7))) }

  private bubble(text: string, at: () => Vec, seconds: number, tone: string) {
    if (tone !== 'mine') this.bubbles = this.bubbles.filter((b) => { if (!b.el.classList.contains('mine')) { b.el.remove(); return false } return true })
    const el = document.createElement('div')
    el.className = `bubble ${tone}`
    el.textContent = text
    this.labels.append(el)
    this.bubbles.push({ el, at, until: performance.now() + seconds * 1000 })
  }

  private shatter(kind: PropKind, at: Vec) {
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(new THREE.TetrahedronGeometry(0.015 + Math.random() * 0.03), new THREE.MeshLambertMaterial({ color: shardColour(kind) }))
      mesh.position.set(...at)
      this.scene.add(mesh)
      this.shards.push({ mesh, v: new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2.4, (Math.random() - 0.5) * 3), life: 2.5 })
    }
  }

  // ---- What the player does ----

  act(what: 'mouth' | 'tail' | 'gulp' | 'lunge' | 'hiss') { if (this.latest && this.room?.phase !== 'results') this.net.send({ t: what }) }

  private step(playing: boolean) {
    const input: Input = playing ? this.controls.read(TICK) : { keys: 0, yaw: Math.round(this.controls.yaw * 1e4) / 1e4, pitch: -0.24 }
    this.pending.push({ s: ++this.sequence, input })
    // Nothing has come back for four seconds: stop guessing
    if (this.pending.length > 240) this.pending.shift()
    this.unsent.push([input.keys, input.yaw, input.pitch])
    if (this.unsent.length >= 2) {
      this.net.send({ t: 'in', s: this.sequence - this.unsent.length + 1, i: this.unsent })
      this.unsent = []
    }
    this.before.set(this.snake.p)
    if (this.mode === FREE) stepSnake(this.snake, input, this.env())
  }

  // ---- Drawing ----

  /** One frame. `playing` is false while a panel is up. */
  frame(dt: number, playing: boolean) {
    const time = (performance.now() - this.clockStart) / 1000
    this.pace(dt)
    if (!this.room) { this.titleShot(dt, time); this.renderer.render(this.scene, this.camera); return }
    if (this.latest && this.room.phase !== 'results') {
      this.spare = Math.min(this.spare + dt, 0.2)
      while (this.spare >= TICK) { this.spare -= TICK; this.step(playing) }
    }
    const t = this.offset === null ? this.lastTick : performance.now() / 1000 + this.offset - DELAY
    this.houseView.update(this.gateMask, dt, time, this.latest?.dark ?? false)
    this.drawKeith(t, dt, time)
    this.drawSnakes(t, dt, time)
    this.drawProps(t)
    this.drawCamera(dt)
    this.drawLights(time)
    this.drawShards(dt)
    // Spitting sparks until they've done their worst
    for (const w of this.wires) { const spark = w.children[1]!; spark.visible = !this.latest?.dark && Math.sin(time * 23 + w.position.x) * Math.sin(time * 7) > 0.35; spark.rotation.set(time * 40, time * 31, 0) }
    this.drawLabels()
    this.findOffer(playing)
    this.renderer.render(this.scene, this.camera)
  }

  private drawSnakes(t: number, dt: number, time: number) {
    for (const [id, f] of this.friends) {
      if (!f.samples.length) continue
      const mine = id === this.me
      const [a, b, k] = around(f.samples, t)
      const same = a.p.length === b.p.length, n = b.p.length / 3
      if (f.n !== n) { f.n = n; f.now = new Float64Array(n * 3); f.r = new Float64Array(n) }
      const jump = same && Math.hypot(a.p[0]! - b.p[0]!, a.p[1]! - b.p[1]!, a.p[2]! - b.p[2]!) > 1
      if (mine && this.mode === FREE && this.snake.n === n) {
        const mixed = this.spare / TICK, ease = Math.exp(-dt * 13)
        for (let i = 0; i < n * 3; i++) {
          this.slip[i] = this.slip[i]! * ease
          this.drawn[i] = f.now[i] = mix(this.before[i]!, this.snake.p[i]!, mixed) + this.slip[i]!
        }
      } else for (let i = 0; i < n * 3; i++) f.now[i] = same && !jump ? mix(a.p[i]!, b.p[i]!, k) : b.p[i]!
      const row = mine ? f.samples.at(-1)!.row : k > 0.5 ? b.row : a.row
      fatten(f.r, n, row[4])
      f.bite = Math.max(0, f.bite - dt)
      const talking = mine ? this.voice.level : this.voice.mouth(id)
      const wide = Math.max(talking, f.bite > 0 ? 1 : 0, row[5] ? 0.45 : 0, row[1] === HELD ? 0.7 : 0)
      f.view.mouth += (wide - f.view.mouth) * Math.min(1, dt * 25)
      f.view.group.visible = true
      f.view.update(f.now, f.r, n, dt, time, mine && this.mode === FREE ? { yaw: this.controls.yaw, pitch: Math.max(-0.5, this.controls.pitch + 0.24) } : null)
      if (!mine) this.voice.move(id, [f.now[0]!, f.now[1]!, f.now[2]!])
    }
    const v = this.snake.v
    this.sound.slither(this.mode === FREE && this.snake.p[1]! < 3 ? Math.hypot(v[0]!, v[2]!) : 0)
  }

  private drawProps(t: number) {
    for (const p of this.props.values()) {
      const [a, b, f] = around(p.samples, t), r = a.row, s = b.row
      p.mesh.position.set(mix(r[1]!, s[1]!, f), mix(r[2]!, s[2]!, f), mix(r[3]!, s[3]!, f))
      p.mesh.quaternion.set(r[4]!, r[5]!, r[6]!, r[7]!)
      if (f > 0) p.mesh.quaternion.slerp(spin.set(s[4]!, s[5]!, s[6]!, s[7]!), f)
    }
    // What's in our own mouth shouldn't trail behind it
    const g = this.myRow()?.[5]
    if (g && g[0] === PROP && this.mode === FREE && this.mine) {
      const p = this.props.get(g[1])
      if (p && propDef(p.info.kind).mass < 0.6) {
        const s = this.mine.now, d = v3.set(s[0]! - s[3]!, s[1]! - s[4]!, s[2]! - s[5]!).normalize()
        const o = rotate(p.mesh.quaternion, [g[2], g[3], g[4]])
        p.mesh.position.set(s[0]! + d.x * 0.09 - o[0], s[1]! + d.y * 0.09 - o[1], s[2]! + d.z * 0.09 - o[2])
      }
    }
  }

  private drawKeith(t: number, dt: number, time: number) {
    const show = this.keithSamples.length > 0
    this.keith.group.visible = show
    this.torch.intensity = 0
    let near = 99, state: KeithState = 'telly'
    if (show) {
      const [a, b, f] = around(this.keithSamples, t)
      const x = mix(a.row[0]!, b.row[0]!, f), z = mix(a.row[1]!, b.row[1]!, f), yaw = turnTo(a.row[2]!, b.row[2]!, f)
      state = KEITH_STATES[(f > 0.5 ? b : a).row[3]!]!
      const moved = Math.hypot(x - this.keithAt[0], z - this.keithAt[2])
      this.keithAt = [x, 0, z]
      this.keith.update(x, z, yaw, state, dt, time)
      if (moved < 0.5) this.keithStride += moved
      if (this.keithStride > 0.72) { this.keithStride = 0; this.sound.slipper([x, 0.1, z]) }
      if (state !== 'telly' && state !== 'down') {
        this.torch.intensity = 16
        this.torch.position.set(x - Math.sin(yaw) * 0.4, 1.35, z - Math.cos(yaw) * 0.4)
        this.torch.target.position.set(x - Math.sin(yaw) * 4.2, 0, z - Math.cos(yaw) * 4.2)
        this.torch.target.updateMatrixWorld()
      }
      near = Math.hypot(x - this.eye.x, z - this.eye.z)
    }
    this.sound.tiptoe(Math.max(0, 1 - near / 9), state === 'chase' && near < 11, this.room?.phase === 'night')
    this.cat.group.visible = this.catSamples.length > 0
    if (this.catSamples.length) {
      const [a, b, f] = around(this.catSamples, t)
      this.cat.update(mix(a.row[0]!, b.row[0]!, f), mix(a.row[1]!, b.row[1]!, f), turnTo(a.row[2]!, b.row[2]!, f), CAT_STATES[(f > 0.5 ? b : a).row[3]!]!, dt, time)
    }
  }

  private drawCamera(dt: number) {
    const { camera, controls } = this, s = this.mine?.now
    if (!s?.length) return
    this.shake = Math.max(0, this.shake - dt * 2.2)
    // Follow a little way down the neck, which swings about less than the head
    const at = v3.set(s[0]! * 0.55 + s[6]! * 0.45, s[1]! * 0.55 + s[7]! * 0.45 + 0.16, s[2]! * 0.55 + s[8]! * 0.45)
    if (this.eye.distanceTo(at) > 3) this.eye.copy(at)
    this.eye.lerp(at, Math.min(1, dt * 16))
    // The head goes all the way up; the camera only some of it, or it would be looking at the undersides of tables
    const yaw = controls.yaw, pitch = controls.pitch > 0 ? controls.pitch * 0.42 : controls.pitch
    const inside = this.room?.phase === 'night' && !this.isOpen(this.me)
    const far = inside ? 0.75 : this.mode === HELD ? 2 : 1.28 + (this.snake.n - 22) * 0.02
    const c = Math.cos(pitch), dx = Math.sin(yaw) * c, dy = -Math.sin(pitch), dz = Math.cos(yaw) * c
    const from: Vec = [this.eye.x, this.eye.y, this.eye.z]
    const to: Vec = [from[0] + dx * far, Math.max(0.09, from[1] + dy * far + 0.14), from[2] + dz * far]
    const reach = Math.min(reachAlong(this.house.solids.boxes, from, to, 0.05), reachAlong(this.gates, from, to, 0.05))
    // In quickly when something's in the way, out again slowly
    this.back += (reach - this.back) * Math.min(1, dt * (reach < this.back ? 30 : 4))
    const k = Math.max(0.12, Math.min(this.back, reach + 0.02))
    camera.position.set(mix(from[0], to[0], k), mix(from[1], to[1], k), mix(from[2], to[2], k))
    camera.rotation.set(pitch - 0.02, yaw, 0, 'YXZ')
    if (this.shake > 0) { const j = this.shake * this.shake * 0.05; camera.rotation.z += (Math.random() - 0.5) * j; camera.rotation.x += (Math.random() - 0.5) * j }
    this.sound.listen(this.eye.x, this.eye.y, this.eye.z, yaw)
  }

  private drawLights(time: number) {
    const dark = this.latest?.dark ?? false, night = this.room?.phase === 'night'
    const left = night ? this.latest?.l ?? 300 : 300
    this.morning += ((night ? Math.max(0, 1 - left / 75) : 0) - this.morning) * 0.05
    this.houseView.setSky(this.morning)
    ;(this.scene.background as THREE.Color).copy(this.night).lerp(this.dawn, this.morning)
    ;(this.scene.fog as THREE.Fog).color.copy(this.scene.background as THREE.Color)
    this.hemisphere.intensity = dark ? 1.15 : 2.1
    this.sun.intensity = dark ? 0.8 : 1.5
    this.sun.color.set(dark ? '#a9c0ff' : '#ffe2bd')
    this.glow.position.set(this.eye.x, this.eye.y + 0.35, this.eye.z)
    // A light just under the ceiling that follows you round, for shadows to sit under things
    const x = Math.round(this.eye.x * 4) / 4, z = Math.round(this.eye.z * 4) / 4
    this.sun.position.set(x + 0.5, 2.55, z + 0.35)
    this.sun.target.position.set(x, 0, z)
    this.sun.target.updateMatrixWorld()
    if (this.lampFor.length !== this.houseView.lamps.length || Math.floor(time * 3) !== Math.floor((time - 0.017) * 3)) {
      this.lampFor = [...this.houseView.lamps].sort((a, b) => Math.hypot(a.x - this.eye.x, a.z - this.eye.z) - Math.hypot(b.x - this.eye.x, b.z - this.eye.z))
    }
    this.lamps.forEach((light, i) => {
      const l = this.lampFor[i]
      if (!l) { light.intensity = 0; return }
      light.position.set(l.x, l.y, l.z)
      light.color.set(l.c)
      light.intensity = l.power * (dark ? 0.12 : 1) * (l.flicker ? 0.75 + 0.25 * Math.sin(time * 9) * Math.sin(time * 5.3) : 1)
    })
  }

  private drawShards(dt: number) {
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i]!
      s.life -= dt
      s.v.y -= 9.8 * dt
      s.mesh.position.addScaledVector(s.v, dt)
      if (s.mesh.position.y < 0.01) { s.mesh.position.y = 0.01; s.v.multiplyScalar(0.3); s.v.y = 0 } else s.mesh.rotation.x += dt * 9
      if (s.life > 0) continue
      s.mesh.removeFromParent()
      s.mesh.geometry.dispose()
      ;(s.mesh.material as THREE.Material).dispose()
      this.shards.splice(i, 1)
    }
  }

  private place(el: HTMLElement, at: Vec, clamp: boolean): boolean {
    v3.set(...at).project(this.camera)
    const behind = v3.z > 1
    if (behind && !clamp) return false
    let x = v3.x, y = v3.y
    if (behind) { x = -x * 9; y = -y }
    const edge = this.camera.aspect < 1 ? 0.8 : 0.9
    if (clamp) { x = Math.max(-edge, Math.min(edge, x)); y = Math.max(-0.35, Math.min(this.camera.aspect < 1 ? 0.44 : 0.62, y)) } else if (Math.abs(x) > 1.1 || Math.abs(y) > 1.1) return false
    let px = (x + 1) / 2 * window.innerWidth
    // Whole words on the screen, even at its edge
    if (clamp) { const half = el.offsetWidth / 2 + 10; px = Math.max(half, Math.min(window.innerWidth - half, px)) }
    el.style.transform = `translate(-50%, -100%) translate(${px.toFixed(1)}px, ${((1 - y) / 2 * window.innerHeight).toFixed(1)}px)`
    return true
  }

  private drawLabels() {
    const now = performance.now()
    this.bubbles = this.bubbles.filter((b) => { if (now < b.until) return true; b.el.remove(); return false })
    for (const b of this.bubbles) b.el.hidden = !this.place(b.el, b.at(), true)
    for (const m of this.markers) m.el.hidden = !m.show() || !this.place(m.el, m.at, true)
    for (const [id, f] of this.friends) {
      const d = Math.hypot(f.now[0]! - this.eye.x, f.now[1]! - this.eye.y, f.now[2]! - this.eye.z)
      f.label.hidden = id === this.me || !f.samples.length || d > 9 || !this.place(f.label, [f.now[0]!, f.now[1]! + 0.2, f.now[2]!], false)
    }
  }

  /** What each button would do right now */
  private findOffer(playing: boolean) {
    const offer: Offer = { mouth: '', tail: '', gulp: '' }
    this.offer = offer
    const row = this.myRow(), s = this.mine?.now
    if (!playing || !row || !s || this.mode !== FREE) return
    const views: PropLike[] = []
    for (const p of this.props.values()) { const q = p.mesh.position; if (Math.abs(q.x - this.eye.x) < 4 && Math.abs(q.z - this.eye.z) < 4) views.push({ id: p.info.id, kind: p.info.kind, at: [q.x, q.y, q.z], turn: p.mesh.quaternion }) }
    const k = this.latest?.g, c = this.latest?.c, n = this.snake.n
    const world = {
      house: this.house, open: this.gateMask, props: views, snakes: [...this.friends].map(([id, f]) => ({ id, n: f.n, p: f.now })),
      keith: k?.length ? { x: k[0]!, z: k[1]!, down: false } : null, cat: c?.length ? { x: c[0]!, z: c[1]! } : null,
    }
    const d = v3.set(s[0]! - s[3]!, s[1]! - s[4]!, s[2]! - s[5]!).normalize()
    if (row[5]) offer.mouth = 'Let go'
    else offer.mouth = this.nameGrab(findGrab(this.me, [s[0]! + d.x * 0.07, s[1]! + d.y * 0.07, s[2]! + d.z * 0.07], world, false))
    if (row[6]) offer.tail = 'Let go'
    else offer.tail = this.nameGrab(findGrab(this.me, [s[n * 3 - 3]!, s[n * 3 - 2]!, s[n * 3 - 1]!], world, true))
    const held = row[5] && row[5][0] === PROP ? this.props.get(row[5][1])?.info.kind : undefined
    if (held && propDef(held).swallow && row[4].length < bellyOf(this.mine!.perks)) offer.gulp = 'Swallow it'
    else if (!row[5] && row[4].length) offer.gulp = 'Cough it up'
  }

  private nameGrab(g: Grab | null): string {
    if (!g) return ''
    if (g[0] === PROP) return propDef(this.props.get(g[1])?.info.kind ?? 'book').name
    if (g[0] === SNAKE) return this.friends.get(g[1])?.name ?? 'Friend'
    if (g[0] === KEITH) return 'Ankle'
    if (g[0] === CAT) return 'Susan'
    if (g[0] === POINT) return g[1] >= GLASS_ID ? 'Slide the glass' : g[1] >= BOLT_ID ? 'Bolt' : g[1] >= HANDLE_ID ? 'Door handle' : 'Hang on'
    return ''
  }

  /** A nudge towards whatever comes next */
  hint(): string {
    const row = this.myRow(), room = this.room, s = this.latest, touch = this.controls.touch
    if (!row || !room || !s) return ''
    if (this.mode === HELD) return room.players.length > 1 ? 'He’s got you! Someone trip him up or bite his ankles.' : 'He’s got you. Back in the box.'
    if (this.mode === LIMP) return ''
    if (room.phase === 'den') return touch ? 'Left thumb slithers. Right thumb looks.' : 'W to slither, mouse to steer'
    const x = this.snake.p[0]!, y = this.snake.p[1]!, z = this.snake.p[2]!
    if (row[2] >= 45) return row[2] >= 100 ? '' : 'He’s looking right at you. Don’t. Move.'
    if (!this.isOpen(this.me)) return touch ? 'Push your nose against the glass' : 'Push your nose against the glass (hold W)'
    const g = row[5]
    if (g && g[0] === POINT && g[1] === BOLT_ID) return (s.w[room.tasks.indexOf('bolt')] ?? 0) > 0.05 && room.players.length > 1 ? 'Keep pulling! More snakes, more pull.' : touch ? 'Pull the stick down to heave' : 'Hold S to pull it back'
    if (g && g[0] === POINT && g[1] >= HANDLE_ID && g[1] < BOLT_ID) return 'Hang on…'
    if (g && g[0] === PROP && this.props.get(g[1])?.info.kind === 'key') return 'Too fluffy to fit under a door. Take it to the lock.'
    if (x < 0 && x > -5 && !this.isOpen(this.house.doors[0]!.gate)) return row[4].length ? 'That lump won’t go under. Open the door by its handle.' : 'Thin enough to go under the door'
    const wires = room.tasks.indexOf('wires')
    if (wires >= 0 && (s.w[wires] ?? 0) < 1 && room.plates.some((p) => Math.hypot(p[0] - x, p[2] - z) < 0.9)) return room.players.length > 1 ? 'Join the two wires with your bodies' : touch ? 'Lie across both wires. Stiff helps.' : 'Lie across both wires. Space goes stiff.'
    if (inRect(this.house.exit, x, z)) return room.players.length > 1 ? 'You’re out! Waiting for the others.' : ''
    if (row[4].length && y < 0.2 && this.house.doors.some((d) => !this.isOpen(d.gate) && Math.hypot(d.x - x, d.z - z) < 0.7)) return 'Too lumpy to fit. Cough it up, or hang on the handle.'
    return ''
  }

  // ---- The title ----

  private titleShot(dt: number, time: number) {
    if (!this.cast) {
      this.setGates(0b111111 | 1 << 8)
      const env: Env = { solids: this.house.solids, gates: this.gates, others: [], pins: [], load: 0, lift: 0.45, speed: 0.7, puff: 4 }
      this.cast = { env, snakes: [1, 0, 2].map((skin, i) => {
        const s = newSnake(22), view = new SnakeView(SKINS[skin]!)
        for (let k = 0; k < 22; k++) { s.p[k * 3] = -2.3 + i * 0.35; s.p[k * 3 + 1] = RADIUS; s.p[k * 3 + 2] = 2 - i * 0.7 - k * 0.09 }
        this.scene.add(view.group)
        return { s, view, turn: i * 2.1 }
      }) }
    }
    this.spare = Math.min(this.spare + dt, 0.1)
    while (this.spare >= TICK) {
      this.spare -= TICK
      this.cast.snakes.forEach(({ s, turn }, i) => {
        // Round and round the rug, each stopping now and then to have a look at you
        const a = time * 0.45 + turn, gx = -2.35 + Math.cos(a) * 0.95, gz = 1.1 + Math.sin(a) * 1.0
        const look = Math.sin(time * 0.5 + i * 2.2) > 0.72
        this.cast!.env.others = this.cast!.snakes.filter((o) => o.s !== s).flatMap((o) => Array.from({ length: 22 }, (_, k) => [o.s.p[k * 3]!, o.s.p[k * 3 + 1]!, o.s.p[k * 3 + 2]!, RADIUS]).flat())
        stepSnake(s, { keys: KEY.forward, yaw: look ? -0.9 : Math.atan2(-(gx - s.p[0]!), -(gz - s.p[2]!)), pitch: look ? 0.7 : -0.24 }, this.cast!.env)
      })
    }
    for (const { s, view } of this.cast.snakes) view.update(s.p, s.r, s.n, dt, time, s.p[1]! > 0.4 ? { yaw: -0.9, pitch: -0.1 } : null)
    const tall = this.camera.aspect < 1
    this.camera.position.set(-0.75 + Math.sin(time * 0.15) * 0.12, tall ? 0.85 : 0.5, tall ? 2.4 : 2.75)
    this.camera.lookAt(tall ? -2.6 : -3.1 + 0.35, tall ? 0.05 : 0.55, tall ? 0.9 : 1.75)
    this.eye.set(-2.3, 0.3, 1.1)
    this.houseView.update(this.gateMask, dt, time, false)
    // Somebody's at the door
    this.drawLights(time)
  }

  private dropCast() {
    if (!this.cast) return
    for (const { view } of this.cast.snakes) view.dispose()
    this.cast = null
  }
}
