import { B, S, T } from '../model/layers'
import { LANDFORMS } from '../terrain/landforms'
import { LOOKS } from '../terrain/looks'
import type { Schema } from './schema'

/** One thing an AI can do on the map. What it does is in `hands.ts`, by its name. */
export interface AiCommand {
  name: string
  title: string
  description: string
  inputSchema: Schema
  /** Changes nothing. */
  isReadOnly?: boolean
  /** Can't be taken back with `undo`. */
  isFinal?: boolean
}

export const NAME = 'carbon-map-editor'

/** What an AI gets to know before it begins. */
export const INSTRUCTIONS = `Works on the Rust game map that is open in the Map Editor of Carbon Suite, while the person watches. They can undo each change with Ctrl Z.

Places are in metres: x goes east, z goes north, 0, 0 is the middle of the map, and y is the height above the sea (0). A map of size 4000 goes from -2000 to 2000. The land can be -500 to 500 high. Turns are in degrees, clockwise seen from above.

How to work:
1. get_map says how large the map is, what is on it and where the person looks. picture_from_above shows all of it or a part, with coordinates along the edges. read_land gives exact heights and grounds.
2. Shape first, then paint, then place. Objects that stand on the ground go up and down with it. Large shapes come from stamp_landform, details from sculpt_land. Land that was only raised looks like a dome: let rain run over it and roughen it. New land has the ground that was there before, so paint it.
3. Look at what you did with picture_from_above and picture_from_camera, and correct it. Do that after each larger step, not only at the end.
4. Use undo for what came out wrong. It only takes back your own steps.
5. Save only when the person wants it. save_map writes a copy unless told otherwise.

What makes a good Rust map: beaches that rise slowly out of the sea, steep land in rock and not in grass, monuments on wide, even ground with room around them, places that belong to one biome each, and trees and rocks in groups rather than evenly spread. The game grows trees, bushes and ore by itself where the topology and biome call for them (Forest, Field, Beach and so on), so a forest only has to be painted. Roads, rivers and rails, and wires, loot and zones can't be made here yet: the person has to do those in the editor.`

const x: Schema = { type: 'number', description: 'East of the middle of the map (m).' }
const z: Schema = { type: 'number', description: 'North of the middle of the map (m).' }
const points: Schema = {
  type: 'array',
  description: 'Where: one place [x, z], or several to go along as one stroke.',
  items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
  minItems: 1,
  maxItems: 200,
}
const softness: Schema = { type: 'number', minimum: 0, maximum: 1, description: 'How much of the radius fades out: 0 ends at a hard edge, 1 fades from the middle on.' }
const only: Schema = {
  type: 'object',
  description: 'Only where the land is like this now.',
  additionalProperties: false,
  properties: {
    min_height: { type: 'number', description: 'Metres above the sea.' },
    max_height: { type: 'number' },
    min_slope: { type: 'number', minimum: 0, maximum: 90, description: 'Degrees. People walk up to about 40.' },
    max_slope: { type: 'number', minimum: 0, maximum: 90 },
  },
}
const nothing: Schema = { type: 'object', additionalProperties: false, properties: {} }
const width: Schema = { type: 'integer', minimum: 320, maximum: 1600, description: 'Pixels.' }
const listed = (names: object) => Object.keys(names).join(', ')

export const KIND_IDS = ['monuments', 'buildings', 'rocks', 'trees', 'deployables', 'electricity', 'loot', 'volumes', 'other'] as const
export const SCULPT_MODES = ['raise', 'lower', 'level', 'smooth', 'roughen', 'terrace', 'rain', 'erode', 'shore'] as const
export const PAINT_LAYERS = ['place', 'ground', 'biome', 'topology', 'water', 'hole'] as const

export const COMMANDS: AiCommand[] = [
  {
    name: 'get_map',
    title: 'Look at the map’s facts',
    description: 'What is open: name, size, how high the land goes, how much of it is above the sea, monuments with their places, roads and rivers, what the person has selected and where they look, and what can’t be done right now. Call this first.',
    inputSchema: nothing,
    isReadOnly: true,
  },
  {
    name: 'read_land',
    title: 'Read the land',
    description: 'Exact numbers. With points: height, slope, ground, biome, topologies and water at each. With an area: a grid of heights, north at the top, to see where hills and coasts are.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        points: { ...points, description: 'Places [x, z].' },
        area: {
          type: 'object',
          additionalProperties: false,
          description: 'A square around x, z.',
          properties: { x, z, size: { type: 'number', minimum: 10, maximum: 8000, description: 'Length of its sides (m).' }, steps: { type: 'integer', minimum: 2, maximum: 41, description: 'Heights along each side. 17 unless set.' } },
          required: ['x', 'z', 'size'],
        },
      },
    },
    isReadOnly: true,
  },
  {
    name: 'picture_from_above',
    title: 'Picture from above',
    description: 'The map or a part of it, painted the way the game draws its own map, with coordinates along the edges, names of monuments and, in smaller parts, a dot for each object. Quick. It shows the land and not the models: use picture_from_camera for those.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { x, z, size: { type: 'number', minimum: 50, maximum: 8000, description: 'Length of its sides (m). All of the map unless set.' }, width } },
    isReadOnly: true,
  },
  {
    name: 'picture_from_camera',
    title: 'Picture from a camera',
    description: 'What a place looks like in 3D, with all models, trees and grass, as in the game. Takes a few seconds, and longer when much of it has to load first. The camera looks at x, z from a distance.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        x: { ...x, description: 'What it looks at.' },
        z,
        height: { type: 'number', description: 'How high above the ground there it looks at (m). 0 unless set.' },
        distance: { type: 'number', minimum: 1, maximum: 6000, description: 'From the camera to that place (m). 200 unless set.' },
        heading: { type: 'number', description: 'Which way the camera looks: 0 north, 90 east. 0 unless set.' },
        tilt: { type: 'number', minimum: -30, maximum: 90, description: 'How far down it looks: 0 level, 90 straight down. 25 unless set. The camera never goes into the ground.' },
        hour: { type: 'number', minimum: 0, maximum: 24, description: 'Time of day. As in the editor unless set.' },
        width,
      },
      required: ['x', 'z'],
    },
    isReadOnly: true,
  },
  {
    name: 'sculpt_land',
    title: 'Shape the land',
    description: `Shapes the land at a place or along a line, as one step.
raise and lower: by "by" metres in the middle.
level: brings it to "height", which can be one per point to make a slope or a ramp. Without it, it evens out the land there, and between the points.
smooth: takes out bumps. roughen: adds bumps up to "by" metres high. terrace: steps of "by" metres.
rain: lets water run down and carve gullies, which makes hills look real. erode: lets what is too steep slide down. shore: makes a beach where land and sea meet, "beach" metres wide.
Objects on the ground move along, and what sinks below the sea turns into sea.`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mode: { type: 'string', enum: SCULPT_MODES },
        points,
        radius: { type: 'number', minimum: 2, maximum: 1000, description: 'How far it reaches to each side (m).' },
        by: { type: 'number', minimum: 0.1, maximum: 500, description: 'Metres, for raise, lower, roughen and terrace.' },
        height: { type: 'number', minimum: -500, maximum: 500, description: 'For level, metres above the sea.' },
        heights: { type: 'array', items: { type: 'number', minimum: -500, maximum: 500 }, maxItems: 200, description: 'For level, instead of height: one for each point.' },
        fill: { type: 'string', enum: ['both', 'up', 'down'], description: 'For level: only fills up what is lower, or only cuts off what is higher. Both unless set.' },
        strength: { type: 'number', minimum: 0.05, maximum: 1, description: 'For smooth, terrace, rain, erode and shore: how much of it. 0.5 unless set.' },
        beach: { type: 'number', minimum: 5, maximum: 150, description: 'For shore (m). 40 unless set.' },
        softness: { ...softness, description: `${softness.description} 0.8 unless set.` },
        only,
      },
      required: ['mode', 'points', 'radius'],
    },
  },
  {
    name: 'stamp_landform',
    title: 'Put down a landform',
    description: `A whole landform with natural detail, worn by rain. Better than raising land by hand for anything large. Usual sizes, as radius and height in metres: ${LANDFORMS.map((x) => `${x.id} ${x.radius}, ${x.height}`).join('; ')}. An island stands on the sea floor, and a lake is dug into the land. The others are added to the land that is there.`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        landform: { type: 'string', enum: LANDFORMS.map((x) => x.id) },
        x,
        z,
        radius: { type: 'number', minimum: 10, maximum: 1500 },
        height: { type: 'number', minimum: 1, maximum: 500, description: 'Metres. For canyons, craters and lakes, how deep.' },
        turn: { type: 'number', description: 'Degrees.' },
        seed: { type: 'integer', minimum: 0, maximum: 1000000, description: 'Another number gives another shape of the same kind.' },
        is_sunken: { type: 'boolean', description: 'Turns it upside down, to dig it into the land.' },
        paints: { type: 'boolean', description: 'Rock where it is steep now and sand at the sea. On unless set.' },
        has_water: { type: 'boolean', description: 'For lakes. On unless set.' },
      },
      required: ['landform', 'x', 'z'],
    },
  },
  {
    name: 'paint_land',
    title: 'Paint the land',
    description: `Paints at a place, along a line, or everywhere.
place: everything at once, so it looks right and the game treats it right: ground, biome and topology. One of: ${LOOKS.map((x) => x.id).join(', ')}. Use this first.
ground: ${listed(S)}. biome: ${listed(B)}.
topology: what the game takes a place for, which decides what spawns there and where people can build: ${listed(T)}.
water: a lake or river surface at "height". The sea is there by itself where the land is below 0 and has the topology Ocean. hole: takes the ground away, for tunnels and caves.`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        layer: { type: 'string', enum: PAINT_LAYERS },
        what: { type: 'string', description: 'What to paint, by its name above. Not for water and hole.' },
        points,
        radius: { type: 'number', minimum: 2, maximum: 1500, description: 'Metres.' },
        is_everywhere: { type: 'boolean', description: 'All of the map, instead of points and a radius. Best together with "only".' },
        erases: { type: 'boolean', description: 'Takes it away instead. Not for place.' },
        height: { type: 'number', minimum: -500, maximum: 500, description: 'For water.' },
        strength: { type: 'number', minimum: 0.05, maximum: 1, description: 'For place, ground and biome: how much of it mixes in. 1 unless set.' },
        softness: { ...softness, description: `${softness.description} 0.5 unless set. Topology, water and holes always have a hard edge.` },
        fits_land: { type: 'boolean', description: 'For place: only at heights and slopes where it is found, like cliffs where it is steep. Off unless set.' },
        only,
      },
      required: ['layer'],
    },
  },
  {
    name: 'find_prefabs',
    title: 'Find prefabs',
    description: 'Searches the thousands of prefabs of the game by words in their path or name, like "rock formation large", "lighthouse", "pine" or "industrial wall". Gives their paths, how large they are, and how far they go below the point they stand on. Search before you place: only paths from here work.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', maxLength: 200, description: 'All words have to be in it. Fewer words find more.' },
        kind: { type: 'string', enum: KIND_IDS },
        limit: { type: 'integer', minimum: 1, maximum: 60, description: '20 unless set.' },
      },
      required: ['query'],
    },
    isReadOnly: true,
  },
  {
    name: 'list_objects',
    title: 'List objects',
    description: 'What is placed on the map, the closest first, with the key that move_objects and remove_objects need. Things that grow or spawn by themselves aren’t in it.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { x, z, radius: { type: 'number', minimum: 1, maximum: 8000, description: 'Around x, z (m). All of the map unless set.' }, query: { type: 'string', maxLength: 200, description: 'Words in the path or name.' }, limit: { type: 'integer', minimum: 1, maximum: 300, description: '50 unless set.' } },
    },
    isReadOnly: true,
  },
  {
    name: 'place_objects',
    title: 'Place objects',
    description: 'Puts prefabs exactly where you say, all as one step. They stand on the ground unless "y" is set. Monuments (kind monuments) bring their own land, which is shaped around them, so give them even ground and enough room. Gives the keys of what is new.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        objects: {
          type: 'array',
          minItems: 1,
          maxItems: 500,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              prefab: { type: 'string', description: 'A path from find_prefabs.' },
              x,
              z,
              y: { type: 'number', description: 'Metres above the sea. On the ground unless set.' },
              up: { type: 'number', description: 'Metres above the ground, or below it, to sink rocks in a little.' },
              turn: { type: 'number', description: 'Around itself (degrees).' },
              pitch: { type: 'number', description: 'Degrees.' },
              roll: { type: 'number', description: 'Degrees.' },
              scale: { type: 'number', minimum: 0.05, maximum: 50 },
              follows_slope: { type: 'boolean', description: 'Leans with the ground.' },
            },
            required: ['prefab', 'x', 'z'],
          },
        },
      },
      required: ['objects'],
    },
  },
  {
    name: 'scatter_objects',
    title: 'Scatter objects',
    description: 'Spreads prefabs over a round area by chance, each with room around it, like rocks, bushes, driftwood or junk. Keeps off water, roads and monuments. Several smaller groups look better than one even spread. Trees grow by themselves where a forest is painted.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        prefabs: {
          type: 'array',
          minItems: 1,
          maxItems: 30,
          description: 'A mix. The more it weighs, the more often it comes (1 unless set).',
          items: { type: 'object', additionalProperties: false, properties: { prefab: { type: 'string', description: 'A path from find_prefabs.' }, weight: { type: 'number', minimum: 0.01, maximum: 100 } }, required: ['prefab'] },
        },
        x,
        z,
        radius: { type: 'number', minimum: 2, maximum: 3000 },
        count: { type: 'integer', minimum: 1, maximum: 3000, description: 'How many to put down. Fewer when there is no room.' },
        spacing: { type: 'number', minimum: 0, maximum: 500, description: 'Least room between them (m). By their size unless set.' },
        min_scale: { type: 'number', minimum: 0.05, maximum: 50 },
        max_scale: { type: 'number', minimum: 0.05, maximum: 50 },
        up: { type: 'number', description: 'Metres above the ground, or below it to sink them in.' },
        follows_slope: { type: 'boolean', description: 'They lean with the ground.' },
        grounds: { type: 'array', maxItems: 8, items: { type: 'string', enum: Object.keys(S) }, description: 'Only on these.' },
        biomes: { type: 'array', maxItems: 5, items: { type: 'string', enum: Object.keys(B) }, description: 'Only in these.' },
        only,
      },
      required: ['prefabs', 'x', 'z', 'radius', 'count'],
    },
  },
  {
    name: 'move_objects',
    title: 'Move objects',
    description: 'Moves, turns or scales objects by their key, all as one step. What isn’t set stays as it is. Without "y" they stay as high above the ground as they were. Monuments take their land along.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        objects: {
          type: 'array',
          minItems: 1,
          maxItems: 500,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: { key: { type: 'integer' }, x, z, y: { type: 'number', description: 'Metres above the sea.' }, turn: { type: 'number' }, pitch: { type: 'number' }, roll: { type: 'number' }, scale: { type: 'number', minimum: 0.05, maximum: 50 } },
            required: ['key'],
          },
        },
      },
      required: ['objects'],
    },
  },
  {
    name: 'remove_objects',
    title: 'Remove objects',
    description: 'Takes objects off the map by their key, as one step. The land of a monument stays as it is.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { keys: { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 2000 } }, required: ['keys'] },
  },
  {
    name: 'check_map',
    title: 'Check the map',
    description: 'Runs the editor’s own check for what usually goes wrong on a server: floating or doubled objects, monuments that don’t fit their ground, faults in the sea and in topologies, and more. Worth it before saving.',
    inputSchema: nothing,
    isReadOnly: true,
  },
  {
    name: 'undo',
    title: 'Undo',
    description: 'Takes back your last steps, the newest first. It stops at what the person did.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { steps: { type: 'integer', minimum: 1, maximum: 50, description: '1 unless set.' } } },
  },
  {
    name: 'save_map',
    title: 'Save the map',
    description: 'Writes a copy into the folder "Carbon Suite" in the person’s documents, and leaves their own file alone. Saving again replaces that copy. Only write over their own file, or an existing one, when they asked for it.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        path: { type: 'string', maxLength: 1000, description: 'Another place for the copy: a full path that ends in .map.' },
        replaces: { type: 'boolean', description: 'With a path: writes over a file that is there already.' },
        is_original: { type: 'boolean', description: 'Saves into the file the person opened, as Ctrl S does.' },
      },
    },
    isFinal: true,
  },
]

export const commandOf = (name: unknown) => COMMANDS.find((x) => x.name === name)
