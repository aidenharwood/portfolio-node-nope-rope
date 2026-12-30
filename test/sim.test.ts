import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Sim, type Player } from '../src/server/sim.ts'
import { FRONT, HALL, type Vec } from '../src/shared/house.ts'
import { FREE, HELD, LIMP, type GameEvent } from '../src/shared/protocol.ts'
import { KEY } from '../src/shared/snake.ts'
import { LEVEL, crawl, hold, lay, yawTo } from './helpers.ts'

const log = (sim: Sim) => { const all: GameEvent[] = []; return () => { all.push(...sim.events); sim.events = []; return all } }
/** A night with Keith glued to his chair */
function quiet(night = 1, crew = 1): { sim: Sim; crew: Player[] } {
  const sim = new Sim(11, night), all = Array.from({ length: crew }, (_, i) => sim.addPlayer(i, {}))
  sim.start()
  sim.keeper!.step = () => {}
  if (sim.cat) sim.cat.step = () => {}
  return { sim, crew: all }
}
const letOut = (sim: Sim) => { sim.open |= 0b111111; (sim as unknown as { gates: unknown[] }).gates = (sim as unknown as { gates: { x: number }[] }).gates.filter((g) => g.x > -4) }

test('one snake can do a whole first night: out of the tank, under the door, pull the bolt, away', () => {
  const { sim, crew: [p] } = quiet()
  const tank = sim.house.tanks[0]!, bolt = sim.tasks.indexOf('bolt')
  assert.ok(hold(sim, p!, KEY.forward, -Math.PI / 2, LEVEL, 6, () => (sim.open & 1) === 1), 'the glass should give')
  assert.ok(crawl(sim, p!, [[tank.x1 + 0.9, tank.z1 - 0.5], [-1.2, HALL / 2], [0.8, HALL / 2], [sim.house.length - 1, HALL / 2]]), `stuck at ${p!.snake.p.slice(0, 3)}`)
  const [bx, , bz] = sim.house.bolt
  crawl(sim, p!, [[bx, bz]], KEY.forward, 4, 0.16)
  sim.grab(p!.id, false)
  assert.ok(p!.mouth, 'should have the bolt')
  assert.ok(hold(sim, p!, KEY.back, yawTo(p!, bx, bz), LEVEL, 6, () => sim.progress[bolt] === 1), `the bolt got to ${sim.progress}`)
  // Then the key: pick it up off the mat and rear up to the lock with it
  sim.things.forEach((t) => { if (t.kind === 'key') t.body.setTranslation({ x: sim.house.length - 2.4, y: 0.12, z: HALL / 2 }, true) })
  crawl(sim, p!, [[sim.house.length - 4, HALL / 2], [sim.house.length - 2.4, HALL / 2]], KEY.forward, 6, 0.3)
  sim.grab(p!.id, false)
  assert.equal(sim.things.get(p!.mouth?.[1] ?? -1)?.kind, 'key', 'should have the key')
  const [lx, , lz] = sim.house.lock
  crawl(sim, p!, [[lx - 0.45, lz]], KEY.forward, 6, 0.15)
  assert.ok(hold(sim, p!, KEY.forward, yawTo(p!, lx, lz), 1.1, 5, () => (sim.open >> FRONT & 1) === 1), 'the key should reach the lock')
  assert.ok(crawl(sim, p!, [[sim.house.length + 1, HALL / 2 - 0.1], [sim.house.length + 5.4, HALL / 2]]))
  hold(sim, p!, 0, 0, LEVEL, 2)
  assert.ok(p!.out && sim.ended)
  sim.dispose()
})

test('a crew has to pull the bolt together, and a tail counts as a rope', () => {
  const { sim, crew } = quiet(1, 2)
  const [a, b] = crew as [Player, Player]
  const [bx, by, bz] = sim.house.bolt
  lay(a, bx - 0.1, by - 0.05, bz, -1, 0)
  lay(b, bx - 2.3, 0, bz, -1, 0)
  letOut(sim)
  hold(sim, a, 0, 0, LEVEL, 0.1)
  sim.grab(a.id, false)
  hold(sim, a, KEY.back, Math.PI / -2, LEVEL, 4)
  const bolt = sim.tasks.indexOf('bolt')
  assert.ok(sim.progress[bolt]! > 0 && sim.progress[bolt]! < 0.6, 'one is not enough')
  b.mouth = [3, a.id, a.snake.n - 1, 0, 0]
  for (let i = 0; i < 60 * 5 && sim.progress[bolt]! < 1; i++) { for (const p of [a, b]) p.queue.push({ keys: KEY.back, yaw: -Math.PI / 2, pitch: LEVEL }); sim.step() }
  assert.equal(sim.progress[bolt], 1)
  sim.dispose()
})

test('two snakes touching join the wires, and neither enjoys it', () => {
  const { sim, crew } = quiet(3, 2)
  const [a, b] = crew as [Player, Player], [p0, p1] = sim.plates as [Vec, Vec], i = sim.tasks.indexOf('wires')
  letOut(sim)
  lay(a, p0[0], 0, p0[2], -1, 0)
  hold(sim, a, KEY.stiff, 0, LEVEL, 1.5)
  assert.equal(sim.progress[i], 0, 'one snake is too short')
  lay(b, p1[0], 0, p1[2] - 0.1, 1, 0)
  const events = log(sim)
  for (let n = 0; n < 60; n++) { sim.step(); events() }
  assert.equal(sim.progress[i], 1)
  assert.ok(sim.dark && a.mode === LIMP && b.mode === LIMP)
  assert.ok(events().some((e) => e.e === 'zap' && e.who.length === 2))
  sim.dispose()
})

test('the wires work for any size of crew, once everyone has settled down', () => {
  for (const size of [1, 2, 3, 6]) {
    const { sim, crew } = quiet(3, size), [p0, p1] = sim.plates as [Vec, Vec]
    letOut(sim)
    lay(crew[0]!, p0[0], 0, p0[2], -1, 0)
    if (size > 1) lay(crew[1]!, p1[0], 0, p1[2] - 0.1, 1, 0)
    // Lying next to each other for a while first
    const wires = sim.plates
    sim.plates = [[0, -9, 0], [0, -9, 0]]
    for (let i = 0; i < 90; i++) sim.step()
    sim.plates = wires
    for (let i = 0; i < 60; i++) sim.step()
    assert.ok(sim.dark, `not with ${size}`)
    sim.dispose()
  }
})

test('swallowing takes a thing out of the world, coughing puts it back, and getting caught costs you the lot', () => {
  const { sim, crew: [p] } = quiet()
  letOut(sim)
  lay(p!, 2, 0, HALL / 2, -1, 0)
  const egg = sim.add('egg', 2.14, 0.06, HALL / 2)
  hold(sim, p!, 0, -Math.PI / 2, LEVEL, 0.1)
  sim.grab(p!.id, false)
  assert.deepEqual(p!.mouth?.slice(0, 2), [2, egg.id])
  sim.gulp(p!.id)
  assert.equal(p!.belly.length, 1)
  assert.ok(!sim.things.has(egg.id))
  hold(sim, p!, 0, 0, LEVEL, 3)
  assert.ok(Math.max(...p!.snake.r) > 0.1, 'there should be a lump')
  sim.gulp(p!.id)
  assert.equal(p!.belly.length, 0)
  p!.belly.push({ kind: 'mouse', at: 5 })
  sim.catch(p!)
  assert.equal(p!.mode, HELD)
  assert.equal(p!.belly.length, 0)
  sim.dispose()
})

test('when a friend leaves, the wires come within reach of whoever is left', () => {
  const { sim } = quiet(2, 2)
  assert.ok(sim.plates[0]![0] - sim.plates[1]![0] > 2.5)
  sim.removePlayer(1)
  assert.ok(sim.plates[0]![0] - sim.plates[1]![0] < 1.6)
  sim.dispose()
})

test('nobody bites through glass', () => {
  const { sim, crew: [p] } = quiet()
  const [gx, gy, gz] = sim.house.tanks[0]!.glass
  lay(p!, gx - 0.12, gy - 0.1, gz, -0.4, 0)
  sim.add('egg', gx + 0.08, gy - 0.05, gz)
  sim.grab(0, false)
  assert.equal(p!.mouth, null)
  sim.dispose()
})

test('hanging on a handle opens the door', () => {
  const { sim, crew: [p] } = quiet()
  letOut(sim)
  const door = sim.house.doors[1]!, [hx, hy, hz] = door.handles[0]!
  sim.house.doors.forEach((d) => assert.ok(d))
  if (sim.open >> door.gate & 1) return
  lay(p!, hx, 0, HALL / 2, 1, 0)
  p!.snake.p.set([hx, hy, hz], 0)
  sim.grab(p!.id, false)
  assert.equal(p!.mouth?.[0], 1)
  assert.ok(hold(sim, p!, 0, 0, LEVEL, 2, () => (sim.open >> door.gate & 1) === 1))
  assert.equal(p!.mouth, null, 'and then lets go of it')
  sim.dispose()
})

function meetKeith(): { sim: Sim; p: Player } {
  const sim = new Sim(5, 1), p = sim.addPlayer(0, {})
  sim.start()
  letOut(sim)
  const k = sim.keeper!
  k.x = 6; k.z = HALL / 2; k.yaw = Math.PI / 2; k.state = 'look'; k.timer = 99
  ;(k as unknown as { lookYaw: number }).lookYaw = Math.PI / 2
  lay(p, 3.6, 0, HALL / 2, -1, 0)
  p.still = 0
  return { sim, p }
}

test('Keith takes a snake that keeps still for a draught excluder', () => {
  const { sim, p } = meetKeith(), events = log(sim)
  const states = new Set<string>()
  hold(sim, p, 0, 0, LEVEL, 14, () => { events(); states.add(sim.keeper!.state) })
  assert.ok(states.has('squint'), `he only did ${[...states]}`)
  assert.ok(events().some((e) => e.e === 'fooled'))
  assert.ok(!events().some((e) => e.e === 'spotted' || e.e === 'caught'))
  sim.dispose()
})

test('and chases one that moves, and boxes it', () => {
  const { sim, p } = meetKeith(), events = log(sim)
  for (let i = 0; i < 60 * 40 && !events().some((e) => e.e === 'boxed'); i++) {
    p.queue.push({ keys: i % 120 < 60 ? KEY.left : KEY.right, yaw: 0, pitch: LEVEL })
    sim.step()
  }
  const seen = events().map((e) => e.e)
  for (const e of ['spotted', 'caught', 'boxed']) assert.ok(seen.includes(e as GameEvent['e']), `never ${e}`)
  assert.equal(p.mode, FREE)
  assert.ok(p.snake.p[0]! < sim.house.tanks[0]!.x1 + 0.1, 'back in the tank')
  assert.equal(sim.open & 1, 0, 'behind glass')
  sim.dispose()
})

test('a snake pulled tight across the hall brings him down, and he drops his catch', () => {
  const sim = new Sim(5, 1), held = sim.addPlayer(0, {}), wire = sim.addPlayer(1, {}), events = log(sim)
  sim.start()
  letOut(sim)
  const k = sim.keeper!
  k.x = 6; k.z = HALL / 2
  lay(held, 6.2, 0, HALL / 2, 1, 0)
  k.target = 0
  ;(k as unknown as { catch: (p: Player) => void }).catch(held)
  lay(wire, 3, 0, 0.12, 0, 1)
  hold(sim, wire, KEY.stiff, 0, LEVEL, 6, () => { events(); return k.state === 'down' })
  assert.equal(k.state, 'down')
  assert.equal(held.mode, FREE)
  assert.equal(wire.stats.trips, 1)
  sim.dispose()
})

test('nobody ends up inside the walls after a minute of thrashing about', () => {
  const sim = new Sim(23, 3), all = Array.from({ length: 6 }, (_, i) => sim.addPlayer(i, { long: i % 3 }))
  sim.start()
  letOut(sim)
  const began = performance.now()
  for (let i = 0; i < 60 * 60; i++) {
    for (const p of all) {
      p.queue.push({ keys: [1, 1, 17, 1, 2, 32, 9][(i / 40 + p.id | 0) % 7]!, yaw: Math.sin(i / 97 + p.id) * 4, pitch: Math.sin(i / 61 + p.id * 2) * 1.2 - 0.1 })
      if ((i + p.id * 7) % 50 === 0) sim.grab(p.id, i % 100 === 0)
      if ((i + p.id * 13) % 90 === 0) sim.lunge(p.id)
      if ((i + p.id * 31) % 130 === 0) sim.gulp(p.id)
    }
    sim.step()
    sim.events = []
  }
  const perTick = (performance.now() - began) / 3600
  for (const p of all) for (let i = 0; i < p.snake.n; i++) {
    const [x, y, z] = p.snake.p.slice(i * 3, i * 3 + 3) as unknown as Vec
    assert.ok(Number.isFinite(x + y + z) && y > 0 && y < 2.7, `snake ${p.id} joint ${i} at ${x},${y},${z}`)
  }
  assert.ok(perTick < 4, `a full house takes ${perTick.toFixed(2)} ms a step`)
  console.log(`a full house takes ${perTick.toFixed(2)} ms a step`)
  sim.dispose()
})
