import { HAS_NEXT_CARBON } from '../model/awaited'
import { MOST_ORDERS } from '../model/goods'
import { B, S, T } from '../model/layers'
import { WIRE_COLORS } from '../model/logic'
import { MOST_MINUTES } from '../model/ranges'
import { ZONE_NPCS, ZONE_PRESETS, ZONE_RULES } from '../model/zones'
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

What makes a good Rust map: beaches that rise slowly out of the sea, steep land in rock and not in grass, monuments on wide, even ground with room around them, places that belong to one biome each, and trees and rocks in groups rather than evenly spread. The game grows trees, bushes and ore by itself where the topology and biome call for them (Forest, Field, Beach and so on), so a forest only has to be painted. They grow through buildings too: take the topologies Field and Forest away where you put one, with paint_land and "erases". Every larger monument has a road to it, and a ring road goes around most maps.

Lines: draw_path finds its own way around steep land and water. Make rivers first, then place the monuments, then draw train tracks and roads to them, as each fits the land to itself. What stands beside a road comes last. list_paths tells which entrances of monuments nothing leads to yet.

What things do: crates, doors, switches and lights are objects like any other. read_objects tells what one of them can do, set_objects sets it, connect_objects wires it up, and set_loot and set_shop fill it. A door that opens with a keycard is a source of power (a generator, or a switch with runs_without_power), wired to a card reader, wired to a door controller (doormanipulator.prefab) that stands within a metre of the door. read_objects tells which keycard a reader takes, and which door a controller works. This part and patrols need a server with Carbon. list_logic shows all of it.`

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
export const LINE_KINDS = ['ring', 'road', 'trail', 'rail', 'river'] as const
export const CARDS = ['green', 'blue', 'red'] as const
export const DOOR_ACTIONS = ['open', 'close', 'toggle'] as const
export const ZONE_MARKS = ['nothing', 'name', 'area', 'both'] as const
export const ZONE_LOOKS = ZONE_PRESETS.map((x) => x.id)
export const ZONE_RULE_IDS = ZONE_RULES.map((x) => x.id)
/** By their file, which is how the game calls them. */
export const npcId = (prefab: string) => prefab.slice(prefab.lastIndexOf('/') + 1).replace('.prefab', '')
export const PAINT_LAYERS = ['place', 'ground', 'biome', 'topology', 'water', 'hole'] as const

const keys = (description: string, maxItems: number): Schema => ({ type: 'array', items: { type: 'integer' }, minItems: 1, maxItems, description })
const minutes = (description: string): Schema => ({ type: 'number', minimum: 0, maximum: MOST_MINUTES, description })
const places = (description: string, minItems: number): Schema => ({ ...points, description, minItems })

/** What single objects can be set to. The rest only does something with the next Carbon. */
const SETTINGS = {
  is_on: { type: 'boolean', description: 'Doors start open, and lights, ovens, switches and generators start on.' },
  runs_without_power: { type: 'boolean', description: 'Works as if it always had power.' },
  is_invincible: { type: 'boolean', description: 'Nothing damages it.' },
  is_locked: { type: 'boolean', description: 'Players can’t pick it up, turn it or wire it.' },
  code: { type: 'string', maxLength: 4, description: 'Puts a code lock on a door or box: four digits.' },
  skin: { type: 'string', maxLength: 20, description: 'The number of a skin in the Steam Workshop.' },
  respawn_minutes: minutes('Until it’s back after it’s gone. 0 is never. The rules of the map say it unless set.'),
  loot: { type: 'string', maxLength: 100, description: 'The name of a list from set_loot.' },
  shop: { type: 'string', maxLength: 100, description: 'The name of a shop from set_shop.' },
} satisfies Record<string, Schema>
const NEXT_SETTINGS = {
  health: { type: 'number', minimum: 1, maximum: 1000000 },
  card: { type: 'string', enum: CARDS, description: 'The keycard a card reader takes.' },
  seconds: { type: 'number', minimum: 0, maximum: 86400, description: 'How long a card reader keeps its door open, a button stays pressed, or a timer runs.' },
  door_action: { type: 'string', enum: DOOR_ACTIONS, description: 'What a door controller does when it gets power.' },
  frequency: { type: 'integer', minimum: 1, maximum: 9999, description: 'Of RF broadcasters and receivers.' },
  branch_power: { type: 'integer', minimum: 0, maximum: 1000000, description: 'What an electrical branch sends its second way.' },
  counts_to: { type: 'integer', minimum: 0, maximum: 1000000, description: 'For counters.' },
  camera_name: { type: 'string', maxLength: 40, description: 'What players type into a computer station to look through it.' },
  phone_name: { type: 'string', maxLength: 40 },
  weapon: { type: 'string', maxLength: 60, description: 'What an auto turret holds: the short name of an item.' },
  has_endless_ammo: { type: 'boolean', description: 'For auto turrets.' },
  is_peacekeeper: { type: 'boolean', description: 'An auto turret only shoots at who is hostile.' },
  floor: { type: 'integer', minimum: 0, maximum: 100, description: 'Which floor an elevator is, 0 is the lowest.' },
  is_top_floor: { type: 'boolean', description: 'For elevators.' },
} satisfies Record<string, Schema>
export type SettingName = keyof typeof SETTINGS | keyof typeof NEXT_SETTINGS
const OFFERED: Record<string, Schema> = HAS_NEXT_CARBON ? { ...SETTINGS, ...NEXT_SETTINGS } : SETTINGS

const ZONE_COMMAND: AiCommand = {
  name: 'set_zone',
  title: 'Set a zone',
  description: `Makes an area with rules, or changes the one with this name. It is a ball around x, z with a radius, a box with a size, or an outline of points. A preset is what it starts with: ${ZONE_LOOKS.join(', ')}. A portal sends players to the zone in "leads_to"; make two with that preset, and they lead to each other.`,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      name: { type: 'string', maxLength: 40 },
      new_name: { type: 'string', maxLength: 40 },
      preset: { type: 'string', enum: ZONE_LOOKS },
      x,
      z,
      radius: { type: 'number', minimum: 1, maximum: 5000 },
      size: { type: 'array', items: { type: 'number', minimum: 1, maximum: 10000 }, minItems: 2, maxItems: 2, description: 'Width and depth of a box (m).' },
      turn: { type: 'number', minimum: -360, maximum: 360, description: 'Of a box (degrees).' },
      points: places('The corners [x, z] of an outline, one after another.', 3),
      bottom: { type: 'number', minimum: -1000, maximum: 5000, description: 'Of a box or outline, metres above the sea. A little below the ground unless set.' },
      top: { type: 'number', minimum: -1000, maximum: 5000, description: '50 m above the ground unless set.' },
      rules: { type: 'array', maxItems: 7, items: { type: 'string', enum: ZONE_RULE_IDS }, description: 'All that hold. noRaid: nobody damages what others built. safeZone: as in the Outpost, who draws a weapon is hostile.' },
      radiation: { type: 'number', minimum: 0, maximum: 10000, description: '10 needs a little protection, 25 good clothes, 50 a hazmat suit.' },
      comfort: { type: 'number', minimum: 0, maximum: 1, description: 'A campfire has 0.5.' },
      temperature: { type: 'number', minimum: -273, maximum: 1000, description: 'Always this (°C), instead of the weather.' },
      enter_message: { type: 'string', maxLength: 160, description: 'Shown to who comes in. {player} and {zone} become names.' },
      leave_message: { type: 'string', maxLength: 160 },
      shows_name: { type: 'boolean', description: 'Players see its name above their health while they are in it.' },
      on_map: { type: 'string', enum: ZONE_MARKS, description: 'What players see of it on their map.' },
      color: { type: 'string', maxLength: 7, description: 'Like #6fbf5b.' },
      leads_to: { type: 'string', maxLength: 40, description: 'The name of the zone players are sent to when they stay. Empty for none.' },
      leads_after_seconds: { type: 'number', minimum: 0, maximum: 86400 },
      npcs: {
        type: 'object',
        additionalProperties: false,
        description: 'Who lives there.',
        properties: { kind: { type: 'string', enum: ZONE_NPCS.map((n) => npcId(n.prefab)) }, count: { type: 'integer', minimum: 0, maximum: 200, description: '0 takes them away.' }, respawn_minutes: minutes('0 is never.') },
        required: ['kind'],
      },
    },
    required: ['name'],
  },
}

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
    description: `A whole landform with natural detail, worn by rain. Better than raising land by hand for anything large. Usual sizes, as radius and height in metres: ${LANDFORMS.map((x) => `${x.id} ${x.radius}, ${x.height}`).join('; ')}. An island stands on the sea floor, and a lake is dug into the land. A volcano comes with its crater. The others are added to the land that is there.`,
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
    description: 'Searches the thousands of prefabs of the game by words in their path or name, like "rock formation large", "lighthouse", "pine" or "industrial wall". Gives their paths, how large they are, how far they go below the point they stand on, and for monuments on which side they need the sea and have their entrances. Search before you place: only paths from here work. For buildings take the parts in building/parts/static, like wall.stone, wall.doorway and floor_a.wood, which is a roof too: the blocks players build with are twigs until someone upgrades them.',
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
    name: 'list_paths',
    title: 'List roads and rivers',
    description: 'All roads, trails, rivers, train tracks and power lines with their keys, how long they are and where they run, and the entrances of monuments that no road or track leads to yet.',
    inputSchema: nothing,
    isReadOnly: true,
  },
  {
    name: 'draw_path',
    title: 'Draw a road, river or track',
    description: `Draws a line, and shapes and paints the land for it the way the game does. It finds its own way from point to point around steep land and water, so a few points are enough.
ring: the wide road around the map, best as a loop. The travelling vendor drives on it. road: a paved road between places. trail: a narrow dirt track. rail: train tracks, which need nearly even land, and trains only run on loops and long ones.
river: one point is enough, its spring. It runs down the valleys into the sea by itself, and gets up to 8 times as wide on its way.
An end within 40 m of the entrance of a monument, or somewhere in the monument, starts there, and one close to another line of its kind joins that. Also changes a line that is there, with its key.`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: LINE_KINDS },
        points: places('Places [x, z] it passes, in order. A river runs from the first to the last.', 1),
        is_loop: { type: 'boolean', description: 'Goes on from the last point to the first.' },
        finds_way: { type: 'boolean', description: 'On unless set. Off, it runs smoothly through exactly these points, so give more of them.' },
        joins: { type: 'boolean', description: 'Whether its ends join an entrance or line within 40 m. On unless set.' },
        width: { type: 'number', minimum: 0.5, maximum: 500, description: 'Metres. The game has 12 for a ring, 10 for a road, 4 for trails and rails, and 8 for the spring of a river.' },
        fits_land: { type: 'boolean', description: 'Evens out and paints the land along it. On unless set.' },
        key: { type: 'integer', description: 'Changes this line instead of making a new one: its way with points, or only its width. The land it leaves goes back to what it was.' },
      },
    },
  },
  {
    name: 'remove_paths',
    title: 'Remove roads and rivers',
    description: 'Takes lines off the map by their key. The land keeps the shape and paint it got for them, so take back your last steps with undo instead where you can.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { keys: keys('From list_paths.', 200) }, required: ['keys'] },
  },
  {
    name: 'read_objects',
    title: 'Read what objects do',
    description: 'For single objects: their inputs and outputs and what those are wired to, what set_objects can set on them and what is set, and what the game itself has in a crate or sells at a machine.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { keys: keys('From list_objects.', 50) }, required: ['keys'] },
    isReadOnly: true,
  },
  {
    name: 'connect_objects',
    title: 'Connect wires and pipes',
    description: 'Connects outputs to inputs, all as one step. Each socket takes one wire: a new one replaces what was there. For more, use splitters and branches as players do. Electricity only goes into electric sockets, and water into fluid ones.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        wires: {
          type: 'array',
          minItems: 1,
          maxItems: 200,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              from: { type: 'integer', description: 'The key of the object it comes out of.' },
              output: { type: 'string', maxLength: 60, description: 'Its name or number (1 is the first). The first free one that fits unless set.' },
              to: { type: 'integer', description: 'The key of the object it goes into.' },
              input: { type: 'string', maxLength: 60, description: 'As for output.' },
              color: { type: 'string', enum: WIRE_COLORS, description: 'Yellow unless set. Invisible can’t be seen.' },
            },
            required: ['from', 'to'],
          },
        },
      },
      required: ['wires'],
    },
  },
  {
    name: 'set_objects',
    title: 'Set how objects behave',
    description: 'Sets the same for one or more objects, as one step. Only what an object can have is set on it: read_objects tells.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { keys: keys('From list_objects.', 1000), ...OFFERED, clears: { type: 'array', minItems: 1, maxItems: 30, items: { type: 'string', enum: Object.keys(OFFERED) }, description: 'Settings to leave to the game again.' } },
      required: ['keys'],
    },
  },
  {
    name: 'find_items',
    title: 'Find items',
    description: 'Searches Rust’s items by words in their name, and gives the short names that set_loot and set_shop take.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { query: { type: 'string', maxLength: 100, description: 'Like "rifle ammo" or "medical".' }, limit: { type: 'integer', minimum: 1, maximum: 200, description: '30 unless set.' } }, required: ['query'] },
    isReadOnly: true,
  },
  {
    name: 'set_loot',
    title: 'Set what is in crates',
    description: 'Makes a list of loot, or changes the one with this name, and puts it in crates, barrels and boxes. A list says what one of them holds instead of what the game puts there: some different items out of it, by chance.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', maxLength: 60 },
        items: {
          type: 'array',
          minItems: 1,
          maxItems: 200,
          description: 'All that can be in it. Replaces what the list had.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: { item: { type: 'string', maxLength: 80, description: 'Short name, like scrap or rifle.ak.' }, min: { type: 'integer', minimum: 1, maximum: 1000000, description: 'Amount. 1 unless set.' }, max: { type: 'integer', minimum: 1, maximum: 1000000 }, weight: { type: 'number', minimum: 0.01, maximum: 10000, description: 'How likely it is compared to the others. 10 unless set.' }, is_blueprint: { type: 'boolean' } },
            required: ['item'],
          },
        },
        min_items: { type: 'integer', minimum: 0, maximum: 1000, description: 'How many different items one holds at least.' },
        max_items: { type: 'integer', minimum: 1, maximum: 1000, description: 'And at most.' },
        refresh_minutes: { type: 'number', minimum: 1, maximum: MOST_MINUTES, description: 'Until there is new loot. 15 unless set.' },
        stays: { type: 'boolean', description: 'It’s still there after somebody took everything. Off unless set.' },
        objects: keys('The keys of what gets it. Others that have it keep it.', 1000),
      },
      required: ['name'],
    },
  },
  {
    name: 'set_shop',
    title: 'Set what a shop sells',
    description: 'Makes a shop, or changes the one with this name, and gives it to vending machines of NPCs (npcvendingmachine.prefab and those like it).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', maxLength: 60 },
        orders: {
          type: 'array',
          minItems: 1,
          maxItems: MOST_ORDERS,
          description: 'All it sells. Replaces what the shop had.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: { item: { type: 'string', maxLength: 80, description: 'Short name.' }, amount: { type: 'integer', minimum: 1, maximum: 1000000, description: '1 unless set.' }, is_blueprint: { type: 'boolean' }, price: { type: 'integer', minimum: 1, maximum: 1000000 }, currency: { type: 'string', maxLength: 80, description: 'Short name of what is paid with. scrap unless set.' }, stock: { type: 'integer', minimum: 1, maximum: 100000, description: 'Sales until it is sold out. 10 unless set.' }, refill_minutes: { type: 'number', minimum: 1, maximum: MOST_MINUTES, description: 'Until it is full again. 10 unless set.' } },
            required: ['item', 'price'],
          },
        },
        has_fixed_prices: { type: 'boolean', description: 'Prices stay the same no matter how much is sold. On unless set.' },
        objects: keys('The keys of the machines that get it.', 200),
      },
      required: ['name'],
    },
  },
  {
    name: 'draw_ship_route',
    title: 'Draw the cargo ship’s route',
    description: 'The way the cargo ship takes around the map, instead of the one the server works out. The ship is 150 m long and turns slowly: keep it 100 m or more away from land, in water at least 12 m deep. There is one route, and a new one replaces it.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { points: places('Places [x, z] around the island. It goes on from the last to the first. They can be outside of the map.', 3) }, required: ['points'] },
  },
  {
    name: 'draw_patrol',
    title: 'Draw a Bradley patrol',
    description: 'Puts one more Bradley on the map and says where it drives, through points or along a road. The Bradley at the Launch Site isn’t one of these. With the name of a patrol that is there, it changes that one.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', maxLength: 40 },
        points: places('Places [x, z] in order.', 2),
        along: { type: 'integer', description: 'Instead of points: the key of a road, ring or trail.' },
        is_loop: { type: 'boolean', description: 'For points: goes on from the last to the first instead of back. On unless set.' },
        respawn_minutes: minutes('Until a new one comes after it was destroyed. 0 leaves it to the server, and is what it is unless set.'),
      },
    },
  },
  ...(HAS_NEXT_CARBON ? [ZONE_COMMAND] : []),
  {
    name: 'set_rules',
    title: 'Set the rules for placed things',
    description: 'For everything placed on the map: how long until it comes back after players took or destroyed it (0 is never), and whether the rest can be damaged. What isn’t set stays as it is.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { loot_minutes: minutes('Crates and barrels.'), resource_minutes: minutes('Trees, ore and plants.'), junk_pile_minutes: minutes('Junk piles.'), npc_minutes: minutes('NPCs and animals.'), vehicle_minutes: minutes('Vehicles.'), protects_rest: { type: 'boolean', description: 'Doors, lights, furniture and the like can’t be damaged or picked up.' } },
    },
  },
  {
    name: 'list_logic',
    title: 'List wires, loot and routes',
    description: 'All loot lists, shops, wires, the ship route, patrols and zones, with the keys that remove_logic takes, and the rules.',
    inputSchema: nothing,
    isReadOnly: true,
  },
  {
    name: 'remove_logic',
    title: 'Remove wires, loot and routes',
    description: 'Removes wires, loot lists, shops, the ship route, patrols or zones by their key. Crates and machines that used a list are as the game has them again.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { keys: keys('From list_logic.', 1000) }, required: ['keys'] },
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
