import type { KeyGroup } from '../../map-editor/ui/keys'

/** The list in the Keys panel. */
export const MOUSE_KEYS: KeyGroup[] = [
  { name: 'Looking around', keys: [
    ['Drag', 'Move the map'], ['Right button', 'Look around'], ['Alt + drag', 'Go around the middle'], ['Middle button', 'Move the view'], ['Wheel', 'Zoom to the pointer'], ['W A S D', 'Fly. Shift is faster, Ctrl with the right button much slower'], ['E, Q', 'Up and down'], ['Right button + wheel', 'Set how fast that is'], ['Home', 'See the whole map'], ['Ctrl Shift 1 to 9', 'Keep this view under a number'], ['Shift 1 to 9', 'Go back to that view'],
  ] },
  { name: 'Showing things', keys: [
    ['M', 'The whole map, with its tunnels and the deep sea. Click a place to go there'], ['Shift L', 'What happens on the server, live'], ['Shift K', 'What players say'], ['Shift F', 'Effects and movement'], ['Shift H', 'Height lines'], ['Shift N', 'Monument names'], ['Shift V', 'Volumes and triggers'], ['N', 'What is around the camera, by kind'], ['H R , C ?', 'Monuments, demos, settings, clothes, keys'], ['Shift R', 'Record a demo, and stop'], ['Tab', 'Hide the panels and bring them back, after a click on the map'], ['F, F11', 'Fill the screen'],
  ] },
  { name: 'While a demo plays', keys: [['Space', 'Pause and go on'], ['Left, Right', '10 seconds back or on. A and D still fly']] },
  { name: 'Walking', note: 'The keys work after a click on the map. Ctrl and W together close a browser tab, so crouch with C to walk, or fill the screen first.', keys: [
    ['G', 'Start and stop. The body stays there, to compare heights with'], ['W A S D', 'Walk. Shift runs, Space jumps or swims up'], ['C, left Ctrl', 'Crouch'], ['E', 'Open doors'], ['L', 'Light'], ['O', 'Fly through anything'], ['Tab', 'Change clothes'], ['M', 'The map'], ['Esc', 'Let go of the mouse'],
  ] },
]

/** Only for those who may change entities. */
export const EDIT_KEYS: KeyGroup = { name: 'Editing entities', note: 'While you edit, the letters pick tools. Hold the right button to fly.', keys: [
  ['T', 'Start and stop'], ['O', 'Everything the server can spawn'], ['Click', 'Select. Shift adds, Ctrl adds and takes out, again takes what is behind'], ['Drag', 'Select all in a box'], ['W E R', 'Move, turn, scale'], ['Shift + arrows', 'Pull out a copy'], ['Ctrl while moving', 'To the surface under the pointer. Shift tilts it too'], ['0 to 9 while moving', 'Type how far'], ['N', 'Snap to even steps'], ['J', 'Snap to objects'], ['Z, X', 'Where the arrows are, and which way they point'], ['Ctrl + arrows, Page up and down', 'Move by a step'], ['End', 'To the ground'], ['Ctrl D', 'Duplicate'], ['Del', 'Remove'], ['Ctrl Z, Ctrl Y', 'Undo, redo'], ['F', 'Look at it'], ['Shift + wheel', 'Turn what you are about to spawn'], ['Esc, right button', 'Let go of it'],
] }

export const SHOWCASE_KEYS: KeyGroup = { name: 'Showcase', keys: [['Y', 'Open and close it'], ['Ctrl Z, Ctrl Y', 'Undo and redo changes to shots and scenes'], ['Del, F2', 'Delete or rename what is picked in the strip'], ['Click the map, Esc', 'Stop a scene that plays']] }

/** While pictures and videos are set up. */
export const showcaseHints = (isPlaying: boolean): [string, string][] =>
  isPlaying ? [['Click the map', 'to stop']] : [['Right button', 'look around'], ['W A S D', 'fly'], ['Middle button', 'move the view'], ['Wheel', 'zoom'], ['Alt drag', 'go around'], ['Ctrl Z', 'undo'], ['Y', 'close']]

/** The same while somebody edits. */
export function editHints(isPlacing: boolean, hasSelection: boolean): [string, string][] {
  if (isPlacing) return [['Click', 'spawn it'], ['Click + drag', 'say which way it faces'], ['Shift + wheel', 'turn'], ['N', 'snap'], ['J', 'snap to objects'], ['Esc', 'done']]
  if (hasSelection) return [['W E R', 'move, turn, scale'], ['Shift + arrows', 'copy'], ['Ctrl', 'to the surface'], ['Del', 'remove'], ['Ctrl Z', 'undo'], ['F', 'look at it'], ['Right button', 'look around and fly']]
  return [['Click', 'select'], ['Drag', 'select all in a box'], ['O', 'spawn'], ['Right button', 'look around and fly'], ['Middle button', 'move the view'], ['T', 'stop editing']]
}

export const TOUCH_KEYS: KeyGroup[] = [{ name: 'Looking around', keys: [['One finger', 'Move the map'], ['Pinch', 'Zoom'], ['Twist', 'Turn']] }]

/** What the mouse and the keys do right now, for the line at the bottom. */
export function hintsFor(isWalking: boolean, isNoclip: boolean, isDemo = false): [string, string][] {
  if (isNoclip) return [['W A S D', 'fly through anything'], ['Shift', 'faster'], ['Space', 'up'], ['C', 'slower'], ['L', 'light'], ['O', 'walk again'], ['G', 'stop walking']]
  if (isWalking) return [['W A S D', 'walk'], ['Shift', 'run'], ['Space', 'jump'], ['C', 'crouch'], ['L', 'light'], ['E', 'open doors'], ['Tab', 'clothes'], ['O', 'noclip'], ['G', 'step out of the body']]
  if (isDemo) return [['Space', 'pause and go on'], ['Left, Right', '10 seconds back or on'], ['Drag', 'move the map'], ['Right button', 'look around'], ['W A S D', 'fly']]
  return [['Drag', 'move the map'], ['Right button', 'look around'], ['W A S D', 'fly'], ['Wheel', 'zoom'], ['M', 'whole map'], ['G', 'walk']]
}
