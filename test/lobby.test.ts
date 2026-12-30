import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { WebSocket } from 'ws'
import { Lobby } from '../src/server/lobby.ts'
import { parseMessage } from '../src/server/messages.ts'
import type { Sim } from '../src/server/sim.ts'
import { pack, unpack } from '../src/shared/codec.ts'
import { cleanCode, isCode, makeCode } from '../src/shared/lobbyCode.ts'
import type { Results, RoomInfo, ServerMessage } from '../src/shared/protocol.ts'
import { lengthOf } from '../src/shared/rules.ts'
import { lay } from './helpers.ts'

class FakeSocket {
  readonly got: ServerMessage[] = []
  readonly voices: Buffer[] = []
  bufferedAmount = 0
  send(data: string | Buffer) { if (typeof data === 'string') this.got.push(JSON.parse(data)); else this.voices.push(data) }
  room(): RoomInfo { return this.last('room').room }
  last<T extends ServerMessage['t']>(t: T) { return this.got.findLast((m) => m.t === t) as Extract<ServerMessage, { t: T }> }
}
const seat = (lobby: Lobby, name: string) => {
  const socket = new FakeSocket()
  return { socket, id: lobby.join(socket as unknown as WebSocket, name, 0) }
}
const simOf = (lobby: Lobby) => (lobby as unknown as { sim: Sim }).sim
const run = (lobby: Lobby, seconds: number) => { for (let i = 0; i < seconds * 60; i++) lobby.step() }
const outside = (lobby: Lobby, id: number) => { const sim = simOf(lobby); lay(sim.players.get(id)!, sim.house.length + 6, 0, 1.1 + id * 0.4, -1, 0) }

test('a crew plays a night, sheds, picks and moves on to a harder one', () => {
  const lobby = new Lobby('BXKT')
  const a = seat(lobby, 'Ann'), b = seat(lobby, 'Bob')
  assert.equal(a.socket.room().host, a.id)
  assert.notEqual(a.socket.room().players[0]!.skin, a.socket.room().players[1]!.skin)
  lobby.handle(b.id, { t: 'start' })
  assert.equal(a.socket.room().phase, 'den', 'only whoever is in charge can start')
  lobby.handle(a.id, { t: 'start' })
  assert.equal(b.socket.room().phase, 'night')

  outside(lobby, a.id); outside(lobby, b.id)
  run(lobby, 2)
  const results: Results = a.socket.last('results').results
  assert.ok(results.passed)
  assert.deepEqual(results.out, [a.id, b.id])
  assert.equal(results.sheds, 2, 'one for getting out and one for nobody being left')

  const me = () => a.socket.room().players.find((p) => p.id === a.id)!
  assert.equal(me().owed, 2)
  const first = me().offer[0]!
  assert.equal(me().offer.length, 3)
  lobby.handle(a.id, { t: 'pick', kind: first })
  assert.equal(me().perks[first], 1)
  lobby.handle(a.id, { t: 'next' })
  assert.equal(a.socket.room().night, 2)
  assert.equal(a.socket.room().tasks.length, 2)
  assert.equal(me().perks[first], 1, 'kept overnight')
  assert.equal(simOf(lobby).players.get(a.id)!.snake.n, lengthOf(me().perks))

  // Someone turning up now has some catching up to do
  const c = seat(lobby, 'Cat')
  assert.equal(c.socket.room().players.find((p) => p.id === c.id)!.owed, 1)
  lobby.dispose()
})

test('leaving someone behind costs a shed, and leaving everyone behind costs the lot', () => {
  const lobby = new Lobby('BXKT')
  const a = seat(lobby, 'Ann'), b = seat(lobby, 'Bob')
  lobby.handle(a.id, { t: 'start' })
  outside(lobby, a.id)
  run(lobby, 1)
  simOf(lobby).timeLeft = 0.5
  run(lobby, 1)
  assert.equal(a.socket.last('results').results.sheds, 1)
  assert.equal(a.socket.room().players.find((p) => p.id === b.id)!.owed, 0)
  lobby.handle(a.id, { t: 'next' })
  lobby.handle(a.id, { t: 'start' })
  simOf(lobby).timeLeft = 0.5
  run(lobby, 1)
  assert.equal(a.socket.last('results').results.passed, false)
  lobby.handle(a.id, { t: 'next' })
  assert.equal(a.socket.room().night, 1)
  assert.ok(a.socket.room().players.every((p) => !p.owed && !Object.keys(p.perks).length))
  lobby.dispose()
})

test('someone else takes charge when the host leaves, and an empty nest closes', () => {
  const lobby = new Lobby('BXKT')
  const a = seat(lobby, 'Ann'), b = seat(lobby, 'Bob')
  lobby.leave(a.id)
  assert.equal(b.socket.room().host, b.id)
  lobby.leave(b.id)
  run(lobby, 61)
  assert.ok(lobby.finished)
  lobby.dispose()
})

test('speech reaches people nearby and nobody else', () => {
  const lobby = new Lobby('BXKT')
  const a = seat(lobby, 'Ann'), b = seat(lobby, 'Bob'), c = seat(lobby, 'Cat')
  lobby.handle(a.id, { t: 'start' })
  lay(simOf(lobby).players.get(c.id)!, 15, 0, 1, 1, 0)
  lobby.voice(a.id, Buffer.from([120, 1, 2, 3]))
  assert.deepEqual([...b.socket.voices[0]!], [a.id, 120, 1, 2, 3])
  assert.equal(a.socket.voices.length + c.socket.voices.length, 0)
  lobby.dispose()
})

test('nonsense from the network is refused', () => {
  for (const bad of ['', '{', 'null', '[]', '7', '{"t":"nope"}', '{"t":"in","s":1,"i":[[1,null,0]]}', '{"t":"in","s":1,"i":[[1,1e999,0]]}', '{"t":"in","s":0.5,"i":[]}',
    '{"t":"pick","kind":"constructor"}', '{"t":"shout","n":9}', '{"t":"join","code":7}']) assert.equal(parseMessage(bad), null, bad)
  const m = parseMessage(JSON.stringify({ t: 'create', name: '  a\u202e\n very long name indeed  ', skin: -3 }))
  assert.ok(m?.t === 'create' && m.name === 'a very long na' && m.skin === 3)
  const i = parseMessage('{"t":"in","s":1,"i":[[99999,900,9]]}')
  assert.ok(i?.t === 'in' && i.i[0]![0] < 64 && Math.abs(i.i[0]![2]) < 1.6)
})

test('codes survive being pasted, and joints survive being packed', () => {
  for (let i = 0; i < 200; i++) assert.ok(isCode(makeCode()))
  assert.equal(cleanCode('https://games.aidenharwood.uk/nope-rope/#code=bxkt'), 'BXKT')
  assert.equal(cleanCode(' b-x k.t '), 'BXKT')
  assert.deepEqual([...unpack(pack([0, -1.234, 21.5, 0.001]))], [0, -1.234, 21.5, 0.001])
})
