import type { Editor, ToolId } from '../editor'
import type { GridName } from '../model/grids'
import type { WindowId, Workspace } from '../ui/workspace'

/** What to do with the mouse and the keys, as a small picture. */
export interface Act {
  mouse?: 'left' | 'right' | 'wheel' | 'move'
  isDrag?: boolean
  keys?: string[]
}

/** What happened since a step began. */
export interface Since {
  /** How far the camera turned (radians), flew and walked (metres). */
  turned: number
  flown: number
  walked: number
  /** Grids a finished stroke changed. */
  grids: Set<GridName>
  /** Seconds a brush was at work, and whether Shift or Alt was down at the last press. */
  brushed: number
  hadShift: boolean
  hadAlt: boolean
  /** Objects, roads and routes that are new or were changed. */
  added: number
  changed: number
  drawn: number
  bent: number
  /** How often the material of the Build tool changed. */
  looks: number
  undone: boolean
  saved: boolean
  /** Something was kept as a prefab of one's own, and one of those went into the rules of new maps. */
  kept: boolean
  planned: boolean
  /** Another map was opened or made. */
  opened: boolean
}

export interface Scene {
  editor: Editor
  workspace: Workspace
  isWalking: boolean
  /** The start screen is over the map. */
  isStarting: boolean
  hasFiles: boolean
  since: Since
  openFiles: () => void
}

/** What to do right now. It is asked for again and again, so a step can say what is still in the way. */
export interface Ask {
  text: string
  act?: Act
  /** What to put a ring around: the first of these selectors that can be seen. */
  at?: string
  /** For when a click here is easier than explaining where to find it. */
  help?: { name: string; run: () => void }
}

export interface Step {
  title: string
  /** The tool it needs. As long as another one is on, it asks for this one first. */
  tool?: ToolId
  /** It is done on the start screen, which shows it then. */
  isAtStart?: boolean
  /** What it says, in the order people need it. The tutorials show this too, without a map. */
  texts: string[]
  /** Which of its texts counts right now, or what else is in the way. */
  ask: (scene: Scene, texts: string[]) => Ask
  /** From 0 to 1, where 1 is done. */
  done: (scene: Scene) => number
  /** Whether this step makes sense here. */
  fits?: (scene: Scene) => boolean
  /** What the button says that leaves it out. */
  skip?: string
}

export interface Lesson {
  id: string
  name: string
  about: string
  /** The tool it is about. */
  tool?: ToolId
  steps: Step[]
}

const yes = (is: unknown) => (is ? 1 : 0)
const button = (id: string) => `[data-guide="${id}"]`
const inWindow = (id: WindowId, selector = '') => `[data-window="${id}"] ${selector}`.trim()

/** The tools that lessons use, with their keys. */
const NAMES: Partial<Record<ToolId, [name: string, key: string]>> = { select: ['Select', 'V'], place: ['Place', 'P'], build: ['Build', 'A'], sculpt: ['Shape', 'T'], paint: ['Paint', 'B'], paths: ['Roads', 'L'], logic: ['Logic', 'I'] }

function pick(tool: ToolId): Ask {
  const [name, key] = NAMES[tool]!
  return { text: `Pick ${name} at the left, or press ${key}.`, act: { keys: [key] }, at: button(`tool-${tool}`) }
}

/** The tool first, when another one is on. */
const using = ({ editor }: Scene, tool: ToolId, then: Ask): Ask => (editor.tool.value === tool ? then : pick(tool))

/** The panel first, when it is closed, folded or hidden. */
function showing({ workspace }: Scene, id: WindowId, name: string, then: Ask): Ask {
  return workspace.isSeen(id) ? then : { text: `This needs ${name}, which is closed.`, at: `${button('menu-windows')}, ${button(id === 'prefabs' ? 'panel-prefabs' : 'menu')}`, help: { name: `Open ${name}`, run: () => workspace.open(id) } }
}

/** Something in the panel of the tool. */
const inPanel = (x: Scene, selector: string, then: Ask) => showing(x, 'tool', 'the tool’s panel', { ...then, at: inWindow('tool', selector) })

/** Drawing first, when it was stopped halfway. */
const drawing = (x: Scene, isDrawing: boolean, then: Ask): Ask => (isDrawing ? then : inPanel(x, '.button.primary', { text: 'Drawing was stopped. Press the green button to start again.' }))

const inPrefabs = (x: Scene, text: string) => showing(x, 'prefabs', 'the prefabs', { text, at: inWindow('prefabs') })
const TO_START: Ask = { text: 'Open the start screen with Ctrl O.', act: { keys: ['Ctrl', 'O'] }, at: button('menu') }
/** The start screen first, when somebody went back to the map. */
const atStart = ({ isStarting }: Scene, then: Ask): Ask => (isStarting ? then : TO_START)

const isHolding = ({ editor }: Scene) => !!editor.place.path || !!editor.place.custom
const hasObjects = ({ editor }: Scene) => !!editor.document.value?.objects.size
const hasFiles = (x: Scene) => x.hasFiles
const FOUNDATION = 'assets/prefabs/building core/foundation/foundation.prefab'
const WALL = /\/wall[./]/

/** What can be placed is in Rust's own files. */
const openFiles = (text: string): Step => ({
  title: 'Open Rust’s models',
  fits: (x) => !x.hasFiles,
  texts: [text],
  ask: (x) => ({ text, help: { name: 'Open Rust’s folder', run: x.openFiles } }),
  done: (x) => yes(x.hasFiles),
})

export const LESSONS: Lesson[] = [
  {
    id: 'first',
    name: 'First steps',
    about: 'Everything you need to make a map, done on yours.',
    steps: [
      { title: 'Look around', texts: ['Hold the right mouse button on the map and move the mouse.'], ask: (_, [text]) => ({ text, act: { mouse: 'right', isDrag: true } }), done: ({ since }) => since.turned / 0.9 },
      { title: 'Fly', texts: ['Keep the right button down and hold W to fly ahead. A, S and D go the other ways, Shift is faster.'], ask: (_, [text]) => ({ text, act: { mouse: 'right', keys: ['W', 'A', 'S', 'D'] } }), done: ({ since }) => since.flown / 220 },
      {
        title: 'Raise a hill',
        tool: 'sculpt',
        texts: ['Pick Raise.', 'Hold the left button on the land and draw slowly over it. [ and ] make the brush smaller and larger.'],
        ask: (x, [brush, draw]) => (x.editor.sculpt.mode === 'raise' ? { text: draw, act: { mouse: 'left', isDrag: true } } : inPanel(x, button('sculpt-brush'), { text: brush })),
        done: ({ since, editor }) => (since.grids.has('height') && editor.sculpt.mode === 'raise' && since.brushed > 0.4 ? 1 : Math.min(0.8, since.brushed)),
      },
      {
        title: 'Smooth it',
        tool: 'sculpt',
        texts: ['Hold Shift and draw over your hill. That evens out bumps with every brush here.'],
        ask: (_, [text]) => ({ text, act: { mouse: 'left', isDrag: true, keys: ['Shift'] } }),
        done: ({ since, editor }) => yes(since.grids.has('height') && (since.hadShift || editor.sculpt.mode === 'smooth')),
      },
      {
        title: 'Paint the ground',
        tool: 'paint',
        texts: ['Pick Ground.', 'Pick a ground such as Rock or Snow, then draw on the map.'],
        ask: (x, [layer, draw]) => (x.editor.paint.layer === 'splat' ? inPanel(x, button('paint-ground'), { text: draw, act: { mouse: 'left', isDrag: true } }) : inPanel(x, button('paint-layers'), { text: layer })),
        done: ({ since }) => yes(since.grids.has('splat')),
      },
      { ...openFiles('Monuments, buildings and trees come from the folder Rust is installed in. They are read on this computer and never uploaded.'), skip: 'Go on without them' },
      {
        title: 'Place something',
        fits: hasFiles,
        texts: ['Click something in Prefabs at the bottom. Search for rock if you can’t decide.', 'Now click on the map, as often as you like. R turns it.'],
        ask: (x, [prefab, click]) => (isHolding(x) ? using(x, 'place', { text: click, act: { mouse: 'left' } }) : inPrefabs(x, prefab)),
        done: ({ since }) => yes(since.added),
      },
      {
        title: 'Move it',
        tool: 'select',
        fits: hasObjects,
        texts: ['Click something on the map to select it.', 'Drag one of the arrows. E turns it and R makes it larger, both the same way.'],
        ask: (x, [select, drag]) => (x.editor.selection.value.size ? { text: drag, act: { mouse: 'left', isDrag: true } } : { text: select, act: { mouse: 'left' } }),
        done: ({ since }) => yes(since.changed),
      },
      { title: 'Take it back', texts: ['Everything can be undone, hundreds of steps back. Press Ctrl Z, or the arrow at the top.'], ask: (_, [text]) => ({ text, act: { keys: ['Ctrl', 'Z'] }, at: button('undo') }), done: ({ since }) => yes(since.undone) },
      {
        title: 'Walk around',
        texts: ['See it the way players will. Press G to stand on the map.', 'Look with the mouse and walk with W A S D. Shift runs, Space jumps.'],
        ask: (x, [land, walk]) => (x.isWalking ? { text: walk, act: { keys: ['W', 'A', 'S', 'D'] } } : { text: land, act: { keys: ['G'] }, at: button('walk') }),
        done: ({ since }) => since.walked / 7,
      },
      {
        title: 'Save',
        skip: 'I’ll save later',
        texts: ['Press G again to get back to the tools.', 'This browser keeps your map by itself. Save writes the file your server needs.'],
        ask: (x, [back, save]) => (x.isWalking ? { text: back, act: { keys: ['G'] } } : { text: save, act: { keys: ['Ctrl', 'S'] }, at: button('save') }),
        done: ({ since }) => yes(since.saved),
      },
    ],
  },
  {
    id: 'select',
    name: 'Selecting and moving',
    about: 'Handles, copies and going around things.',
    tool: 'select',
    steps: [
      { title: 'Select something', tool: 'select', fits: hasObjects, texts: ['Click something on the map. Dragging a box selects several, Shift adds more.'], ask: (_, [text]) => ({ text, act: { mouse: 'left' } }), done: ({ editor }) => yes(editor.selection.value.size) },
      { title: 'Go to it', fits: hasObjects, texts: ['Press F to look at it, then hold Alt and drag to go around it.'], ask: (_, [text]) => ({ text, act: { mouse: 'left', isDrag: true, keys: ['Alt'] } }), done: ({ since }) => (since.hadAlt ? since.turned / 1 : 0) },
      {
        title: 'Turn it',
        fits: hasObjects,
        texts: ['Press E for the rings that turn it. W is for moving, R for the size.', 'Drag one of the rings.'],
        ask: (x, [rings, drag]) => (x.editor.gizmo.value === 'turn' ? { text: drag, act: { mouse: 'left', isDrag: true } } : { text: rings, act: { keys: ['E'] }, at: button('handle-turn') }),
        done: ({ since, editor }) => yes(since.changed && editor.gizmo.value === 'turn'),
      },
      { title: 'Make a copy', fits: hasObjects, texts: ['Ctrl D makes a copy in the same place. Drag it away with W.'], ask: (_, [text]) => ({ text, act: { keys: ['Ctrl', 'D'] } }), done: ({ since }) => yes(since.added) },
    ],
  },
  {
    id: 'place',
    name: 'Placing',
    about: 'One at a time, or many at once.',
    tool: 'place',
    steps: [
      openFiles('What can be placed comes from the folder Rust is installed in.'),
      { title: 'Pick a tree or a rock', fits: hasFiles, texts: ['Click it in Prefabs at the bottom. You can also drag it onto the map right away.'], ask: (x, [text]) => inPrefabs(x, text), done: (x) => yes(isHolding(x)) },
      { title: 'Place it', fits: hasFiles, texts: ['Click on the map. R turns it before you do.'], ask: (x, [text]) => (isHolding(x) ? { text, act: { mouse: 'left', keys: ['R'] } } : inPrefabs(x, 'Pick something in Prefabs first.')), done: ({ since }) => yes(since.added) },
      {
        title: 'Scatter many',
        fits: hasFiles,
        texts: ['Pick Scatter.', 'Hold the left button and draw. Least distance and How many decide how close they stand.'],
        ask: (x, [way, draw]) => {
          if (!isHolding(x)) return inPrefabs(x, 'Pick something in Prefabs first.')
          return x.editor.place.isScatter ? { text: draw, act: { mouse: 'left', isDrag: true } } : inPanel(x, button('place-way'), { text: way })
        },
        done: ({ since, editor }) => (editor.place.isScatter ? since.added / 5 : 0),
      },
    ],
  },
  {
    id: 'build',
    name: 'Building bases',
    about: 'The building plan and the hammer, as in the game.',
    tool: 'build',
    steps: [
      openFiles('The building blocks come from the folder Rust is installed in.'),
      {
        title: 'Put a foundation down',
        tool: 'build',
        fits: hasFiles,
        texts: ['Take the foundation.', 'Click on flat ground. Shift and the wheel raise it before you do.'],
        ask: ({ editor: { build } }, [take, click]) => (build.state.path === FOUNDATION && build.state.mode === 'plan' ? { text: click, act: { mouse: 'left' } } : { text: take, help: { name: 'Take the foundation', run: () => build.take(FOUNDATION) } }),
        done: ({ since }) => yes(since.added),
      },
      { title: 'Pick a wall from the menu', tool: 'build', fits: hasFiles, texts: ['A right click on the map opens the menu of all blocks.', 'Move onto the wall and click.'], ask: (x, [menu, wall]) => (x.editor.build.wheel.value ? { text: wall, act: { mouse: 'left' } } : { text: menu, act: { mouse: 'right' } }), done: ({ editor }) => yes(WALL.test(editor.build.state.path)) },
      { title: 'Change what it is made of', tool: 'build', fits: hasFiles, texts: ['Q and E go through all materials and skins, also while the menu is open.'], ask: (_, [text]) => ({ text, act: { keys: ['Q', 'E'] } }), done: ({ since }) => yes(since.looks) },
      { title: 'Build on the foundation', tool: 'build', fits: hasFiles, texts: ['Point at an edge of the foundation. Once the wall stands there, click.'], ask: (_, [text]) => ({ text, act: { mouse: 'left' } }), done: ({ since }) => yes(since.added) },
      {
        title: 'Take the hammer',
        tool: 'build',
        fits: hasFiles,
        texts: ['Pick Hammer.', 'Click a block to change it into the material you picked. A right click on one can also turn it or take it away.'],
        ask: (x, [hammer, click]) => (x.editor.build.state.mode === 'hammer' ? { text: click, act: { mouse: 'left' } } : inPanel(x, button('build-hold'), { text: hammer })),
        done: ({ since, editor }) => yes(editor.build.state.mode === 'hammer' && (since.changed || since.bent)),
      },
    ],
  },
  {
    id: 'shape',
    name: 'Shaping the land',
    about: 'Flat places, slopes and rough ground.',
    tool: 'sculpt',
    steps: [
      { title: 'Lower and raise', tool: 'sculpt', texts: ['Hold Ctrl while you draw. The brush then does the opposite, so Raise digs.'], ask: (_, [text]) => ({ text, act: { mouse: 'left', isDrag: true, keys: ['Ctrl'] } }), done: ({ since }) => yes(since.grids.has('height')) },
      {
        title: 'Make a flat place',
        tool: 'sculpt',
        texts: ['Pick Flatten.', 'Press where the height is right, then draw around it.'],
        ask: (x, [brush, draw]) => (x.editor.sculpt.mode === 'flatten' ? { text: draw, act: { mouse: 'left', isDrag: true } } : inPanel(x, button('sculpt-brush'), { text: brush })),
        done: ({ since, editor }) => yes(since.grids.has('height') && editor.sculpt.mode === 'flatten'),
      },
      {
        title: 'Build a ramp',
        tool: 'sculpt',
        texts: ['Pick Ramp.', 'Drag from the foot of a hill to its top and let go.'],
        ask: (x, [brush, drag]) => (x.editor.sculpt.mode === 'ramp' ? { text: drag, act: { mouse: 'left', isDrag: true } } : inPanel(x, button('sculpt-brush'), { text: brush })),
        done: ({ since, editor }) => yes(since.grids.has('height') && editor.sculpt.mode === 'ramp'),
      },
    ],
  },
  {
    id: 'paint',
    name: 'Painting',
    about: 'Grounds, topology and painting by rules.',
    tool: 'paint',
    steps: [
      {
        title: 'Paint a ground',
        tool: 'paint',
        texts: ['Pick Ground.', 'Pick a ground and draw on the map.'],
        ask: (x, [layer, draw]) => (x.editor.paint.layer === 'splat' ? inPanel(x, button('paint-ground'), { text: draw, act: { mouse: 'left', isDrag: true } }) : inPanel(x, button('paint-layers'), { text: layer })),
        done: ({ since }) => yes(since.grids.has('splat')),
      },
      { title: 'Pick up a ground', tool: 'paint', texts: ['Hold Alt and click anywhere on the map. The brush takes what is there.'], ask: (_, [text]) => ({ text, act: { mouse: 'left', keys: ['Alt'] } }), done: ({ since }) => yes(since.hadAlt) },
      { title: 'See the topology', tool: 'paint', texts: ['Pick Topology. It tells the game what a place is: a beach, a forest, a road. What spawns goes by it.'], ask: (x, [text]) => inPanel(x, button('paint-layers'), { text }), done: ({ editor }) => yes(editor.paint.layer === 'topology') },
      {
        title: 'Paint some',
        tool: 'paint',
        texts: ['Pick one in the list and draw it on the map. With Ctrl it goes away again.'],
        ask: (x, [draw]) => (x.editor.paint.layer === 'topology' ? inPanel(x, button('paint-topology'), { text: draw, act: { mouse: 'left', isDrag: true } }) : inPanel(x, button('paint-layers'), { text: 'Pick Topology.' })),
        done: ({ since }) => yes(since.grids.has('topology')),
      },
      { title: 'Keep to some places', tool: 'paint', texts: ['Turn on Limit where. The brush then only works at the heights and slopes you set. Further down, Paint by rules does the whole map.'], ask: (x, [text]) => inPanel(x, '', { text }), done: ({ editor }) => yes(editor.limits.isOn) },
    ],
  },
  {
    id: 'roads',
    name: 'Roads',
    about: 'Draw one, then change its way.',
    tool: 'paths',
    steps: [
      { title: 'Start a road', tool: 'paths', texts: ['Pick what it should be, then press the green button.'], ask: (x, [text]) => inPanel(x, '.button.primary', { text }), done: ({ editor }) => yes(editor.route.isDrawing) },
      { title: 'Click its way', tool: 'paths', texts: ['Click four places on the land. Backspace takes the last one back.'], ask: (x, [text]) => drawing(x, x.editor.route.isDrawing, { text, act: { mouse: 'left' } }), done: ({ editor, since }) => (since.drawn ? 1 : editor.route.points / 4) },
      { title: 'Finish it', tool: 'paths', texts: ['Press Enter. The land underneath evens out and gets painted.'], ask: (x, [text]) => drawing(x, x.editor.route.isDrawing, { text, act: { keys: ['Enter'] } }), done: ({ since }) => yes(since.drawn) },
      { title: 'Bend it', texts: ['Click the road to see its points.', 'Drag one of its points. The land follows.'], ask: (x, [road, drag]) => (x.editor.route.key === null ? { text: road, act: { mouse: 'left', isDrag: false } } : { text: drag, act: { mouse: 'left', isDrag: true } }), done: ({ since }) => yes(since.bent) },
    ],
  },
  {
    id: 'logic',
    name: 'Logic',
    about: 'A route for the cargo ship. The other tabs work alike.',
    tool: 'logic',
    steps: [
      { title: 'Open the ship’s route', tool: 'logic', texts: ['Pick Cargo ship. What you set up here needs a server with Carbon, others ignore it.'], ask: (x, [text]) => inPanel(x, button('logic-parts'), { text }), done: ({ editor }) => yes(editor.tool.value === 'logic' && editor.logic.tab === 'cargo') },
      { title: 'Start drawing', tool: 'logic', texts: ['Press the green button.'], ask: (x, [text]) => inPanel(x, '.button.primary', { text }), done: ({ editor }) => yes(editor.logic.isDrawing) },
      { title: 'Click around the island', tool: 'logic', texts: ['Click four places on the water, well away from land. The ship is 150 m long.'], ask: (x, [text]) => drawing(x, x.editor.logic.isDrawing, { text, act: { mouse: 'left' } }), done: ({ editor, since }) => (since.drawn ? 1 : editor.logic.points / 4) },
      { title: 'Finish it', tool: 'logic', texts: ['Press Enter. The end joins the start by itself.'], ask: (x, [text]) => drawing(x, x.editor.logic.isDrawing, { text, act: { keys: ['Enter'] } }), done: ({ since }) => yes(since.drawn) },
    ],
  },
  {
    id: 'monuments',
    name: 'Your own monuments',
    about: 'Build one once, and new maps find a place for it by themselves.',
    steps: [
      openFiles('To put a monument on a new map, the editor needs the folder Rust is installed in.'),
      { title: 'Build it', fits: (x) => !hasObjects(x), texts: ['Put your monument together on any map, out of prefabs or as a base.'], ask: (x, [text]) => inPrefabs(x, text), done: ({ since }) => since.added / 3 },
      { title: 'Select all of it', tool: 'select', texts: ['Drag a box around what you built. To try it out, a few things that stand together are enough.'], ask: (_, [text]) => ({ text, act: { mouse: 'left', isDrag: true } }), done: ({ editor }) => yes(editor.selection.value.size > 1) },
      {
        title: 'Save it as a prefab',
        texts: ['Press Save as prefab, and turn on With the land around it so its ground comes along. Then type a name and save.'],
        ask: (x, [text]) => using(x, 'select', x.editor.selection.value.size ? inPanel(x, `${button('save-prefab')}[aria-expanded="false"], [data-guide="name-prefab"]`, { text }) : { text: 'Select your monument first, with a box around it.', act: { mouse: 'left', isDrag: true } }),
        done: ({ since }) => yes(since.kept),
      },
      { title: 'Go to the start screen', texts: ['Save this map first if you want to keep it. Then press Ctrl O.'], ask: (_, [text]) => ({ ...TO_START, text }), done: (x) => yes(x.isStarting) },
      { title: 'Add it to the rules', isAtStart: true, texts: ['Under New map, open Rules and monuments. Pick yours at Add one of your prefabs.'], ask: (x, [text]) => atStart(x, { text, at: button('rules') }), done: ({ since }) => yes(since.planned) },
      {
        title: 'Create a map',
        isAtStart: true,
        texts: ['The rules also say how many you want and what leads there, such as a road. Create map then finds a place for each of them and fits the land.'],
        ask: (x, [text]) => atStart(x, { text, at: button('create') }),
        done: ({ since, isStarting }) => yes(since.opened && !isStarting),
      },
      { title: 'Go and see it', texts: ['Open the Hierarchy with H. Yours are at the top, and a click takes you there.'], ask: (x, [text]) => ({ text, act: x.workspace.isSeen('objects') ? { mouse: 'left' } : { keys: ['H'] }, at: x.workspace.isSeen('objects') ? inWindow('objects') : button('panel-objects') }), done: ({ editor }) => yes(editor.selection.value.size) },
    ],
  },
]

export const lessonFor = (tool: ToolId) => LESSONS.find((x) => x.tool === tool)

/** What a step asks for right now. */
export const askOf = (step: Step, scene: Scene): Ask => (step.tool && scene.editor.tool.value !== step.tool ? pick(step.tool) : step.ask(scene, step.texts))

/** W A S D stays on one line. */
export const together = (text: string) => text.replace(/\b([A-Z]) (?=[A-Z]\b)/g, '$1\u00a0')

/** A lesson to read, without a map. It only names a tool where that changes. */
export function readLesson({ steps }: Lesson) {
  let last: ToolId | undefined
  return steps.map(({ title, tool, texts }) => {
    const isNew = tool && tool !== last
    last = tool ?? last
    return { title, text: together([...(isNew ? [pick(tool).text] : []), ...texts].join(' ')) }
  })
}
