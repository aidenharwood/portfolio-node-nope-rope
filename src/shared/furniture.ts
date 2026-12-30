/** Everything in a room, built from boxes, posts and balls. What you see is what you bump into. */
export interface Part {
  s: 'box' | 'post' | 'ball'
  /** Middle */
  x: number; y: number; z: number
  /** Full sizes. A post is as thick as w and d and runs along its axis. */
  w: number; h: number; d: number
  axis?: 'x' | 'y' | 'z'
  c: string
  solid?: boolean
  climb?: boolean
  /** Lit from inside */
  glow?: boolean
  glass?: boolean
  soft?: number
}
/** Somewhere to put things. `hard` is how awkward it is to get to, 0 to 3, and 4 is only for show. */
export interface Spot { x: number; y: number; z: number; hard: number }
export interface Lamp { x: number; y: number; z: number; c: string; power: number; flicker?: boolean }

type Turn = 0 | 1 | 2 | 3
type Map3 = (x: number, z: number) => [number, number]

/** Puts furniture into a room. Pieces are drawn facing +z about their own middle. */
export class Fitter {
  readonly parts: Part[] = []
  readonly spots: Spot[] = []
  readonly lamps: Lamp[] = []
  private readonly toWorld: Map3
  private ox = 0
  private oz = 0
  private turn: Turn = 0

  constructor(toWorld: Map3) { this.toWorld = toWorld }

  at(x: number, z: number, turn: Turn, fit: (f: Fitter) => void): this {
    this.ox = x; this.oz = z; this.turn = turn
    fit(this)
    this.ox = this.oz = 0; this.turn = 0
    return this
  }

  point(x: number, z: number): [number, number] {
    const [a, b] = this.turn === 0 ? [x, z] : this.turn === 1 ? [z, -x] : this.turn === 2 ? [-x, -z] : [-z, x]
    return this.toWorld(this.ox + a, this.oz + b)
  }

  private put(p: Part) {
    const [x, z] = this.point(p.x, p.z)
    const odd = this.turn % 2 === 1
    const axis = odd && p.axis === 'x' ? 'z' : odd && p.axis === 'z' ? 'x' : p.axis
    this.parts.push({ ...p, x, z, w: odd ? p.d : p.w, d: odd ? p.w : p.d, ...(axis ? { axis } : {}) })
  }

  /** Solid: from its middle in x and z, and its bottom in y */
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: string, extra: Partial<Part> = {}): this {
    this.put({ s: 'box', x, y: y + h / 2, z, w, h, d, c, solid: true, ...extra })
    return this
  }
  /** Only to look at */
  bit(x: number, y: number, z: number, w: number, h: number, d: number, c: string, extra: Partial<Part> = {}): this {
    this.put({ s: 'box', x, y, z, w, h, d, c, ...extra })
    return this
  }
  post(x: number, y: number, z: number, thick: number, long: number, c: string, axis: 'x' | 'y' | 'z' = 'y', extra: Partial<Part> = {}): this {
    this.put({ s: 'post', x, y, z, w: thick, h: long, d: thick, axis, c, ...extra })
    return this
  }
  ball(x: number, y: number, z: number, size: number, c: string, extra: Partial<Part> = {}): this {
    this.put({ s: 'ball', x, y, z, w: size, h: size, d: size, c, ...extra })
    return this
  }
  spot(x: number, y: number, z: number, hard = 0): this {
    const [wx, wz] = this.point(x, z)
    this.spots.push({ x: wx, y, z: wz, hard })
    return this
  }
  lamp(x: number, y: number, z: number, c: string, power: number, flicker = false): this {
    const [wx, wz] = this.point(x, z)
    this.lamps.push({ x: wx, y, z: wz, c, power, ...(flicker ? { flicker } : {}) })
    return this
  }
}

const WOOD = '#8a5a34', DARK = '#4a2f22', PALE = '#d9b98a', STEEL = '#b9c3c4', WHITE = '#ece9dc'

const legs = (f: Fitter, w: number, d: number, h: number, c: string) => {
  for (const x of [-w / 2 + 0.05, w / 2 - 0.05]) for (const z of [-d / 2 + 0.05, d / 2 - 0.05]) f.box(x, 0, z, 0.06, h, 0.06, c)
}

export const sofa = (c: string, trim: string) => (f: Fitter) => {
  f.box(0, 0.12, 0, 1.8, 0.3, 0.8, c, { soft: 0.09 }).box(0, 0.36, -0.3, 1.8, 0.44, 0.24, c, { soft: 0.09 })
  for (const s of [-1, 1]) {
    f.box(s * 0.82, 0.12, 0.02, 0.2, 0.46, 0.82, trim, { soft: 0.08 })
    f.bit(s * 0.36, 0.45, 0.08, 0.68, 0.1, 0.56, trim, { soft: 0.05 })
    for (const z of [-0.32, 0.32]) f.post(s * 0.8, 0.06, z, 0.05, 0.12, DARK)
  }
  f.spot(-0.4, 0.55, 0.1).spot(0.4, 0.55, 0.1)
}

export const armchair = (c: string, trim: string) => (f: Fitter) => {
  f.box(0, 0.1, 0, 0.8, 0.32, 0.75, c, { soft: 0.09 }).box(0, 0.36, -0.28, 0.8, 0.62, 0.22, c, { soft: 0.1 })
  for (const s of [-1, 1]) f.box(s * 0.36, 0.1, 0.02, 0.18, 0.5, 0.76, trim, { soft: 0.08 })
}

export const table = (w: number, d: number, h: number, top: string, leg: string) => (f: Fitter) => {
  f.box(0, h - 0.06, 0, w, 0.06, d, top)
  legs(f, w - 0.1, d - 0.1, h - 0.06, leg)
  for (const x of [-w / 3, 0, w / 3]) f.spot(x, h, (x ? 1 : -1) * d * 0.15, h > 0.6 ? 1 : 0)
}

export const chair = (c: string) => (f: Fitter) => {
  f.box(0, 0.42, 0, 0.42, 0.06, 0.42, c)
  legs(f, 0.42, 0.42, 0.42, c)
  f.box(0, 0.62, -0.18, 0.42, 0.34, 0.06, c)
  for (const x of [-0.17, 0.17]) f.bit(x, 0.56, -0.18, 0.05, 0.2, 0.05, c)
}

export const telly = (f: Fitter) => {
  f.box(0, 0.08, 0, 1.5, 0.4, 0.42, WOOD)
  f.bit(0, 0.28, 0.215, 1.4, 0.3, 0.02, DARK).post(0, 0.3, 0.23, 0.03, 0.12, PALE, 'x')
  f.box(0, 0.48, -0.02, 0.86, 0.62, 0.36, '#5b4636', { soft: 0.05 })
  f.bit(-0.07, 0.8, 0.165, 0.64, 0.48, 0.03, '#9fd4ff', { glow: true, soft: 0.05 })
  for (const y of [0.72, 0.84, 0.96]) f.post(0.34, y, 0.17, 0.06, 0.03, PALE, 'z')
  f.post(-0.12, 1.24, -0.02, 0.012, 0.36, STEEL).post(0.12, 1.24, -0.02, 0.012, 0.36, STEEL)
  f.lamp(0, 0.9, 0.7, '#8fc4ff', 2.6, true)
  f.spot(-0.6, 0.48, 0).spot(0.6, 0.48, 0).spot(0.2, 1.1, 0, 2)
}

const SPINES = ['#d7553a', '#e8b23c', '#3f7f6b', '#345a8a', '#a7487a', '#e2d6b8', '#6e4a8c']
export const bookshelf = (h: number, c: string) => (f: Fitter) => {
  const w = 1.1, d = 0.34
  for (const s of [-1, 1]) f.box(s * (w / 2 - 0.03), 0, 0, 0.06, h, d, c, { climb: true })
  f.box(0, 0, -d / 2 + 0.03, w, h, 0.06, c)
  const shelves = Math.round(h / 0.42)
  for (let i = 0; i <= shelves; i++) {
    const y = i * (h - 0.06) / shelves
    f.box(0, y, 0, w, 0.06, d, c)
    if (i === shelves) { f.spot(-0.25, h, 0, 3).spot(0.25, h, 0, 3); break }
    // Books down one side, room to slither past on the other
    const side = i % 2 ? 1 : -1
    for (let k = 0; k < 6; k++) {
      const tall = 0.2 + ((k * 7 + i * 5) % 5) * 0.02
      f.bit(side * (0.44 - k * 0.055), y + 0.06 + tall / 2, -0.03, 0.048, tall, 0.2, SPINES[(k + i * 2) % 7]!, { soft: 0.005 })
    }
    f.spot(-side * 0.25, y + 0.06, 0.02, i > 2 ? 2 : i > 0 ? 1 : 0)
  }
}

export const fridge = (f: Fitter) => {
  f.box(0, 0.05, 0, 0.7, 1.65, 0.66, '#e88f7a', { soft: 0.07 })
  f.bit(0, 1.18, 0.335, 0.66, 0.015, 0.01, '#b86552').post(0.26, 1.35, 0.37, 0.03, 0.2, STEEL).post(0.26, 0.9, 0.37, 0.03, 0.34, STEEL)
  for (const [x, y, c] of [[-0.15, 1.4, '#c8f04a'], [-0.02, 1.32, '#8a5cff'], [-0.2, 0.95, '#ffd23f']] as const) f.bit(x, y, 0.34, 0.07, 0.07, 0.02, c)
  f.spot(0, 1.7, 0, 3).spot(-0.15, 1.7, 0.1, 3)
}

export const worktop = (w: number, c: string, top: string, kind: 'sink' | 'hob' | 'plain') => (f: Fitter) => {
  f.box(0, 0.1, -0.02, w, 0.74, 0.56, c).box(0, 0.84, 0, w, 0.06, 0.62, top)
  const doors = Math.max(1, Math.round(w / 0.5))
  for (let i = 0; i < doors; i++) {
    const x = (i + 0.5) * w / doors - w / 2
    f.bit(x, 0.48, 0.265, w / doors - 0.04, 0.62, 0.02, c, { soft: 0.01 }).post(x + w / doors / 2 - 0.08, 0.66, 0.29, 0.02, 0.12, STEEL)
  }
  if (kind === 'sink') {
    f.bit(0, 0.902, 0.02, 0.5, 0.012, 0.38, STEEL).bit(0, 0.906, 0.02, 0.42, 0.01, 0.3, '#7d8b8e')
    f.post(0, 1.02, -0.2, 0.035, 0.24, STEEL).post(0, 1.13, -0.12, 0.03, 0.18, STEEL, 'z')
  }
  if (kind === 'hob') for (const x of [-0.15, 0.15]) for (const z of [-0.12, 0.14]) f.post(x, 0.908, z, 0.2, 0.012, '#2c2c30').post(x, 0.914, z, 0.13, 0.01, '#8e3a2c')
  if (kind !== 'sink') f.spot(-w / 4, 0.9, 0, 1)
  f.spot(w / 3, 0.9, 0.08, 1)
}

export const cupboard = (w: number, c: string) => (f: Fitter) => {
  f.box(0, 1.45, 0, w, 0.62, 0.34, c).bit(0, 1.76, 0.175, 0.012, 0.56, 0.01, '#4c7a6c')
  f.spot(0, 2.07, 0, 4)
}

export const bin = (f: Fitter) => { f.box(0, 0, 0, 0.3, 0.46, 0.3, STEEL, { s: 'post', axis: 'y' }).ball(0, 0.47, 0, 0.26, '#8d999b') }

export const bed = (c: string, throwOver: string) => (f: Fitter) => {
  f.box(0, 0.2, 0, 1.5, 0.24, 2, DARK).box(0, 0.42, 0.02, 1.44, 0.18, 1.94, WHITE, { soft: 0.07 })
  f.bit(0, 0.55, 0.35, 1.54, 0.14, 1.32, c, { soft: 0.06 }).bit(0, 0.63, 0.75, 1.5, 0.03, 0.4, throwOver, { soft: 0.012 })
  for (const x of [-0.36, 0.36]) f.bit(x, 0.66, -0.72, 0.6, 0.14, 0.36, '#f7f2e6', { soft: 0.06 })
  f.box(0, 0.2, -1.0, 1.56, 0.85, 0.07, WOOD)
  for (const x of [-0.7, 0.7]) for (const z of [-0.95, 0.95]) f.box(x, 0, z, 0.08, 0.2, 0.08, DARK)
  f.spot(0.4, 0.62, 0.3).spot(-0.4, 0.62, 0.1)
}

export const bedside = (f: Fitter) => {
  f.box(0, 0, 0, 0.42, 0.5, 0.38, WOOD).bit(0, 0.34, 0.195, 0.36, 0.16, 0.02, PALE).ball(0, 0.34, 0.215, 0.035, DARK)
  f.post(-0.08, 0.6, -0.05, 0.05, 0.2, PALE).bit(-0.08, 0.76, -0.05, 0.2, 0.18, 0.2, '#ffcf8a', { glow: true, soft: 0.04 })
  f.lamp(-0.08, 1, 0.12, '#ffb866', 3)
  f.spot(0.12, 0.5, 0.08)
}

export const wardrobe = (c: string) => (f: Fitter) => {
  f.box(0, 0.08, 0, 1.2, 1.9, 0.56, c).bit(0, 1.03, 0.285, 0.012, 1.8, 0.01, DARK)
  for (const s of [-1, 1]) f.post(s * 0.07, 1.05, 0.3, 0.025, 0.2, PALE).box(s * 0.5, 0, 0.18, 0.08, 0.08, 0.08, DARK)
  f.spot(0.3, 1.98, 0, 4).spot(-0.3, 1.98, 0, 4)
}

export const curtains = (c: string) => (f: Fitter) => {
  f.box(0, 2.24, 0, 2, 0.06, 0.06, DARK)
  for (const s of [-1, 1]) {
    f.box(s * 0.82, 0.1, 0, 0.32, 2.12, 0.1, c, { climb: true, soft: 0.04 })
    for (let i = 0; i < 4; i++) f.post(s * (0.7 + i * 0.08), 1.16, 0.05, 0.05, 2.1, c)
  }
}

export const bath = (f: Fitter) => {
  const c = '#8fa05a'
  f.box(0, 0.05, 0.36, 1.6, 0.52, 0.08, c).box(0, 0.05, -0.36, 1.6, 0.52, 0.08, c)
  for (const s of [-1, 1]) f.box(s * 0.77, 0.05, 0, 0.08, 0.52, 0.7, c)
  f.box(0, 0.05, 0, 1.5, 0.1, 0.7, c)
  f.bit(0, 0.4, 0, 1.46, 0.02, 0.64, '#bfe8ee', { glass: true })
  f.post(-0.68, 0.72, 0, 0.04, 0.26, STEEL).post(-0.6, 0.83, 0, 0.035, 0.18, STEEL, 'x')
  f.spot(0.5, 0.15, 0, 1)
}

export const loo = (f: Fitter) => {
  const c = '#9bab66'
  f.box(0, 0, 0.05, 0.28, 0.36, 0.4, c, { soft: 0.08 }).box(0, 0.36, 0.05, 0.4, 0.06, 0.48, '#e9e2c8', { soft: 0.025 })
  f.box(0, 0.36, -0.25, 0.42, 0.42, 0.18, c, { soft: 0.04 }).post(0.12, 0.79, -0.25, 0.05, 0.03, STEEL)
  f.spot(0, 0.78, -0.25, 1)
}

export const basin = (f: Fitter) => {
  const c = '#9bab66'
  f.box(0, 0, -0.08, 0.2, 0.7, 0.2, c, { soft: 0.05 }).box(0, 0.7, 0, 0.58, 0.14, 0.44, c, { soft: 0.05 })
  f.bit(0, 0.845, 0.03, 0.4, 0.012, 0.26, '#c9d39d').post(0, 0.92, -0.16, 0.03, 0.14, STEEL)
  f.bit(0, 1.45, -0.21, 0.5, 0.66, 0.03, '#cfe6ea', { soft: 0.02 })
  f.spot(0.21, 0.84, 0.02, 1)
}

/** A rail to hang from, with a towel to climb */
export const towelRail = (c: string) => (f: Fitter) => {
  f.box(0, 1.05, 0.06, 0.8, 0.05, 0.05, STEEL).box(0.1, 0.3, 0.06, 0.4, 0.78, 0.07, c, { climb: true, soft: 0.02 })
}

export const desk = (f: Fitter) => {
  f.box(0, 0.7, 0, 1.4, 0.06, 0.65, WOOD).box(-0.5, 0, 0, 0.36, 0.7, 0.56, WOOD).box(0.66, 0, 0, 0.06, 0.7, 0.6, WOOD)
  for (const y of [0.15, 0.37, 0.58]) f.bit(-0.5, y, 0.29, 0.32, 0.18, 0.02, PALE).ball(-0.5, y, 0.31, 0.03, DARK)
  f.box(0.1, 0.76, -0.12, 0.46, 0.4, 0.34, '#d8cfb4', { soft: 0.03 }).bit(0.1, 0.98, 0.055, 0.36, 0.28, 0.02, '#8cf0a0', { glow: true })
  f.bit(0.1, 0.775, 0.2, 0.42, 0.03, 0.14, '#c9bf9f')
  f.lamp(0.1, 1.05, 0.5, '#8cf0a0', 1.6)
  f.spot(-0.5, 0.76, 0.1, 1).spot(0.55, 0.76, 0, 1)
}

export const filing = (f: Fitter) => {
  f.box(0, 0, 0, 0.46, 1.3, 0.56, '#64786e')
  for (const y of [0.22, 0.64, 1.06]) f.bit(0, y, 0.285, 0.4, 0.38, 0.02, '#72887d').post(0, y + 0.08, 0.31, 0.02, 0.16, STEEL, 'x')
  f.spot(0, 1.3, 0, 2)
}

export const washer = (c: string) => (f: Fitter) => {
  f.box(0, 0, 0, 0.6, 0.86, 0.58, WHITE, { soft: 0.03 }).post(0, 0.42, 0.3, 0.38, 0.03, '#5d6b75', 'z').post(0, 0.42, 0.31, 0.29, 0.03, c, 'z')
  f.bit(0, 0.77, 0.295, 0.52, 0.1, 0.02, '#c8cfd2').post(0.18, 0.77, 0.31, 0.06, 0.03, DARK, 'z')
  f.spot(0, 0.86, 0, 1)
}

export const ironing = (c: string) => (f: Fitter) => {
  f.box(0, 0.86, 0, 1.4, 0.06, 0.36, c, { soft: 0.025 })
  for (const s of [-1, 1]) f.box(s * 0.32, 0, s * 0.08, 0.06, 0.86, 0.06, STEEL)
  f.spot(-0.4, 0.92, 0, 2).spot(0.35, 0.92, 0, 2)
}

export const plant = (f: Fitter) => {
  f.box(0, 0, 0, 0.34, 0.34, 0.34, '#c96a45', { s: 'post', axis: 'y' }).box(0, 0.34, 0, 0.07, 0.95, 0.07, '#5f4a2c', { climb: true })
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, h = 0.75 + i * 0.075, r = 0.3 - i * 0.012
    f.ball(Math.cos(a) * r * 0.7, h, Math.sin(a) * r * 0.7, r, i % 2 ? '#3f8a4a' : '#59a84f')
  }
}

export const floorLamp = (c: string) => (f: Fitter) => {
  f.post(0, 0.02, 0, 0.32, 0.04, DARK).box(0, 0, 0, 0.06, 1.45, 0.06, DARK, { climb: true })
  f.bit(0, 1.58, 0, 0.38, 0.3, 0.38, c, { glow: true, soft: 0.08 })
  f.lamp(0, 1.6, 0.32, '#ffb35c', 5)
}

export const rug = (w: number, d: number, a: string, b: string) => (f: Fitter) => {
  f.bit(0, 0.008, 0, w, 0.014, d, a, { soft: 0.006 }).bit(0, 0.012, 0, w - 0.24, 0.014, d - 0.24, b, { soft: 0.006 }).bit(0, 0.016, 0, w - 0.5, 0.014, d - 0.5, a, { soft: 0.006 })
}

export const freezer = (f: Fitter) => {
  f.box(0, 0.04, 0, 0.9, 0.8, 0.6, WHITE, { soft: 0.04 }).bit(0, 0.72, 0.31, 0.88, 0.02, 0.01, '#9aa5a5')
  f.bit(0, 0.45, 0.305, 0.4, 0.2, 0.01, '#8a5cff').bit(0, 0.45, 0.312, 0.3, 0.05, 0.01, WHITE)
  f.spot(-0.25, 0.84, 0, 1).spot(0.25, 0.84, 0, 1)
}

export const beanbag = (c: string) => (f: Fitter) => { f.box(0, 0, 0, 0.8, 0.34, 0.8, c, { soft: 0.17 }).bit(0, 0.4, -0.1, 0.56, 0.24, 0.5, c, { soft: 0.12 }) }

export const wallShelf = (w: number, y: number, c: string) => (f: Fitter) => {
  f.box(0, y, 0, w, 0.06, 0.26, c)
  for (const s of [-1, 1]) f.bit(s * (w / 2 - 0.12), y - 0.06, -0.06, 0.03, 0.12, 0.14, DARK)
  f.spot(-w / 4, y + 0.06, 0, 2).spot(w / 4, y + 0.06, 0, 2)
}

export const hallTable = (f: Fitter) => {
  f.box(0, 0.68, 0, 0.8, 0.06, 0.3, WOOD)
  legs(f, 0.76, 0.28, 0.68, WOOD)
  f.box(0, 0.2, 0, 0.7, 0.06, 0.24, WOOD)
  f.spot(-0.24, 0.74, 0).spot(0.05, 0.74, 0).spot(0.2, 0.26, 0)
}

export const coatStand = (f: Fitter) => {
  f.post(0, 0.02, 0, 0.4, 0.04, DARK).box(0, 0, 0, 0.07, 1.8, 0.07, DARK, { climb: true })
  for (let i = 0; i < 4; i++) { const a = i * 1.571; f.ball(Math.cos(a) * 0.12, 1.72, Math.sin(a) * 0.12, 0.07, DARK) }
  f.bit(0.12, 1.3, 0.05, 0.26, 0.8, 0.2, '#7a4a8c', { soft: 0.09 }).bit(-0.12, 1.42, -0.03, 0.2, 0.6, 0.2, '#c8973c', { soft: 0.08 })
}

/** Six tanks in two rows, against a wall, fronts facing +z. The glass is separate. */
export const TANK = { w: 1.5, d: 0.6, h: 0.52, floors: [0.3, 1.0] as const, wall: 0.06 }
export const tanks = (f: Fitter) => {
  const { w, d, h, wall } = TANK, long = w * 3 + wall
  for (const [row, y] of TANK.floors.entries()) {
    f.box(0, y - wall, 0, long, wall, d + 0.08, '#6b4a34').box(0, y + h, 0, long, wall, d + 0.08, '#6b4a34')
    f.box(0, y, -d / 2 - 0.02, long, h, wall, row ? '#4c7a4a' : '#7a6a42')
    for (let i = 0; i <= 3; i++) f.box((i - 1.5) * w, y, 0, wall, h, d, '#7d583d')
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * w, warm = (i + row) % 3
      f.bit(x, y + 0.006, 0, w - wall, 0.012, d - 0.02, ['#d8b06a', '#7d5b3a', '#b9784a'][warm]!)
      f.bit(x, y + h - 0.02, -0.1, 0.5, 0.03, 0.06, ['#ff7a3d', '#a06bff', '#ff4f3a'][warm]!, { glow: true })
      f.bit(x + 0.5, y + 0.1, -0.19, 0.3, 0.2, 0.18, '#6b5a4a', { soft: 0.07 }).post(x - 0.52, y + 0.025, -0.18, 0.2, 0.05, '#7f8a96').post(x - 0.52, y + 0.052, -0.18, 0.16, 0.01, '#8fd3e8')
      for (let k = 0; k < 3; k++) f.ball(x - 0.2 + k * 0.13, y + 0.1 + (k % 2) * 0.09, -0.24, 0.15, k % 2 ? '#4f9a4a' : '#3a7d48')
      f.lamp(x, y + 0.36, 0.42, ['#ff8a4a', '#b080ff', '#ff6a48'][warm]!, 1.1)
    }
  }
  for (const x of [-2.2, 2.2]) f.box(x, 0, 0, 0.08, 0.24, 0.5, '#2f2a33')
  for (const x of [-2.2, 0, 2.2]) f.box(x, 0.88, 0, 0.08, 0.06, 0.5, '#2f2a33')
}
