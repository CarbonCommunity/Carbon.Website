import { reactive } from 'vue'

/** What the handles go by while they move, turn and scale things. */
export const newSnap = () => reactive({ isOn: false, move: 1, turn: 15, scale: 0.1, pivot: 'pivot' as 'pivot' | 'center', space: 'global' as 'global' | 'local' | 'grid', followsGround: false, leans: false, toObjects: false })
export type Snap = ReturnType<typeof newSnap>

export type HandleMode = 'move' | 'turn' | 'scale'
