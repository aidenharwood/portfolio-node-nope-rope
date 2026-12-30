export interface PropDef { name: string; size: readonly [number, number, number]; mass: number; snack?: number; breaks?: number; swallow?: boolean; round?: boolean }
export const PROPS = {
  mouse: { name: 'Frozen mouse', size: [0.09, 0.07, 0.17], mass: 0.1, snack: 1, swallow: true },
  egg: { name: 'Egg', size: [0.08, 0.1, 0.08], mass: 0.07, snack: 1, swallow: true, round: true },
  rat: { name: 'Jumbo rat', size: [0.13, 0.1, 0.24], mass: 0.3, snack: 2, swallow: true },
  key: { name: 'Front door key', size: [0.18, 0.17, 0.18], mass: 0.15, swallow: true },
  mug: { name: 'Mug', size: [0.1, 0.11, 0.1], mass: 0.25, breaks: 3.2 },
  vase: { name: 'Vase', size: [0.14, 0.3, 0.14], mass: 0.5, breaks: 2.4 },
  dog: { name: 'China dog', size: [0.12, 0.2, 0.18], mass: 0.4, breaks: 2.6 },
  plate: { name: 'Plate', size: [0.22, 0.03, 0.22], mass: 0.3, breaks: 2.8 },
  book: { name: 'Book', size: [0.16, 0.04, 0.22], mass: 0.4 },
  tin: { name: 'Tin of beans', size: [0.09, 0.12, 0.09], mass: 0.4 },
  remote: { name: 'Remote', size: [0.06, 0.03, 0.2], mass: 0.15 },
  duck: { name: 'Rubber duck', size: [0.13, 0.12, 0.14], mass: 0.08 },
  slipper: { name: 'Slipper', size: [0.11, 0.08, 0.27], mass: 0.2 },
  ball: { name: 'Ball', size: [0.22, 0.22, 0.22], mass: 0.12, round: true },
  box: { name: 'Cardboard box', size: [0.42, 0.32, 0.36], mass: 1.2 },
} as const satisfies Record<string, PropDef>
export type PropKind = keyof typeof PROPS
export const propDef = (kind: PropKind): PropDef => PROPS[kind]
export const ORNAMENTS: PropKind[] = ['mug', 'vase', 'dog', 'plate', 'book', 'tin', 'mug', 'book', 'remote', 'duck', 'vase']
