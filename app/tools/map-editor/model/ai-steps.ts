import { ROUTES } from './routes'

/** What a step of an AI is called where it can be undone. The same names as when a person does it. */
export const AI_STEPS = {
  raise: 'Raise land',
  lower: 'Lower land',
  level: 'Flatten land',
  smooth: 'Smooth land',
  roughen: 'Roughen land',
  terrace: 'Terraces',
  rain: 'Rain',
  erode: 'Let land slide',
  shore: 'Shore',
  look: 'Paint place',
  ground: 'Paint ground',
  biome: 'Paint biome',
  topology: 'Paint topology',
  water: 'Paint water',
  hole: 'Paint holes',
  place: 'Place',
  scatter: 'Scatter',
  move: 'Move',
  path: 'Change path',
  pathGone: 'Delete path',
  wire: 'Connect',
  wireGone: 'Delete wire',
  options: 'Change behavior',
  loot: 'Change loot',
  shop: 'Change shop',
  ship: 'Draw ship route',
  patrol: 'Draw patrol',
  patrolChange: 'Change patrol',
  rules: 'Change rules',
  zone: 'Draw zone',
  zoneChange: 'Change zone',
  gone: 'Delete',
} as const

export function drawStep(kind: keyof typeof ROUTES) {
  const { label } = ROUTES[kind]
  return `Draw ${label.toLowerCase()}`
}
export const stampStep = (name: string) => `Stamp ${name.toLowerCase()}`
export const removeStep = (keys: number) => (keys === 1 ? 'Delete object' : `Delete ${keys} objects`)
