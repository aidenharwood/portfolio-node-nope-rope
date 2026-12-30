import * as THREE from 'three'
import { makeRng, type Rng } from '../../shared/rng.ts'
import { WALL_HEIGHT, type RoomKind } from '../../shared/house.ts'
import type { Skin } from '../../shared/rules.ts'

type Draw = (c: CanvasRenderingContext2D, w: number, h: number, rng: Rng) => void

function paint(w: number, h: number, draw: Draw, grain = 0.04): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  const rng = makeRng(w * 31 + h)
  draw(c, w, h, rng)
  const image = c.getImageData(0, 0, w, h)
  for (let i = 0; i < image.data.length; i += 4) {
    const n = 1 + (rng() - 0.5) * grain * 2
    for (let k = 0; k < 3; k++) image.data[i + k] = image.data[i + k]! * n
  }
  c.putImageData(image, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  return texture
}

const lambert = (map: THREE.Texture) => new THREE.MeshLambertMaterial({ map })

interface Paper { base: string; marks: [string, string]; rail: string; pattern: 'leaves' | 'stripes' | 'circles' | 'tiles' | 'arches' | 'plain' }
const PAPERS: Record<RoomKind, Paper> = {
  reptile: { base: '#3a7a5c', marks: ['#4a926f', '#2f684d'], rail: '#e9e1c8', pattern: 'leaves' },
  hall: { base: '#dba23e', marks: ['#c98a2b', '#e6b75e'], rail: '#6b3a26', pattern: 'stripes' },
  living: { base: '#2f7f86', marks: ['#e08a3e', '#f0c46a'], rail: '#f1e3c4', pattern: 'circles' },
  kitchen: { base: '#f0dfba', marks: ['#e58b5a', '#e2cda0'], rail: '#7fb7a4', pattern: 'tiles' },
  bedroom: { base: '#c987a4', marks: ['#dba3b8', '#b06d90'], rail: '#f6e7dc', pattern: 'arches' },
  bathroom: { base: '#d5e6cf', marks: ['#8fb58a', '#c2d8bb'], rail: '#6e8a55', pattern: 'tiles' },
  study: { base: '#3a4a73', marks: ['#4b5e8e', '#2f3c60'], rail: '#8a5a34', pattern: 'arches' },
  utility: { base: '#a9c8d8', marks: ['#97b9cb', '#bcd6e3'], rail: '#f4efe0', pattern: 'stripes' },
}
/** One texture is this much wall, from skirting to ceiling, so v runs once from floor to ceiling */
export const PAPER_WIDTH = 1.3

function wallpaper(kind: RoomKind): THREE.Material {
  const { base, marks, rail, pattern } = PAPERS[kind]
  return lambert(paint(256, 512, (c, w, h) => {
    const y = (metres: number) => h - (metres / WALL_HEIGHT) * h
    c.fillStyle = base
    c.fillRect(0, 0, w, h)
    if (pattern === 'stripes') for (let x = 0; x < w; x += 64) { c.fillStyle = marks[0]; c.fillRect(x, 0, 22, h); c.fillStyle = marks[1]; c.fillRect(x + 30, 0, 7, h) }
    if (pattern === 'circles') for (let r = 0; r < 5; r++) for (let i = -1; i < 3; i++) {
      const px = i * 128 + (r % 2 ? 64 : 0) + 64, py = r * 104 + 40
      for (const [size, colour] of [[46, marks[0]], [32, base], [23, marks[1]], [11, marks[0]]] as const) { c.fillStyle = colour; c.beginPath(); c.arc(px, py, size, 0, 7); c.fill() }
    }
    if (pattern === 'arches') for (let r = 0; r < 9; r++) for (let i = -1; i < 5; i++) {
      const px = i * 64 + (r % 2 ? 32 : 0) + 32, py = r * 60 + 50
      c.lineWidth = 6
      for (const [size, colour] of [[26, marks[0]], [15, marks[1]]] as const) { c.strokeStyle = colour; c.beginPath(); c.arc(px, py, size, Math.PI, 0); c.lineTo(px + size, py + 14); c.moveTo(px - size, py); c.lineTo(px - size, py + 14); c.stroke() }
    }
    if (pattern === 'leaves') for (let r = 0; r < 12; r++) for (let n = -1; n < 6; n++) {
      // The ones that hang over one edge come back in at the other
      const i = (n + 5) % 5
      c.fillStyle = marks[(r + i) % 2]!
      c.save(); c.translate(n * 51.2 + (r % 2 ? 25 : 0), r * 44 + 20); c.rotate(((r * 7 + i * 3) % 5) * 0.5 - 1)
      c.beginPath(); c.ellipse(0, 0, 9, 25, 0, 0, 7); c.fill()
      c.fillStyle = base; c.fillRect(-1, -22, 2, 44); c.restore()
    }
    if (pattern === 'tiles') {
      c.fillStyle = marks[1]; c.fillRect(0, y(1.35), w, h)
      c.strokeStyle = base; c.lineWidth = 4
      for (let x = 0; x <= w; x += 32) { c.beginPath(); c.moveTo(x, y(1.35)); c.lineTo(x, h); c.stroke() }
      for (let v = h; v >= y(1.35); v -= 32) { c.beginPath(); c.moveTo(0, v); c.lineTo(w, v); c.stroke() }
      c.fillStyle = marks[0]; c.fillRect(0, y(1.4), w, 12)
      for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(i * 64 + 48, h - 112 - (i % 2) * 64, 9, 0, 7); c.fill() }
    }
    // Skirting board, which is most of what a snake sees of a wall
    c.fillStyle = rail; c.fillRect(0, y(0.16), w, h)
    c.fillStyle = '#ffffff44'; c.fillRect(0, y(0.16), w, 3)
    c.fillStyle = '#00000022'; c.fillRect(0, y(0.12), w, 3)
    c.fillStyle = '#00000030'; c.fillRect(0, y(0.018), w, h)
  }))
}

const planks = (light: string, dark: string): Draw => (c, w, h, rng) => {
  for (let i = 0; i < 6; i++) {
    const x = (i * w) / 6
    c.fillStyle = light; c.fillRect(x, 0, w / 6 + 1, h)
    c.fillStyle = dark
    c.globalAlpha = rng() * 0.35; c.fillRect(x, 0, w / 6, h)
    c.globalAlpha = 0.12
    for (let k = 0; k < 6; k++) c.fillRect(x + rng() * (w / 6), 0, 2, h)
    c.globalAlpha = 0.7; c.fillRect(x, 0, 3, h); c.fillRect(x, Math.floor(rng() * h), w / 6, 3)
    c.globalAlpha = 1
  }
}
const checks = (a: string, b: string): Draw => (c, w, h) => {
  c.fillStyle = a; c.fillRect(0, 0, w, h)
  c.fillStyle = b; c.fillRect(0, 0, w / 2, h / 2); c.fillRect(w / 2, h / 2, w / 2, h / 2)
  c.strokeStyle = '#00000018'; c.lineWidth = 3; c.strokeRect(0, 0, w / 2, h / 2); c.strokeRect(w / 2, h / 2, w / 2, h / 2)
}
const pile = (base: string, marks: string[], count = 5000): Draw => (c, w, h, rng) => {
  c.fillStyle = base; c.fillRect(0, 0, w, h)
  for (let i = 0; i < count; i++) { c.fillStyle = marks[Math.floor(rng() * marks.length)]!; c.globalAlpha = 0.45; c.fillRect(rng() * w, rng() * h, 3, 7) }
  c.globalAlpha = 1
}
/** The sort of carpet that hides everything */
const swirls = (base: string, a: string, b: string): Draw => (c, w, h, rng) => {
  pile(base, [base, a], 3000)(c, w, h, rng)
  c.lineWidth = 11
  for (const [x, y, r, colour] of [[64, 64, 40, a], [192, 192, 40, a], [192, 64, 24, b], [64, 192, 24, b]] as const) {
    c.strokeStyle = colour; c.globalAlpha = 0.8
    c.beginPath(); c.arc(x, y, r, 0.4, 5.4); c.stroke()
    c.beginPath(); c.arc(x, y, r * 0.35, 2, 7); c.stroke()
  }
  c.globalAlpha = 1
}

function makeMaterials() {
  const kinds = Object.keys(PAPERS) as RoomKind[]
  const papers = Object.fromEntries(kinds.map((k) => [k, wallpaper(k)])) as Record<RoomKind, THREE.Material>
  const floor = (draw: Draw, size = 256) => lambert(paint(size, size, draw))
  const floors: Record<RoomKind, THREE.Material> = {
    reptile: floor(planks('#a3703f', '#5c3620')), hall: floor(swirls('#8a3f34', '#b85c3c', '#d99a3f')), living: floor(planks('#b57d48', '#6a4024')),
    kitchen: floor(checks('#efe6cd', '#d9744f')), bedroom: floor(pile('#8a6fb0', ['#9a80bd', '#7a5fa0'])), bathroom: floor(checks('#e8eee0', '#86a876')),
    study: floor(planks('#7d4f30', '#45281a')), utility: floor(checks('#dfe5e6', '#9db7c4')),
  }
  return {
    papers, floors,
    ceiling: new THREE.MeshLambertMaterial({ color: '#d8ccb0' }),
    trim: new THREE.MeshLambertMaterial({ color: '#efe6d0' }),
    brick: lambert(paint(256, 512, (c, w, h, rng) => {
      c.fillStyle = '#cbb9a0'; c.fillRect(0, 0, w, h)
      for (let r = 0; r < 28; r++) for (let i = -1; i < 6; i++) { const s = 0.85 + rng() * 0.3; c.fillStyle = `rgb(${176 * s},${88 * s},${66 * s})`; c.fillRect(i * 51.2 + (r % 2 ? 25.6 : 0) + 2, r * 18.3 + 2, 47, 14.5) }
    })),
    grass: lambert(paint(256, 256, pile('#3f7a48', ['#4d8d52', '#356a40', '#66a35a'], 9000))),
    hedge: lambert(paint(256, 256, pile('#2f6238', ['#3f7d46', '#24502e', '#5a9a50'], 7000))),
    paving: lambert(paint(128, 128, (c, w, h) => { c.fillStyle = '#b3ab9c'; c.fillRect(0, 0, w, h); c.strokeStyle = '#8b8477'; c.lineWidth = 5; c.strokeRect(0, 0, w, h) })),
  }
}
let made: ReturnType<typeof makeMaterials> | null = null
export const materials = () => (made ??= makeMaterials())

/** u runs along the snake, v round it, with its back at v = 0.5 */
export function skinTexture(skin: Skin): THREE.CanvasTexture {
  return paint(256, 128, (c, w, h) => {
    c.fillStyle = skin.base; c.fillRect(0, 0, w, h)
    c.fillStyle = skin.mark
    if (skin.pattern === 'bands') for (const x of [20, 148]) { c.fillRect(x, 0, 52, h); c.fillStyle = skin.belly; c.fillRect(x - 9, 0, 9, h); c.fillRect(x + 52, 0, 9, h); c.fillStyle = skin.mark }
    if (skin.pattern === 'stripe') { c.fillRect(0, h / 2 - 9, w, 18); c.fillRect(0, h / 2 - 32, w, 6); c.fillRect(0, h / 2 + 26, w, 6) }
    if (skin.pattern === 'saddles') for (const x of [64, 192]) { c.beginPath(); c.ellipse(x, h / 2, 40, 27, 0, 0, 7); c.fill(); c.fillStyle = skin.base; c.beginPath(); c.ellipse(x, h / 2, 21, 12, 0, 0, 7); c.fill(); c.fillStyle = skin.mark }
    if (skin.pattern === 'diamonds') for (const x of [0, 64, 128, 192, 256]) { c.beginPath(); c.moveTo(x - 30, h / 2); c.lineTo(x, h / 2 - 25); c.lineTo(x + 30, h / 2); c.lineTo(x, h / 2 + 25); c.fill() }
    if (skin.pattern === 'spots') for (let i = 0; i < 8; i++) { c.beginPath(); c.arc(i * 32 + 16, h / 2 + (i % 2 ? 17 : -17), 10 + (i % 3) * 2, 0, 7); c.fill() }
    c.fillStyle = skin.belly; c.fillRect(0, 0, w, 24); c.fillRect(0, h - 24, w, 24)
    // Scales
    c.fillStyle = '#00000014'
    for (let x = 0; x < w; x += 8) for (let y = 0; y < h; y += 8) c.fillRect(x + (y % 16 ? 4 : 0), y, 3, 3)
  }, 0.02)
}
