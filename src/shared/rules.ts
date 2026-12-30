import type { Rng } from './rng.ts'
import { shuffle } from './rng.ts'
import { MAX_NODES } from './snake.ts'

export const MAX_CREW = 6
export const NAME_LENGTH = 14

export interface Skin { name: string; base: string; mark: string; belly: string; pattern: 'bands' | 'saddles' | 'stripe' | 'diamonds' | 'spots' }
export const SKINS: Skin[] = [
  { name: 'Lime', base: '#b6e034', mark: '#3e7a2a', belly: '#f2f7c4', pattern: 'saddles' },
  { name: 'Coral', base: '#ff6a4d', mark: '#2b1d24', belly: '#ffd9a8', pattern: 'bands' },
  { name: 'Violet', base: '#9b6bff', mark: '#ffd84a', belly: '#e4d6ff', pattern: 'diamonds' },
  { name: 'Sky', base: '#48c4f0', mark: '#1b4f8f', belly: '#d5f4ff', pattern: 'stripe' },
  { name: 'Banana', base: '#ffd23f', mark: '#fff6d8', belly: '#fffbe6', pattern: 'spots' },
  { name: 'Bubblegum', base: '#ff8cc0', mark: '#b32b73', belly: '#ffe1ee', pattern: 'saddles' },
  { name: 'Milk', base: '#f4efe4', mark: '#c4392f', belly: '#ffffff', pattern: 'bands' },
  { name: 'Midnight', base: '#56659c', mark: '#5cf0cc', belly: '#c3cdf0', pattern: 'diamonds' },
]

export const SHOUTS = ['This way!', 'He’s coming!', 'Help!', 'Be a rope!'] as const

/** What a snake can pick up when it sheds its skin */
export type PerkKind = 'long' | 'spine' | 'jaw' | 'belly' | 'butter' | 'actor' | 'rattle'
export interface Perk { name: string; does: string; max: number }
export const PERKS: Record<PerkKind, Perk> = {
  long: { name: 'Longer', does: '40 cm more snake', max: 4 },
  spine: { name: 'Backbone', does: 'Rear up higher', max: 3 },
  jaw: { name: 'Strong jaw', does: 'Pull half as hard again', max: 3 },
  belly: { name: 'Stretchy belly', does: 'Swallow one more thing', max: 3 },
  butter: { name: 'Buttered', does: 'Faster, for longer', max: 3 },
  actor: { name: 'Method actor', does: 'A more convincing rope', max: 3 },
  rattle: { name: 'Rattle', does: 'Your hiss carries much further', max: 2 },
}
export type Perks = Partial<Record<PerkKind, number>>
export const has = (perks: Perks, kind: PerkKind) => perks[kind] ?? 0

export const lengthOf = (perks: Perks) => Math.min(MAX_NODES, 22 + has(perks, 'long') * 4)
export const liftOf = (perks: Perks) => 0.45 + 0.06 * has(perks, 'spine')
export const paceOf = (perks: Perks) => 1 + 0.08 * has(perks, 'butter')
export const puffOf = (perks: Perks) => 4 + 1.5 * has(perks, 'butter')
export const jawOf = (perks: Perks) => 1 + 0.5 * has(perks, 'jaw')
export const bellyOf = (perks: Perks) => 2 + has(perks, 'belly')

export function offerFor(perks: Perks, rng: Rng): PerkKind[] {
  return shuffle(rng, (Object.keys(PERKS) as PerkKind[]).filter((k) => has(perks, k) < PERKS[k].max)).slice(0, 3)
}

export const nightSeconds = (night: number) => (night >= 3 ? 390 : 330)
export const snackGoal = (crew: number, night: number) => 1 + crew + Math.min(3, Math.floor(night / 2))

export type TaskKind = 'bolt' | 'wires' | 'key'
export const tasksFor = (night: number): TaskKind[] => (night === 1 ? ['key', 'bolt'] : night === 2 ? ['wires', 'bolt'] : ['key', 'wires', 'bolt'])
/** Metres between the bare wires: more than any one snake once there's a crew */
export const wireGap = (crew: number) => (crew <= 1 ? 1.5 : crew === 2 ? 2.7 : 3.5)
export const boltNeeds = (crew: number) => (crew <= 1 ? 1 : crew <= 3 ? 2 : 3)
