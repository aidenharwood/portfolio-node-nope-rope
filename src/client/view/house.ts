import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Lamp, Part } from '../../shared/furniture.ts'
import { DEPTH, HALL, WALL_HEIGHT, WIDTH, roomAt, type House } from '../../shared/house.ts'
import type { Box } from '../../shared/solids.ts'
import { painted } from './kit.ts'
import { PAPER_WIDTH, materials } from './textures.ts'

export interface HouseView {
  group: THREE.Group
  lamps: Lamp[]
  /** Moves doors and glass towards where they should be */
  update: (open: number, dt: number, time: number, dark: boolean) => void
  setSky: (morning: number) => void
  dispose: () => void
}

const glowing = new THREE.MeshBasicMaterial({ vertexColors: true })
const glass = new THREE.MeshPhongMaterial({ color: '#d5f4ff', transparent: true, opacity: 0.2, shininess: 120, specular: '#ffffff', depthWrite: false })

function shape(p: Part): THREE.BufferGeometry {
  let g: THREE.BufferGeometry
  if (p.s === 'ball') g = new THREE.SphereGeometry(0.5, 14, 10).scale(p.w, p.h, p.d)
  else if (p.s === 'post') {
    // Along its axis, h is the length of anything drawn as a bare post
    g = new THREE.CylinderGeometry(p.w / 2, p.w / 2, p.h, p.w > 0.15 ? 20 : 8)
    if (p.axis === 'x') g.rotateZ(Math.PI / 2)
    if (p.axis === 'z') g.rotateX(Math.PI / 2)
  } else {
    const r = Math.min(p.soft ?? 0.012, p.w / 2.05, p.h / 2.05, p.d / 2.05)
    g = r > 0.004 ? new RoundedBoxGeometry(p.w, p.h, p.d, r > 0.03 ? 3 : 1, r) : new THREE.BoxGeometry(p.w, p.h, p.d)
  }
  if (g.index) g = g.toNonIndexed()
  g.deleteAttribute('uv')
  const c = new THREE.Color(p.c), n = g.getAttribute('position').count, colours = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  return g.translate(p.x, p.y, p.z)
}

const quad = (a: number[], b: number[], c: number[], d: number[], n: number[], u0: number, v0: number, u1: number, v1: number) => {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute([...n, ...n, ...n, ...n, ...n, ...n], 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1], 2))
  return g
}

export function buildHouse(house: House): HouseView {
  const group = new THREE.Group()
  const m = materials()
  const own: THREE.BufferGeometry[] = []
  const add = (g: THREE.BufferGeometry, material: THREE.Material, cast = true, receive = true) => {
    own.push(g)
    const mesh = new THREE.Mesh(g, material)
    mesh.castShadow = cast
    mesh.receiveShadow = receive
    group.add(mesh)
    return mesh
  }

  const plain = house.parts.filter((p) => !p.glow && !p.glass)
  if (plain.length) add(mergeGeometries(plain.map(shape))!, painted)
  const lit = house.parts.filter((p) => p.glow)
  if (lit.length) add(mergeGeometries(lit.map(shape))!, glowing, false, false)
  for (const p of house.parts.filter((q) => q.glass)) add(new THREE.BoxGeometry(p.w, p.h, p.d).translate(p.x, p.y, p.z), glass, false, false)

  // Walls take the paper of whichever room each side faces
  const faces = new Map<THREE.Material, THREE.BufferGeometry[]>()
  const face = (material: THREE.Material, g: THREE.BufferGeometry) => { const list = faces.get(material); if (list) list.push(g); else faces.set(material, [g]) }
  const hedges = house.walls.slice(-3), indoors = house.walls.slice(0, -5)
  for (const b of indoors) {
    const alongX = b.hx > b.hz
    const [c, half] = alongX ? [b.x, b.hx] : [b.z, b.hz]
    const cuts = [c - half, c + half]
    const joins = alongX ? [0, WIDTH, WIDTH * 2, WIDTH * 3] : [-DEPTH, house.rooms[0]!.z0, 0, HALL, house.rooms[0]!.z1, HALL + DEPTH]
    for (const j of joins) if (j > cuts[0]! + 0.01 && j < c + half - 0.01) cuts.push(j)
    cuts.sort((p, q) => p - q)
    const y0 = b.y - b.hy, y1 = b.y + b.hy, v0 = y0 / WALL_HEIGHT, v1 = y1 / WALL_HEIGHT
    for (let i = 0; i + 1 < cuts.length; i++) {
      const p = cuts[i]!, q = cuts[i + 1]!, mid = (p + q) / 2
      for (const s of [-1, 1]) {
        const room = alongX ? roomAt(house, mid, b.z + s * 0.2) : roomAt(house, b.x + s * 0.2, mid)
        const material = room ? m.papers[room.kind] : m.brick
        const u0 = p / PAPER_WIDTH, u1 = q / PAPER_WIDTH
        if (alongX) { const z = b.z + s * b.hz; face(material, s > 0 ? quad([p, y0, z], [q, y0, z], [q, y1, z], [p, y1, z], [0, 0, 1], u0, v0, u1, v1) : quad([q, y0, z], [p, y0, z], [p, y1, z], [q, y1, z], [0, 0, -1], u1, v0, u0, v1)) }
        else { const x = b.x + s * b.hx; face(material, s > 0 ? quad([x, y0, q], [x, y0, p], [x, y1, p], [x, y1, q], [1, 0, 0], u1, v0, u0, v1) : quad([x, y0, p], [x, y0, q], [x, y1, q], [x, y1, p], [-1, 0, 0], u0, v0, u1, v1)) }
      }
    }
    // The ends, seen in doorways and mouse holes
    face(m.trim, new THREE.BoxGeometry(b.hx * 2 - (alongX ? 0 : 0.004), b.hy * 2, b.hz * 2 - (alongX ? 0.004 : 0)).toNonIndexed().translate(b.x, b.y, b.z))
  }
  for (const room of house.rooms) {
    const { x0, z0, x1, z1 } = room, s = 1 / 1.4
    face(m.floors[room.kind], quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], [0, 1, 0], x0 * s, -z1 * s, x1 * s, -z0 * s))
    face(m.ceiling, quad([x0, WALL_HEIGHT, z0], [x1, WALL_HEIGHT, z0], [x1, WALL_HEIGHT, z1], [x0, WALL_HEIGHT, z1], [0, -1, 0], 0, 0, 1, 1))
  }
  for (const [material, list] of faces) add(mergeGeometries(list)!, material, false)

  // The front garden, which is freedom
  const L = house.length
  add(quad([L - 30, -0.01, 40], [L + 40, -0.01, 40], [L + 40, -0.01, -40], [L - 30, -0.01, -40], [0, 1, 0], 0, 0, 40, 46), m.grass, false)
  add(quad([L, 0.004, HALL / 2 + 0.55], [L + 8, 0.004, HALL / 2 + 0.55], [L + 8, 0.004, HALL / 2 - 0.55], [L, 0.004, HALL / 2 - 0.55], [0, 1, 0], 0, 0, 7.2, 1), m.paving, false)
  for (const b of hedges) add(new RoundedBoxGeometry(b.hx * 2, b.hy * 2, b.hz * 2, 2, 0.16).translate(b.x, b.y, b.z), m.hedge)
  const moon = add(new THREE.SphereGeometry(2.4, 24, 16), new THREE.MeshBasicMaterial({ color: '#fff3cf', fog: false }), false, false)
  moon.position.set(L + 38, 17, -12)

  // Windows: night outside, and a frame
  const pane = new THREE.MeshBasicMaterial({ color: '#2c3f7a' })
  for (const w of house.windows) {
    const z = w.z + (w.north ? 0.075 : -0.075), s = w.north ? 1 : -1
    const g = quad([w.x - s * w.w / 2, 1.0, z], [w.x + s * w.w / 2, 1.0, z], [w.x + s * w.w / 2, 2.1, z], [w.x - s * w.w / 2, 2.1, z], [0, 0, s], 0, 0, 1, 1)
    add(g, pane, false, false)
    const bars = [[0, 1.0, w.w + 0.1, 0.07], [0, 2.1, w.w + 0.1, 0.07], [0, 1.55, w.w, 0.04]].map(([dx, y, ww, h]) => new THREE.BoxGeometry(ww, h, 0.05).translate(w.x + dx!, y!, z))
    for (const dx of [-w.w / 2, 0, w.w / 2]) bars.push(new THREE.BoxGeometry(0.05, 1.1, 0.05).translate(w.x + dx, 1.55, z))
    add(mergeGeometries(bars)!, m.trim, false)
  }

  // Doors swing on their hinges, glass slides
  const leaves: { gate: number; pivot: THREE.Group; shut: number; open: number; now: number }[] = []
  const doorColours = ['#c96a45', '#7fb7a4', '#e0a93f', '#8d7bc2', '#d98aa0', '#6f9bbd']
  const hangDoor = (gate: number, hx: number, hz: number, width: number, colour: string, front = false) => {
    const { shut, open } = house.gates[gate]!
    const pivot = new THREE.Group()
    pivot.position.set(hx, 0, hz)
    const h = shut.hy * 2, y = shut.y
    const bits: Part[] = [{ s: 'box', x: width / 2, y, z: 0, w: width, h, d: 0.05, c: colour, soft: 0.012 }]
    for (const [py, ph] of [[y - h * 0.24, h * 0.36], [y + h * 0.22, h * 0.4]] as const) for (const s of [-1, 1]) bits.push({ s: 'box', x: width / 2, y: py, z: s * 0.022, w: width - 0.24, h: ph, d: 0.014, c: '#' + new THREE.Color(colour).multiplyScalar(0.8).getHexString(), soft: 0.006 })
    for (const s of [-1, 1]) {
      bits.push({ s: 'ball', x: width - 0.11, y: 1, z: s * 0.05, w: 0.05, h: 0.05, d: 0.05, c: '#e8c35a' }, { s: 'post', x: width - 0.16, y: 1, z: s * 0.09, w: 0.035, h: 0.15, d: 0.035, axis: 'x', c: '#e8c35a' })
    }
    if (front) bits.push(
      { s: 'post', x: 0.82, y: 0.2, z: -0.06, w: 0.045, h: 0.3, d: 0.045, axis: 'x', c: '#b9c3c4' }, { s: 'ball', x: 0.82, y: 0.2, z: -0.12, w: 0.07, h: 0.07, d: 0.07, c: '#ff5a3c' },
      { s: 'box', x: 0.12, y: 0.95, z: -0.04, w: 0.1, h: 0.16, d: 0.04, c: '#e8c35a', soft: 0.02 }, { s: 'post', x: 0.12, y: 0.95, z: -0.062, w: 0.03, h: 0.012, d: 0.03, axis: 'z', c: '#2a1a10' })
    const g = mergeGeometries(bits.map(shape))!
    own.push(g)
    const mesh = new THREE.Mesh(g, painted)
    mesh.castShadow = mesh.receiveShadow = true
    pivot.add(mesh)
    group.add(pivot)
    const angle = (b: Box) => Math.atan2(-(b.z - hz), b.x - hx)
    leaves.push({ gate, pivot, shut: angle(shut), open: angle({ ...open!, ...(front ? { z: hz } : Math.abs(open!.x - hx) < 0.1 ? { x: hx } : { z: hz }) }), now: angle(shut) })
  }
  house.doors.forEach((d, i) => {
    if (d.along === 'x') hangDoor(d.gate, d.x - 0.45, d.z, 0.9, doorColours[i % 6]!)
    else hangDoor(d.gate, d.x, d.z + 0.45, 0.9, '#3f8f6a')
  })
  // Hinged on the side away from the bolt
  hangDoor(7, L, HALL / 2 + 0.5, 1, '#c4392f', true)

  const panes = house.tanks.map((t, i) => {
    const s = house.gates[i]!.shut
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.02, s.hy * 2, s.hz * 2), glass)
    mesh.position.set(s.x, s.y, s.z)
    own.push(mesh.geometry)
    group.add(mesh)
    return { mesh, z: s.z, now: 1, t }
  })
  const excluder = add(new THREE.CapsuleGeometry(0.075, 0.86, 6, 14).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#d99a2b' }))
  excluder.position.set(-0.11, 0.075, HALL / 2)

  const nightSky = new THREE.Color('#22305e'), dawn = new THREE.Color('#ff9a6b'), windowNight = new THREE.Color('#33488c')
  return {
    group,
    lamps: house.rooms.flatMap((r) => r.lamps),
    update(open, dt) {
      const ease = Math.min(1, dt * 7)
      for (const l of leaves) {
        const goal = open >> l.gate & 1 ? l.open : l.shut
        l.now += Math.atan2(Math.sin(goal - l.now), Math.cos(goal - l.now)) * ease
        l.pivot.rotation.y = l.now
      }
      panes.forEach((p, i) => {
        p.now += ((open >> i & 1 ? 0 : 1) - p.now) * ease
        p.mesh.position.z = p.z + (1 - p.now) * 0.6
        p.mesh.scale.z = Math.max(0.05, p.now * 0.8 + 0.2)
        p.mesh.visible = p.now > 0.03
      })
      excluder.visible = !(open >> 6 & 1)
    },
    setSky(morning) { pane.color.copy(windowNight).lerp(dawn, morning * morning); void nightSky },
    dispose() { for (const g of own) g.dispose() },
  }
}
