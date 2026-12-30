import * as THREE from 'three'
import { RADIUS } from '../../shared/snake.ts'
import type { Skin } from '../../shared/rules.ts'
import { Kit } from './kit.ts'
import { skinTexture } from './textures.ts'

const SIDES = 10
const PER_LINK = 3
const a = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3(), along = new THREE.Vector3(), basis = new THREE.Matrix4(), facing = new THREE.Quaternion()

/** A snake: one long tube through its joints, and a head with more eyes than sense */
export class SnakeView {
  readonly group = new THREE.Group()
  readonly head = new THREE.Group()
  /** How far open its mouth is, 0 to 1 */
  mouth = 0
  /** Seconds of looking electrocuted */
  zapped = 0
  readonly at = new THREE.Vector3()
  private readonly tube: THREE.Mesh
  private readonly geometry = new THREE.BufferGeometry()
  private readonly body: THREE.MeshPhongMaterial
  private readonly jaw = new THREE.Group()
  private readonly tongue: THREE.Mesh
  private readonly pupils: THREE.Mesh[] = []
  private readonly rattle: THREE.Mesh
  private n = 0
  private curve = new Float64Array(0)
  private readonly wobble = new THREE.Vector2()
  private readonly wobbleV = new THREE.Vector2()
  private readonly lastHead = new THREE.Vector3()
  private blink = 2

  constructor(skin: Skin, rattle = 0) {
    this.body = new THREE.MeshPhongMaterial({ map: skinTexture(skin), shininess: 45, specular: '#3a3a3a' })
    this.tube = new THREE.Mesh(this.geometry, this.body)
    this.tube.castShadow = true
    this.tube.receiveShadow = true
    this.tube.frustumCulled = false
    const paint = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 45, specular: '#3a3a3a' })
    // Facing -z, like everything that looks where it's going
    const top = new Kit().ball(0.075, 0, 0.008, -0.03, skin.base, 1.02, 0.66, 1.5).ball(0.03, 0, 0.012, -0.115, skin.base, 1.35, 0.7, 1)
    for (const s of [-1, 1]) top.ball(0.034, s * 0.05, 0.05, -0.035, skin.base).ball(0.032, s * 0.055, 0.056, -0.043, '#ffffff').ball(0.005, s * 0.018, 0.026, -0.145, skin.mark)
    const crown = top.mesh(paint)
    const chin = new Kit().ball(0.066, 0, 0, -0.05, skin.belly, 1, 0.34, 1.45).ball(0.054, 0, 0.012, -0.052, '#e8486a', 1, 0.3, 1.35).mesh(paint)
    chin.receiveShadow = false
    this.jaw.add(chin)
    this.jaw.position.set(0, -0.022, 0.03)
    chin.position.z = -0.03
    const pupil = new THREE.SphereGeometry(0.0175, 12, 10), black = new THREE.MeshBasicMaterial({ color: '#15101a' })
    for (const s of [-1, 1]) { const p = new THREE.Mesh(pupil, black); p.userData.side = s; this.pupils.push(p); this.head.add(p) }
    const fork = new Kit().box(0.009, 0.004, 0.1, 0, 0, -0.05, '#ff3f6e', 0)
    for (const s of [-1, 1]) fork.box(0.006, 0.004, 0.045, s * 0.011, 0, -0.115, '#ff3f6e', 0, { ry: -s * 0.5 })
    this.tongue = fork.mesh(new THREE.MeshBasicMaterial({ color: '#ff3f6e' }))
    this.tongue.castShadow = false
    this.tongue.position.set(0, -0.012, -0.12)
    this.head.add(crown, this.jaw, this.tongue)
    const beads = new Kit()
    for (let i = 0; i < 2 + rattle * 2; i++) beads.ball(0.03 - i * 0.003, 0, 0, i * 0.028, i % 2 ? '#e8c98a' : '#b98f4a', 1, 1, 0.65)
    this.rattle = beads.mesh(paint)
    this.rattle.visible = rattle > 0
    this.group.add(this.tube, this.head, this.rattle)
  }

  private allot(n: number) {
    if (n === this.n) return
    this.n = n
    const rings = (n - 1) * PER_LINK + 1, verts = (rings + 1) * (SIDES + 1)
    this.curve = new Float64Array(rings * 4)
    const g = this.geometry
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage))
    const uv = new Float32Array(verts * 2), index: number[] = []
    for (let r = 0; r <= rings; r++) for (let s = 0; s <= SIDES; s++) { uv[(r * (SIDES + 1) + s) * 2] = r / PER_LINK * 0.1 / 0.62; uv[(r * (SIDES + 1) + s) * 2 + 1] = s / SIDES }
    for (let r = 0; r < rings; r++) for (let s = 0; s < SIDES; s++) { const i = r * (SIDES + 1) + s, j = i + SIDES + 1; index.push(i, j, i + 1, i + 1, j, j + 1) }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.setIndex(index)
  }

  /** p is x, y, z of each joint; r how thick each one is; look is where the head would like to face */
  update(p: ArrayLike<number>, r: ArrayLike<number>, n: number, dt: number, time: number, look: { yaw: number; pitch: number } | null = null) {
    this.allot(n)
    const at = (i: number, k: number) => {
      if (i < 0) return p[k]! * 2 - p[3 + k]!
      if (i >= n) return p[(n - 1) * 3 + k]! * 2 - p[(n - 2) * 3 + k]!
      return p[i * 3 + k]!
    }
    const rings = (n - 1) * PER_LINK + 1, c = this.curve
    for (let q = 0; q < rings; q++) {
      const i = Math.min(n - 2, Math.floor(q / PER_LINK)), t = q / PER_LINK - i, t2 = t * t, t3 = t2 * t
      for (let k = 0; k < 3; k++) {
        const p0 = at(i - 1, k), p1 = at(i, k), p2 = at(i + 1, k), p3 = at(i + 2, k)
        c[q * 4 + k] = 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3)
      }
      const place = q / (rings - 1)
      let thick = r[i]! + (r[i + 1]! - r[i]!) * t
      if (thick <= RADIUS + 0.001) thick *= Math.min(1, 0.72 + place * 4)
      thick *= Math.min(1, Math.sqrt(Math.max(0, (1 - place) * 3.4)) + 0.1)
      c[q * 4 + 3] = thick * 1.06
    }
    const pos = this.geometry.getAttribute('position') as THREE.BufferAttribute, nor = this.geometry.getAttribute('normal') as THREE.BufferAttribute
    up.set(0, 1, 0)
    for (let q = 0; q <= rings; q++) {
      const g = Math.min(rings - 1, q), i0 = Math.max(0, g - 1) * 4, i1 = Math.min(rings - 1, g + 1) * 4
      along.set(c[i0]! - c[i1]!, c[i0 + 1]! - c[i1 + 1]!, c[i0 + 2]! - c[i1 + 2]!).normalize()
      // Carry the back's direction along so the pattern doesn't twist, but let it settle upright
      up.y += 0.12
      up.addScaledVector(along, -up.dot(along))
      if (up.lengthSq() < 1e-6) up.set(1, 0, 0).addScaledVector(along, -along.x)
      up.normalize()
      side.crossVectors(up, along)
      const thick = q === rings ? 0.001 : c[g * 4 + 3]!
      for (let s = 0; s <= SIDES; s++) {
        const w = (s / SIDES) * Math.PI * 2, cu = -Math.cos(w), cs = Math.sin(w), v = q * (SIDES + 1) + s
        const nx = up.x * cu + side.x * cs, ny = up.y * cu + side.y * cs, nz = up.z * cu + side.z * cs
        pos.setXYZ(v, c[g * 4]! + nx * thick, c[g * 4 + 1]! + ny * thick, c[g * 4 + 2]! + nz * thick)
        nor.setXYZ(v, nx, ny, nz)
      }
      if (q === rings - 1 && this.rattle.visible) {
        this.rattle.position.set(c[g * 4]!, c[g * 4 + 1]! + 0.015, c[g * 4 + 2]!)
        basis.lookAt(a.set(0, 0, 0), b.copy(along), up)
        this.rattle.quaternion.setFromRotationMatrix(basis)
      }
    }
    pos.needsUpdate = nor.needsUpdate = true

    // The head faces the way the neck does, turned a little to where it's looking
    along.set(p[0]! - p[6]!, p[1]! - p[7]!, p[2]! - p[8]!).normalize()
    if (look) { b.set(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch)); if (b.dot(along) > -0.3) along.lerp(b, 0.45).normalize() }
    up.set(0, 1, 0)
    if (Math.abs(along.y) > 0.95) up.set(-along.x, 0.2, -along.z).normalize()
    basis.lookAt(a.set(0, 0, 0), along, up)
    this.at.set(p[0]!, p[1]!, p[2]!)
    this.head.position.copy(this.at).addScaledVector(along, 0.03)
    this.head.position.y += 0.012
    this.head.quaternion.slerp(facing.setFromRotationMatrix(basis), Math.min(1, dt * 18))

    this.jaw.rotation.x = -this.mouth * 0.75
    const flick = Math.sin(time * 1.7 + this.lastHead.x) > 0.55 ? 1 : 0
    this.tongue.visible = flick > 0 && this.mouth < 0.3
    this.tongue.scale.z = 0.7 + 0.5 * Math.abs(Math.sin(time * 16))
    this.tongue.rotation.x = Math.sin(time * 31) * 0.35

    // Googly
    a.copy(this.at).sub(this.lastHead)
    this.lastHead.copy(this.at)
    const q = this.head.quaternion
    side.set(1, 0, 0).applyQuaternion(q)
    if (dt > 0) {
      this.wobbleV.x += (-a.dot(side) / dt * 0.05 - this.wobble.x * 90) * dt - this.wobbleV.x * 5 * dt
      this.wobbleV.y += (-a.y / dt * 0.05 - this.wobble.y * 90 - 0.15) * dt - this.wobbleV.y * 5 * dt
      this.wobble.addScaledVector(this.wobbleV, dt * 8)
      this.wobble.clampLength(0, 0.013)
    }
    this.blink -= dt
    if (this.blink < 0) this.blink = 1.5 + Math.random() * 4
    for (const p2 of this.pupils) {
      const s = p2.userData.side as number
      p2.position.set(s * 0.056 + this.wobble.x, 0.058 + this.wobble.y, -0.066 + this.wobble.lengthSq() * 14)
      p2.scale.set(1, this.blink < 0.12 ? 0.15 : 1, 0.75)
    }
    this.zapped = Math.max(0, this.zapped - dt)
    this.body.emissive.set(this.zapped > 0 && Math.sin(time * 60) > 0 ? '#9fd8ff' : '#000000')
  }

  dispose() {
    this.group.removeFromParent()
    this.geometry.dispose()
    this.body.map?.dispose()
    this.body.dispose()
  }
}
