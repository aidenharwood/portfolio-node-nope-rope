import type { WebSocket } from 'ws'
import type { ClientMessage, Phase, PlayerInfo, Results, RoomInfo, ServerMessage } from '../shared/protocol.ts'
import { MAX_CREW, PERKS, SKINS, has, offerFor } from '../shared/rules.ts'
import { TICK } from '../shared/snake.ts'
import { Sim } from './sim.ts'

interface Member extends PlayerInfo { socket: WebSocket }

const SNAPSHOT_EVERY = 3
const EMPTY_SECONDS = 60
/** Anyone this far behind on reading is skipped until they catch up */
const MAX_BACKLOG = 256 * 1024
const HEARING = 16

/** One crew, from the first den to whenever they all leave */
export class Lobby {
  readonly code: string
  private readonly members = new Map<number, Member>()
  private host = -1
  private phase: Phase = 'den'
  private night = 1
  private seed = randomSeed()
  private sim: Sim
  private emptyFor = 0
  private passed = false
  private results: Results | null = null

  constructor(code: string) {
    this.code = code
    this.sim = new Sim(this.seed, this.night)
  }

  get full() { return this.members.size >= MAX_CREW }
  get finished() { return this.emptyFor > EMPTY_SECONDS }
  get size() { return this.members.size }

  join(socket: WebSocket, name: string, skin: number): number {
    let id = 0
    while (this.members.has(id)) id++
    // Two snakes with the same skin can't tell which tail is whose
    const taken = new Set([...this.members.values()].map((m) => m.skin))
    let s = skin
    while (taken.has(s)) s = (s + 1) % SKINS.length
    // Whoever turns up late gets what the others have already had
    const owed = this.night - 1
    this.members.set(id, { id, name, skin: s, socket, perks: {}, owed, offer: owed ? offerFor({}, Math.random) : [] })
    if (this.host < 0) this.host = id
    this.sim.addPlayer(id, this.members.get(id)!.perks)
    this.emptyFor = 0
    this.send(id, { t: 'joined', you: id })
    this.sendRoom()
    this.send(id, { t: 'props', props: this.sim.propInfo(), rows: this.sim.allRows() })
    if (this.phase === 'results' && this.results) this.send(id, { t: 'results', results: this.results })
    return id
  }

  leave(id: number) {
    if (!this.members.delete(id)) return
    this.sim.removePlayer(id)
    if (this.host === id) this.host = this.members.keys().next().value ?? -1
    this.sendRoom()
  }

  dispose() { this.sim.dispose() }

  handle(id: number, m: ClientMessage) {
    const { sim } = this
    const player = sim.players.get(id), member = this.members.get(id)
    if (!player || !member) return
    switch (m.t) {
      case 'in':
        // Only what follows on from the last input we have; anything else is from before a reset
        m.i.forEach(([keys, yaw, pitch], n) => {
          if (m.s + n === player.acked + player.queue.length + 1 && player.queue.length < 240) player.queue.push({ keys, yaw, pitch })
        })
        break
      case 'mouth': sim.grab(id, false); break
      case 'tail': sim.grab(id, true); break
      case 'gulp': sim.gulp(id); break
      case 'lunge': sim.lunge(id); break
      case 'hiss': sim.hiss(id); break
      case 'shout': sim.shout(id, m.n); break
      case 'start':
        if (id !== this.host || this.phase !== 'den') return
        sim.start()
        this.phase = 'night'
        this.sendRoom()
        break
      case 'next':
        if (id !== this.host || this.phase !== 'results') return
        this.nextNight()
        break
      case 'pick':
        if (this.phase === 'night' || !member.owed || !member.offer.includes(m.kind)) return
        member.perks[m.kind] = Math.min(PERKS[m.kind].max, has(member.perks, m.kind) + 1)
        member.owed--
        member.offer = member.owed ? offerFor(member.perks, Math.random) : []
        if (m.kind === 'long' && this.phase === 'den') sim.regrow(id)
        this.sendRoom()
        break
    }
  }

  /** Passes a scrap of speech on to whoever is near enough. Keith only hears hissing, and he's used to that. */
  voice(id: number, packet: Buffer) {
    const from = this.sim.players.get(id)
    if (!from) return
    const out = Buffer.concat([Buffer.from([id]), packet])
    for (const member of this.members.values()) {
      if (member.id === id || member.socket.bufferedAmount > MAX_BACKLOG) continue
      const to = this.sim.players.get(member.id)!
      if (this.phase === 'night' && Math.hypot(to.snake.p[0]! - from.snake.p[0]!, to.snake.p[2]! - from.snake.p[2]!) > HEARING) continue
      member.socket.send(out)
    }
  }

  step() {
    if (!this.members.size) { this.emptyFor += TICK; return }
    if (this.phase === 'results') return
    const { sim } = this
    sim.step()
    if (sim.propsChanged) {
      sim.propsChanged = false
      this.broadcast({ t: 'props', props: sim.propInfo(), rows: sim.allRows() })
    }
    if (sim.tick % SNAPSHOT_EVERY === 0 || sim.ended) this.snapshot()
    if (sim.ended) this.morning()
  }

  private snapshot() {
    const { sim } = this
    const shared = {
      t: 'snap' as const, k: sim.tick, s: sim.snakeRows(), i: sim.movedRows(), g: sim.keithRow(), c: sim.catRow(), o: sim.open,
      l: Math.max(0, Math.round(sim.timeLeft * 10) / 10), w: sim.progress.map((v) => Math.round(v * 100) / 100), f: sim.snacks(), dark: sim.dark, ev: sim.events,
    }
    sim.events = []
    for (const member of this.members.values()) {
      const player = sim.players.get(member.id)!
      this.send(member.id, { ...shared, a: player.acked, m: sim.mine(player) })
    }
  }

  private morning() {
    const { sim } = this
    const out = [...sim.players.values()].filter((p) => p.out).map((p) => p.id)
    const everyone = out.length === sim.players.size, snacks = sim.snacks()
    this.passed = out.length > 0
    const sheds = this.passed ? 1 + (everyone ? 1 : 0) + (snacks >= sim.goal ? 1 : 0) : 0
    for (const id of out) {
      const member = this.members.get(id)!
      member.owed += sheds
      member.offer = offerFor(member.perks, Math.random)
      if (!member.offer.length) member.owed = 0
    }
    this.results = {
      passed: this.passed, night: this.night, out, snacks, goal: sim.goal, sheds, awards: sim.awards(),
      reason: !this.passed ? 'The sun’s up, and every one of you is still indoors.' : everyone ? 'Every last noodle made it out.' : 'Some of you made it. The rest are back under the heat lamp.',
    }
    this.phase = 'results'
    this.sendRoom()
    this.broadcast({ t: 'results', results: this.results })
  }

  private nextNight() {
    if (this.passed) this.night++
    else {
      this.night = 1
      for (const m of this.members.values()) { m.perks = {}; m.owed = 0; m.offer = [] }
    }
    this.seed = randomSeed()
    this.sim.dispose()
    this.sim = new Sim(this.seed, this.night)
    for (const m of this.members.values()) this.sim.addPlayer(m.id, m.perks)
    this.phase = 'den'
    this.sendRoom()
  }

  private room(): RoomInfo {
    return {
      code: this.code, phase: this.phase, night: this.night, seed: this.seed, host: this.host, tasks: this.sim.tasks, plates: this.sim.plates, goal: this.sim.goal,
      players: [...this.members.values()].map(({ id, name, skin, perks, owed, offer }) => ({ id, name, skin, perks, owed, offer })),
    }
  }

  private sendRoom() { this.broadcast({ t: 'room', room: this.room() }) }

  private broadcast(message: ServerMessage) {
    const text = JSON.stringify(message)
    for (const member of this.members.values()) member.socket.send(text)
  }

  private send(id: number, message: ServerMessage) {
    const socket = this.members.get(id)?.socket
    if (!socket || (message.t === 'snap' && socket.bufferedAmount > MAX_BACKLOG)) return
    socket.send(JSON.stringify(message))
  }
}

const randomSeed = () => Math.floor(Math.random() * 0xffffffff)
