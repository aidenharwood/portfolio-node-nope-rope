import type { Vec } from './house.ts'
import type { PropKind } from './props.ts'
import type { PerkKind, Perks, TaskKind } from './rules.ts'
import type { Grab } from './grab.ts'

export type { Vec }
/** Waiting in the snake room, out at night, or the morning after */
export type Phase = 'den' | 'night' | 'results'

export type ClientMessage =
  | { t: 'create'; name: string; skin: number }
  | { t: 'join'; code: string; name: string; skin: number }
  | { t: 'leave' }
  /** Inputs from sequence number s on, each [keys, yaw, pitch] */
  | { t: 'in'; s: number; i: [number, number, number][] }
  /** Take hold of whatever is nearest, or let go */
  | { t: 'mouth' } | { t: 'tail' }
  /** Swallow what's in your mouth, or cough up the last thing you swallowed */
  | { t: 'gulp' }
  | { t: 'lunge' } | { t: 'hiss' }
  | { t: 'shout'; n: number }
  | { t: 'start' } | { t: 'next' }
  | { t: 'pick'; kind: PerkKind }

export interface PlayerInfo {
  id: number; name: string; skin: number; perks: Perks
  /** Choices still to make, and what's on offer for the next one */
  owed: number; offer: PerkKind[]
}

export interface RoomInfo {
  code: string; phase: Phase; night: number; seed: number; host: number; players: PlayerInfo[]
  tasks: TaskKind[]
  /** The bare wires, when there are any */
  plates: Vec[]
  goal: number
}

export interface PropInfo { id: number; kind: PropKind }

export interface Award { title: string; who: number; detail: string }
export interface Results {
  passed: boolean; reason: string; night: number; out: number[]; snacks: number; goal: number; sheds: number; awards: Award[]
}

export type Knock = { e: 'knock'; kind: PropKind; at: Vec; hard: number }
export type GameEvent =
  | Knock
  | { e: 'smash'; kind: PropKind; at: Vec }
  | { e: 'thud'; at: Vec; hard: number }
  | { e: 'grab'; who: number; what: number; tail: boolean }
  | { e: 'miss'; who: number }
  | { e: 'gulp'; who: number; kind: PropKind }
  | { e: 'cough'; who: number; kind: PropKind }
  | { e: 'lunge'; who: number }
  | { e: 'hiss'; who: number }
  | { e: 'shout'; who: number; n: number }
  | { e: 'glass'; tank: number; open: boolean }
  | { e: 'door'; at: Vec; by: number }
  | { e: 'task'; task: TaskKind; at: Vec }
  | { e: 'zap'; who: number[]; at: Vec }
  | { e: 'free'; at: Vec }
  | { e: 'say'; text: string; at: Vec; loud: boolean }
  | { e: 'spotted'; who: number }
  | { e: 'fooled'; who: number }
  | { e: 'caught'; who: number; at: Vec }
  | { e: 'boxed'; who: number }
  | { e: 'trip'; who: number; at: Vec }
  | { e: 'bitten'; who: number; at: Vec }
  | { e: 'meow'; at: Vec; who: number }
  | { e: 'out'; who: number }

/** In its own control, dangling from Keith, or limp */
export const FREE = 0, HELD = 1, LIMP = 2
export type Mode = typeof FREE | typeof HELD | typeof LIMP

/** [id, mode, how suspicious Keith is of it 0 to 100, keys, joints with a lump, mouth, tail, joints] */
export type SnakeRow = [number, Mode, number, number, number[], Grab | 0, Grab | 0, string]
/** [id, x, y, z, qx, qy, qz, qw] */
export type PropRow = number[]

export const KEITH_STATES = ['telly', 'walk', 'look', 'squint', 'chase', 'carry', 'down', 'hop'] as const
export type KeithState = (typeof KEITH_STATES)[number]
export const CAT_STATES = ['sleep', 'stroll', 'stalk', 'play', 'flee'] as const
export type CatState = (typeof CAT_STATES)[number]

/** Everything of your own snake's that the next step depends on */
export interface Mine { phase: number; puff: number; winded: boolean; lunge: number; load: number; p: string; v: string }

export interface Snapshot {
  t: 'snap'
  /** Simulation tick */
  k: number
  /** Last input of yours that counted */
  a: number
  m: Mine
  s: SnakeRow[]
  /** Only the things that moved */
  i: PropRow[]
  /** [x, z, yaw, state], or empty when he isn't about */
  g: number[]
  c: number[]
  /** Which gates are open, one bit each */
  o: number
  /** Seconds until sunrise */
  l: number
  /** How far along each task is, 0 to 1, in the room's order */
  w: number[]
  /** Snacks swallowed or carried out so far */
  f: number
  dark: boolean
  ev: GameEvent[]
}

export type ServerMessage =
  | { t: 'joined'; you: number }
  | { t: 'room'; room: RoomInfo }
  | { t: 'props'; props: PropInfo[]; rows: PropRow[] }
  | Snapshot
  | { t: 'results'; results: Results }
  | { t: 'error'; text: string }
