import * as THREE from 'three'
import type { KeithState } from '../../shared/protocol.ts'
import { Kit, painted } from './kit.ts'

const SKIN = '#f0b995', GOWN = '#8c2f4a', GOWN_DARK = '#6e2239', STRIPE = '#e9eef5', BLUE = '#7f9bd0'

/** Keith, 1.8 metres of dressing gown. From down here, a building. */
export class KeithView {
  readonly group = new THREE.Group()
  readonly torch = new THREE.Group()
  private readonly tilt = new THREE.Group()
  private readonly torso = new THREE.Group()
  private readonly head = new THREE.Group()
  private readonly legs: THREE.Group[] = []
  private readonly arms: THREE.Group[] = []
  private readonly jaw: THREE.Mesh
  private readonly beam: THREE.Mesh
  private readonly beamMaterial: THREE.MeshBasicMaterial
  private stride = 0
  private lie = 0
  private sit = 0
  private readonly was = new THREE.Vector3()
  private talk = 0

  constructor() {
    this.group.add(this.tilt)
    this.tilt.add(this.torso)
    for (const s of [-1, 1]) {
      const leg = new THREE.Group()
      const k = new Kit().tube(0.085, 0.075, 0.72, 0, -0.36, 0, STRIPE, 12)
      for (let i = 0; i < 6; i++) k.tube(0.084 - i * 0.0012, 0.083 - i * 0.0012, 0.045, 0, -0.1 - i * 0.115, 0, BLUE, 12)
      k.box(0.13, 0.06, 0.3, 0, -0.77, -0.05, '#5b3a2a', 0.03).ball(0.072, 0, -0.74, -0.1, '#4a6fb0', 0.95, 0.85, 1.35).ball(0.022, 0, -0.685, -0.14, '#f4efe4')
      leg.add(k.mesh())
      leg.position.set(s * 0.11, 0.8, 0)
      this.legs.push(leg)
      this.tilt.add(leg)
    }
    const body = new Kit()
      .turned([[0.0, 0.0], [0.27, 0.02], [0.27, 0.12], [0.29, 0.34], [0.26, 0.56], [0.2, 0.7], [0.07, 0.76], [0, 0.76]], 0, -0.1, 0, GOWN, 20)
      .turned([[0.26, 0], [0.31, -0.34], [0.29, -0.34], [0.2, 0]], 0, -0.06, 0, GOWN, 20)
      .box(0.05, 0.7, 0.03, 0, 0.24, -0.268, GOWN_DARK, 0.01, { rx: -0.08 })
      .add(new THREE.TorusGeometry(0.276, 0.022, 8, 28), 0, 0.14, 0, '#e8b23c', { rx: Math.PI / 2 }).tube(0.014, 0.014, 0.26, 0.06, 0.0, -0.29, '#e8b23c', 8, { rz: 0.15 })
      .box(0.14, 0.12, 0.02, -0.15, -0.02, -0.262, GOWN_DARK, 0.01, { ry: 0.5 })
      .ball(0.1, 0, 0.6, -0.11, SKIN, 1, 1, 0.6)
    this.torso.add(body.mesh())
    this.torso.position.y = 0.82

    const face = new Kit()
      .ball(0.135, 0, 0.12, 0, SKIN, 0.92, 1.12, 0.98).ball(0.038, 0, 0.1, -0.145, '#e8a07e').ball(0.03, -0.128, 0.11, 0, SKIN, 0.5, 1, 0.8).ball(0.03, 0.128, 0.11, 0, SKIN, 0.5, 1, 0.8)
      // The moustache is most of his personality
      .ball(0.05, -0.042, 0.052, -0.128, '#7a4a2a', 1.35, 0.55, 0.6).ball(0.05, 0.042, 0.052, -0.128, '#7a4a2a', 1.35, 0.55, 0.6)
      .turned([[0.142, 0.16], [0.15, 0.185], [0.13, 0.24], [0.07, 0.31], [0, 0.35]], 0, 0.02, 0.006, '#e9eef5').turned([[0.146, 0.155], [0.158, 0.172], [0.146, 0.195]], 0, 0.02, 0.006, BLUE)
      .tube(0.045, 0.02, 0.2, 0.06, 0.31, 0.09, '#e9eef5', 10, { rz: -0.9, rx: 0.6 }).ball(0.04, 0.15, 0.34, 0.14, BLUE)
    for (const s of [-1, 1]) {
      face.ball(0.033, s * 0.052, 0.137, -0.108, '#ffffff', 1, 1.1, 0.7).ball(0.013, s * 0.05, 0.133, -0.134, '#1c1a22').add(new THREE.TorusGeometry(0.042, 0.0055, 6, 20), s * 0.053, 0.135, -0.13, '#2a2430')
      face.box(0.06, 0.014, 0.02, s * 0.052, 0.193, -0.122, '#7a4a2a', 0.005, { rz: s * 0.18 })
    }
    this.head.add(face.mesh())
    this.jaw = new Kit().ball(0.035, 0, 0, 0, '#6e1f2a', 1.1, 0.6, 0.6).mesh()
    this.jaw.position.set(0, 0.022, -0.118)
    this.head.add(this.jaw)
    this.head.position.y = 0.66
    this.torso.add(this.head)

    for (const s of [-1, 1]) {
      const arm = new THREE.Group()
      arm.add(new Kit().ball(0.085, 0, 0, 0, GOWN).tube(0.075, 0.09, 0.42, 0, -0.22, 0, GOWN, 12).ball(0.055, 0, -0.47, 0, SKIN, 0.9, 1.1, 0.9).tube(0.092, 0.092, 0.05, 0, -0.41, 0, GOWN_DARK, 12).mesh())
      arm.position.set(s * 0.27, 0.52, 0)
      this.arms.push(arm)
      this.torso.add(arm)
    }
    const lamp = new Kit().tube(0.026, 0.026, 0.2, 0, 0, 0, '#2b2b33', 12, { rx: Math.PI / 2 }).tube(0.045, 0.028, 0.07, 0, 0, -0.13, '#ffd23f', 14, { rx: -Math.PI / 2 }).mesh()
    this.torch.add(lamp)
    this.torch.position.set(0, -0.52, -0.02)
    this.torch.rotation.x = -Math.PI / 2
    this.arms[1]!.add(this.torch)

    // What he can see, so it can be dodged
    const long = 6.2, cone = new THREE.ConeGeometry(2.5, long, 28, 1, true).translate(0, -long / 2, 0).rotateX(Math.PI / 2)
    const fade = new Float32Array(cone.getAttribute('position').count * 4)
    for (let i = 0; i < fade.length / 4; i++) { const z = -cone.getAttribute('position').getZ(i) / long; fade.set([1, 0.9, 0.62, Math.max(0, 1 - z) * 0.9], i * 4) }
    cone.setAttribute('color', new THREE.BufferAttribute(fade, 4))
    this.beamMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    this.beam = new THREE.Mesh(cone, this.beamMaterial)
    this.beam.position.set(0.22, 1.36, -0.45)
    this.beam.rotation.x = -0.3
    this.group.add(this.beam)
  }

  speak(seconds: number) { this.talk = seconds }

  update(x: number, z: number, yaw: number, state: KeithState, dt: number, time: number) {
    const moved = Math.hypot(x - this.was.x, z - this.was.z)
    this.was.set(x, 0, z)
    if (moved < 0.5) this.stride += moved
    const pace = dt > 0 ? Math.min(1, moved / dt / 2) : 0
    this.group.position.set(x, 0, z)
    this.group.rotation.y = yaw
    const ease = Math.min(1, dt * 9)
    this.lie += ((state === 'down' ? 1 : 0) - this.lie) * Math.min(1, dt * 6)
    this.sit += ((state === 'telly' ? 1 : 0) - this.sit) * ease
    this.tilt.rotation.x = -this.lie * 1.5
    this.tilt.position.y = this.lie * 0.24 - this.sit * 0.34 + (state === 'hop' ? Math.abs(Math.sin(time * 11)) * 0.13 : Math.abs(Math.sin(this.stride * 4.2)) * 0.03)
    const swing = Math.sin(this.stride * 4.2) * (0.35 + pace * 0.5) * Math.min(1, pace * 5)
    this.legs.forEach((leg, i) => {
      const s = i ? 1 : -1
      const goal = state === 'down' ? Math.sin(time * 9 + i * 2) * 0.25 : this.sit * 1.45 + s * swing - (state === 'hop' && i ? -1.2 : 0)
      leg.rotation.x += (goal - leg.rotation.x) * ease
    })
    const [left, right] = this.arms as [THREE.Group, THREE.Group]
    const flail = state === 'down' ? Math.sin(time * 13) * 0.8 : 0
    const reach = state === 'chase' ? 1.35 + Math.sin(time * 9) * 0.2 : state === 'carry' ? 1.25 : state === 'hop' ? 2.4 : 0.05
    left.rotation.x += (reach + flail - swing * 0.6 + this.sit * 0.7 - left.rotation.x) * ease
    right.rotation.x += ((state === 'down' ? -flail : state === 'telly' ? 0.6 : 1.15) - right.rotation.x) * ease
    left.rotation.z = -0.12 - this.lie * 0.9
    right.rotation.z = 0.1 + this.lie * 0.9
    this.torso.rotation.x = state === 'chase' ? -0.22 : state === 'squint' ? -0.34 : 0
    this.head.rotation.x = state === 'squint' ? -0.35 : state === 'telly' ? 0 : -0.16
    this.head.rotation.z = state === 'squint' ? Math.sin(time * 1.6) * 0.25 : 0
    this.talk = Math.max(0, this.talk - dt)
    this.jaw.scale.y = this.talk > 0 ? 0.5 + Math.abs(Math.sin(time * 17)) * 1.4 : 0.25
    const lit = state !== 'telly' && state !== 'down'
    this.beam.visible = lit
    this.beamMaterial.opacity = state === 'chase' ? 0.3 : 0.2
    this.beamMaterial.color.set(state === 'chase' ? '#ff8f6a' : state === 'squint' ? '#ffd76a' : '#ffffff')
  }
}

/** Susan, who is on nobody's side */
export class CatView {
  readonly group = new THREE.Group()
  private readonly legs: THREE.Mesh[] = []
  private readonly tail: THREE.Mesh
  private readonly paw: THREE.Mesh
  private readonly body: THREE.Mesh
  private stride = 0
  private readonly was = new THREE.Vector3()

  constructor() {
    const G = '#e88b3a', D = '#c56a22', W = '#fff3e0'
    const k = new Kit().ball(0.13, 0, 0.24, 0.04, G, 0.85, 0.85, 1.6).ball(0.09, 0, 0.21, 0.02, W, 0.85, 0.9, 1.6).ball(0.1, 0, 0.36, -0.2, G, 1.08, 0.92, 0.92).ball(0.04, 0, 0.335, -0.285, W, 1.2, 0.7, 0.7).ball(0.011, 0, 0.352, -0.313, '#ff7d8f')
    for (let i = 0; i < 4; i++) k.box(0.2, 0.012, 0.035, 0, 0.352, -0.06 + i * 0.08, D, 0.005)
    for (const s of [-1, 1]) k.add(new THREE.ConeGeometry(0.036, 0.08, 4), s * 0.062, 0.455, -0.19, D, { rz: -s * 0.25, ry: 0.78 }).ball(0.021, s * 0.042, 0.378, -0.278, '#c8f04a').ball(0.009, s * 0.042, 0.378, -0.296, '#15101a', 0.5, 1.3, 0.6)
    this.body = k.mesh(painted)
    this.group.add(this.body)
    for (const [x, z] of [[-0.06, -0.12], [0.06, -0.12], [-0.06, 0.18], [0.06, 0.18]] as const) {
      const leg = new Kit().tube(0.026, 0.024, 0.18, 0, -0.08, 0, G, 8).ball(0.032, 0, -0.165, -0.012, W, 1, 0.7, 1.3).mesh()
      leg.position.set(x, 0.185, z)
      this.legs.push(leg)
      this.group.add(leg)
    }
    this.paw = this.legs[1]!
    this.tail = new Kit().tube(0.018, 0.024, 0.34, 0, 0.17, 0, G, 8).ball(0.024, 0, 0.34, 0, D).mesh()
    this.tail.position.set(0, 0.26, 0.23)
    this.group.add(this.tail)
  }

  update(x: number, z: number, yaw: number, state: string, dt: number, time: number) {
    const moved = Math.hypot(x - this.was.x, z - this.was.z)
    this.was.set(x, 0, z)
    if (moved < 0.5) this.stride += moved
    this.group.position.set(x, state === 'sleep' ? -0.09 : 0, z)
    this.group.rotation.y = yaw
    const pace = dt > 0 ? Math.min(1, moved / dt) : 0
    this.legs.forEach((leg, i) => { leg.rotation.x = Math.sin(this.stride * 11 + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.7 * pace })
    this.tail.rotation.x = state === 'sleep' ? 1.4 : 0.5 + Math.sin(time * 3) * 0.15
    this.tail.rotation.z = Math.sin(time * (state === 'stalk' || state === 'play' ? 9 : 2)) * 0.5
    this.body.rotation.x = state === 'stalk' ? 0.08 : 0
    if (state === 'play') this.paw.rotation.x = -1 + Math.sin(time * 14) * 0.5
  }
}
