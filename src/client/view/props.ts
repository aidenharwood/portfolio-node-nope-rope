import * as THREE from 'three'
import type { PropKind } from '../../shared/props.ts'
import { Kit } from './kit.ts'

const MODELS: Record<PropKind, (k: Kit) => void> = {
  mouse: (k) => {
    k.ball(0.045, 0, 0, 0.01, '#f7f3ee', 0.95, 0.75, 1.5).ball(0.03, 0, 0.002, -0.06, '#f7f3ee', 1, 0.9, 1.2).ball(0.008, 0, 0.002, -0.095, '#ff8fa3')
    for (const s of [-1, 1]) k.ball(0.017, s * 0.022, 0.024, -0.05, '#ffb3c1', 1, 1, 0.4).ball(0.005, s * 0.013, 0.013, -0.084, '#222').tube(0.004, 0.004, 0.02, s * 0.035, -0.03, 0.03, '#ffb3c1', 6, { rx: 1.5 })
    k.tube(0.004, 0.002, 0.09, 0, 0, 0.1, '#ff9fb0', 6, { rx: Math.PI / 2 })
  },
  rat: (k) => {
    k.ball(0.066, 0, 0, 0.02, '#9a8f8a', 0.95, 0.75, 1.5).ball(0.042, 0, 0.005, -0.08, '#a89c96', 1, 0.9, 1.3).ball(0.011, 0, 0.004, -0.13, '#ff8fa3')
    for (const s of [-1, 1]) k.ball(0.024, s * 0.032, 0.036, -0.066, '#e5a5a8', 1, 1, 0.4).ball(0.007, s * 0.019, 0.02, -0.115, '#111')
    k.tube(0.006, 0.003, 0.13, 0, 0, 0.16, '#e5a5a8', 6, { rx: Math.PI / 2 })
  },
  egg: (k) => { k.ball(0.042, 0, -0.004, 0, '#f3dcc0', 0.95, 1.2, 0.95) },
  key: (k) => {
    // Keith loses it otherwise
    for (let i = 0; i < 40; i++) { const y = 1 - (i / 39) * 2, r = Math.sqrt(1 - y * y), a = i * 2.4; k.ball(0.024, Math.cos(a) * r * 0.062, y * 0.062, Math.sin(a) * r * 0.062, i % 3 ? '#ff4fa0' : '#ff86c0') }
    k.tube(0.01, 0.01, 0.13, 0, 0.0, 0.09, '#ffd23f', 8, { rx: Math.PI / 2 }).add(new THREE.TorusGeometry(0.03, 0.01, 8, 16), 0, 0, 0.055, '#ffd23f', { ry: Math.PI / 2 }).box(0.01, 0.035, 0.012, 0, -0.02, 0.145, '#ffd23f', 0).box(0.01, 0.028, 0.012, 0, -0.018, 0.122, '#ffd23f', 0)
  },
  mug: (k) => { k.turned([[0, -0.055], [0.042, -0.055], [0.046, 0.055], [0.04, 0.055], [0.037, -0.04], [0, -0.04]], 0, 0, 0, '#ff8a3d').add(new THREE.TorusGeometry(0.026, 0.008, 8, 14), 0.055, 0, 0, '#ff8a3d') },
  vase: (k) => { k.turned([[0, -0.15], [0.042, -0.15], [0.068, -0.06], [0.06, 0.03], [0.028, 0.1], [0.045, 0.15], [0.036, 0.15], [0.02, 0.1], [0, 0.05]], 0, 0, 0, '#3aa7a0').turned([[0.0665, -0.05], [0.071, -0.03], [0.066, -0.005]], 0, 0, 0, '#ffd23f') },
  dog: (k) => {
    k.ball(0.055, 0, -0.045, 0.02, '#f7f7f4', 0.9, 1.05, 1).ball(0.043, 0, 0.055, -0.025, '#f7f7f4').ball(0.02, 0, 0.045, -0.064, '#f7f7f4', 1.1, 0.8, 1).ball(0.009, 0, 0.052, -0.084, '#222')
    for (const s of [-1, 1]) k.ball(0.022, s * 0.042, 0.05, -0.015, '#c9702f', 0.5, 1.5, 0.9).ball(0.006, s * 0.017, 0.067, -0.062, '#222').ball(0.018, s * 0.026, -0.085, -0.045, '#f7f7f4', 0.8, 0.8, 1.6)
  },
  plate: (k) => { k.turned([[0, -0.012], [0.06, -0.012], [0.11, 0.012], [0.108, 0.016], [0.06, -0.004], [0, -0.004]], 0, 0, 0, '#f5efe0', 24).turned([[0.084, 0.0035], [0.096, 0.0095]], 0, 0.0015, 0, '#d9744f', 24) },
  book: (k) => { k.box(0.16, 0.036, 0.22, 0, 0, 0, '#c4392f', 0.004).box(0.15, 0.026, 0.222, 0.006, 0, 0, '#f3ead2', 0.002).box(0.08, 0.002, 0.03, 0, 0.0185, -0.04, '#ffd23f', 0) },
  tin: (k) => { k.tube(0.045, 0.045, 0.118, 0, 0, 0, '#c9d0d2', 18).tube(0.0455, 0.0455, 0.08, 0, 0, 0, '#2f8f9d', 18).tube(0.046, 0.046, 0.02, 0, 0.005, 0, '#ffb23f', 18) },
  remote: (k) => { k.box(0.055, 0.026, 0.2, 0, 0, 0, '#26262b', 0.01).ball(0.007, 0, 0.013, -0.075, '#ff4f3a'); for (let i = 0; i < 9; i++) k.box(0.01, 0.004, 0.01, (i % 3 - 1) * 0.015, 0.013, -0.035 + Math.floor(i / 3) * 0.022, '#cfcfd4', 0) },
  duck: (k) => { k.ball(0.055, 0, -0.018, 0.012, '#ffd23f', 1, 0.75, 1.2).ball(0.036, 0, 0.036, -0.03, '#ffd23f').ball(0.018, 0, 0.03, -0.066, '#ff8a3d', 1.1, 0.5, 1); for (const s of [-1, 1]) k.ball(0.006, s * 0.017, 0.045, -0.06, '#222') },
  slipper: (k) => { k.box(0.1, 0.025, 0.26, 0, -0.027, 0, '#5b3a2a', 0.012).ball(0.055, 0, -0.012, -0.06, '#4a6fb0', 0.95, 0.85, 1.25).ball(0.018, 0, 0.035, -0.08, '#f4efe4') },
  ball: (k) => { k.ball(0.11, 0, 0, 0, '#ff5a7a').add(new THREE.TorusGeometry(0.1095, 0.006, 6, 28), 0, 0, 0, '#fff').add(new THREE.TorusGeometry(0.1095, 0.006, 6, 28), 0, 0, 0, '#fff', { rx: Math.PI / 2 }) },
  box: (k) => { k.box(0.42, 0.32, 0.36, 0, 0, 0, '#c69a62', 0.006).box(0.06, 0.322, 0.362, 0, 0, 0, '#e3c491', 0).box(0.12, 0.07, 0.004, -0.11, 0.03, 0.181, '#f5efe0', 0) },
}

/** The end of Keith's home-made burglar alarm */
export function bareWire(): THREE.Group {
  const group = new THREE.Group(), kit = new Kit()
  const lead = new THREE.CatmullRomCurve3([[0, 0.12, 0.36], [0.05, 0.03, 0.26], [-0.04, 0.02, 0.14], [0, 0.03, 0.05]].map(([x, y, z]) => new THREE.Vector3(x, y, z)))
  kit.add(new THREE.TubeGeometry(lead, 14, 0.016, 8), 0, 0, 0, '#26262e').box(0.12, 0.12, 0.02, 0, 0.13, 0.355, '#f4efe0', 0.01)
  for (let i = 0; i < 7; i++) kit.tube(0.004, 0.004, 0.12, Math.sin(i * 0.9) * 0.025, 0.03, -0.01, '#ff9a4a', 6, { rx: 1.57 + Math.cos(i) * 0.3, rz: (i - 3) * 0.24 })
  kit.tube(0.15, 0.16, 0.012, 0, 0.007, 0, '#c98a4a', 24)
  const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), new THREE.MeshBasicMaterial({ color: '#dff6ff', wireframe: true }))
  spark.position.y = 0.06
  group.add(kit.mesh(), spark)
  return group
}

const cache = new Map<PropKind, THREE.BufferGeometry>()
export function propMesh(kind: PropKind): THREE.Mesh {
  let g = cache.get(kind)
  if (!g) { const kit = new Kit(); MODELS[kind](kit); g = kit.build(); cache.set(kind, g) }
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }))
  mesh.castShadow = true
  return mesh
}
export const shardColour = (kind: PropKind) => ({ mug: '#ff8a3d', vase: '#3aa7a0', dog: '#f7f7f4', plate: '#f5efe0' } as Partial<Record<PropKind, string>>)[kind] ?? '#ffffff'
