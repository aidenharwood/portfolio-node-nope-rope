import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Navigation } from '../src/server/navigation.ts'
import { inRect, makeHouse } from '../src/shared/house.ts'

test('every house is laid out sensibly, and Keith can get round it', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const night = 1 + (seed % 4), house = makeHouse(seed, night), nav = new Navigation(house)
    assert.ok(house.gates.length < 31, 'gates have to fit in one number')
    assert.equal(house.doors.length, house.rooms.length - 1)
    for (const room of house.rooms) {
      const cx = (room.x0 + room.x1) / 2, cz = (room.z0 + room.z1) / 2
      const path = nav.path(1.5, 1.1, cx, cz), [x, z] = path.at(-1)!
      assert.ok(inRect(room, x, z) && Math.hypot(x - cx, z - cz) < 1.6, `seed ${seed}: can't walk to the ${room.kind}`)
      for (const s of room.spots) assert.ok(inRect(room, s.x, s.z), `seed ${seed}: a spot outside the ${room.kind}`)
    }
    for (const t of house.tanks) {
      const path = nav.path(1.5, 1.1, t.glass[0] + 0.7, t.glass[2]), [x, z] = path.at(-1)!
      assert.ok(Math.hypot(x - t.glass[0], z - t.glass[2]) < 1.3, 'he has to reach every tank')
    }
  }
})

test('the same seed gives the same house', () => {
  assert.deepEqual(makeHouse(7, 3).parts, makeHouse(7, 3).parts)
  assert.notDeepEqual(makeHouse(7, 3).parts, makeHouse(8, 3).parts)
})
