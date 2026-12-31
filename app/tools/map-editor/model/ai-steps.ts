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
} as const

export const stampStep = (name: string) => `Stamp ${name.toLowerCase()}`
export const removeStep = (keys: number) => (keys === 1 ? 'Delete object' : `Delete ${keys} objects`)
