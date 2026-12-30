import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

interface Turn { rx?: number; ry?: number; rz?: number }

/** Builds a model from simple solids, each in one colour, and hands it back as a single mesh's worth */
export class Kit {
  private readonly parts: THREE.BufferGeometry[] = []

  add(geometry: THREE.BufferGeometry, x: number, y: number, z: number, colour: THREE.ColorRepresentation, turn: Turn = {}): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    const c = new THREE.Color(colour)
    const count = g.getAttribute('position').count
    const colours = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) colours.set([c.r, c.g, c.b], i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    g.deleteAttribute('uv')
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(turn.rx ?? 0, turn.ry ?? 0, turn.rz ?? 0)),
      new THREE.Vector3(1, 1, 1)))
    this.parts.push(g)
    return this
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, colour: THREE.ColorRepresentation, r = 0.02, turn?: Turn) {
    const radius = Math.min(r, w / 2.01, h / 2.01, d / 2.01)
    return this.add(radius > 0.004 ? new RoundedBoxGeometry(w, h, d, 2, radius) : new THREE.BoxGeometry(w, h, d), x, y, z, colour, turn)
  }

  tube(top: number, bottom: number, h: number, x: number, y: number, z: number, colour: THREE.ColorRepresentation, sides = 14, turn?: Turn) {
    return this.add(new THREE.CylinderGeometry(top, bottom, h, sides), x, y, z, colour, turn)
  }

  ball(r: number, x: number, y: number, z: number, colour: THREE.ColorRepresentation, sx = 1, sy = 1, sz = 1) {
    return this.add(new THREE.SphereGeometry(r, 16, 12).scale(sx, sy, sz), x, y, z, colour)
  }

  /** A solid of revolution from [radius, height] points */
  turned(points: [number, number][], x: number, y: number, z: number, colour: THREE.ColorRepresentation, sides = 18) {
    return this.add(new THREE.LatheGeometry(points.map(([a, b]) => new THREE.Vector2(a, b)), sides), x, y, z, colour)
  }

  /** Puts a finished model from another kit into this one */
  place(other: Kit, x: number, y: number, z: number, ry: number): this {
    this.parts.push(other.build().rotateY(ry).translate(x, y, z))
    return this
  }

  build(): THREE.BufferGeometry { return mergeGeometries(this.parts)! }
  mesh(material: THREE.Material = painted): THREE.Mesh {
    const mesh = new THREE.Mesh(this.build(), material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    return mesh
  }
}

export const painted = new THREE.MeshLambertMaterial({ vertexColors: true })

/** A dust sheet thrown over something this size */
export function sheetGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w + 0.1, h + 0.04, d + 0.1, 14, 12, 14)
  const p = g.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), z = p.getZ(i)
    const y = p.getY(i)
    const down = 0.5 - y / h
    const angle = Math.atan2(z / d, x / w)
    const flare = 1 + down * down * (0.1 + 0.05 * Math.sin(angle * 9) + 0.03 * Math.sin(angle * 17 + 1))
    const round = 1 - 0.1 * Math.max(0, 1 - down * 4) * Math.hypot(x / w, z / d) * 2
    x *= flare * round
    z *= flare * round
    // The front of an armchair is lower than its back
    const seat = down < 0.6 ? -0.16 * h * Math.max(0, Math.min(1, z / d * 2.4 + 0.2)) * (1 - down) : 0
    p.setXYZ(i, x, y + seat, z)
  }
  g.computeVertexNormals()
  return g
}
