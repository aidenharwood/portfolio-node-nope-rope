import type { Player, Sim } from '../src/server/sim.ts'
import { KEY } from '../src/shared/snake.ts'

/** Level, once the camera's usual tilt is taken off */
export const LEVEL = -0.24

/** Runs a sim with one snake holding the same keys and look */
export function hold(sim: Sim, p: Player, keys: number, yaw: number, pitch: number, seconds: number, each?: () => boolean | void): boolean {
  for (let i = 0; i < seconds * 60; i++) {
    p.queue.push({ keys, yaw, pitch })
    sim.step()
    if (each?.()) return true
  }
  return false
}

export const yawTo = (p: Player, x: number, z: number) => Math.atan2(-(x - p.snake.p[0]!), -(z - p.snake.p[2]!))

/** Slithers through a list of places */
export function crawl(sim: Sim, p: Player, places: [number, number][], keys = KEY.forward as number, limit = 12, near = 0.25): boolean {
  for (const [x, z] of places) {
    let left = limit * 60
    while (Math.hypot(x - p.snake.p[0]!, z - p.snake.p[2]!) > near) {
      if (left-- < 0) return false
      p.queue.push({ keys, yaw: yawTo(p, x, z), pitch: LEVEL })
      sim.step()
    }
  }
  return true
}

/** Lays a snake out straight, head at one place and tail towards another */
export function lay(p: Player, x: number, y: number, z: number, dx: number, dz: number) {
  const s = p.snake
  for (let i = 0; i < s.n; i++) { s.p[i * 3] = x + dx * i * 0.1; s.p[i * 3 + 1] = y + 0.056; s.p[i * 3 + 2] = z + dz * i * 0.1 }
  s.v.fill(0)
}
