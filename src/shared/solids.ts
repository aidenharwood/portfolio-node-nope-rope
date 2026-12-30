/** Middle and half sizes. Everything solid in the house is one of these. */
export interface Box {
  x: number; y: number; z: number
  hx: number; hy: number; hz: number
  /** Rough enough to climb straight up */
  climb?: boolean
}

const CELL = 0.5
const MARGIN = 0.2
const NONE: Box[] = []

/** The house's boxes, sorted into squares so that finding the ones near a point is quick */
export class Solids {
  readonly boxes: readonly Box[]
  private readonly cells = new Map<number, Box[]>()

  constructor(boxes: readonly Box[]) {
    this.boxes = boxes
    for (const b of boxes) {
      for (let cx = Math.floor((b.x - b.hx - MARGIN) / CELL); cx <= Math.floor((b.x + b.hx + MARGIN) / CELL); cx++) {
        for (let cz = Math.floor((b.z - b.hz - MARGIN) / CELL); cz <= Math.floor((b.z + b.hz + MARGIN) / CELL); cz++) {
          const key = cx * 4096 + cz
          const cell = this.cells.get(key)
          if (cell) cell.push(b)
          else this.cells.set(key, [b])
        }
      }
    }
  }

  /** Everything within 20 cm of a point, and some that isn't */
  near(x: number, z: number): readonly Box[] {
    return this.cells.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)) ?? NONE
  }
}
