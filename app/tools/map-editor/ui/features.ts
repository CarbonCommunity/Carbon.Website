import { Brush, Cable, Camera, Compass, Eye, Globe, Hammer, Landmark, NotebookPen, Package, Route, ShieldCheck, Shovel, Users } from '@lucide/vue'
import type { Component } from 'vue'
import type { ClipName } from './clips'

/** What the editor can do. Each has a clip of the real editor. When the editor changes, `npm run clips` records them again: see scripts/clips. */
export const FEATURES: { name: string; clip: ClipName; icon: Component; can: string[] }[] = [
  { name: 'Make a whole world', clip: 'world', icon: Globe, can: ['Eight kinds of land, from 1,000 to 6,000 m', 'By your own rules for monuments, roads and rocks', 'Or by Rust itself, in the Windows app'] },
  { name: 'Add your own monuments', clip: 'monuments', icon: Landmark, can: ['Build one once, and new maps place it by themselves', 'Its land comes along, and roads can lead there', 'Next to the game’s monuments, or in place of one'] },
  { name: 'Shape the land', clip: 'shape', icon: Shovel, can: ['Brushes for beaches, terraces and rain', 'Stamps of mountains, canyons and lakes', 'Height maps in and out, as PNG or RAW'] },
  { name: 'Paint it', clip: 'paint', icon: Brush, can: ['Ground, biomes, topology and water', 'Holes for caves and tunnels', 'See where trees, ore and animals spawn'] },
  { name: 'Place anything', clip: 'place', icon: Package, can: ['Every prefab of the game, with its picture', 'Scatter, snap, line up and break apart', 'Edit your own prefabs, also from RustEdit'] },
  { name: 'Build bases', clip: 'build', icon: Hammer, can: ['With the game’s round menu, on foot or from above', 'Every material and skin, and what the upkeep is', 'Open bases from CopyPaste or copied in Rust itself, and save them for CopyPaste'] },
  { name: 'Draw roads, rails and rivers', clip: 'roads', icon: Route, can: ['Click along the way, and close loops', 'The land evens out and is painted to fit', 'Move any point later, and the rest follows'] },
  { name: 'Bring it to life with Carbon', clip: 'logic', icon: Cable, can: ['Routes for the cargo ship and Bradleys', 'Wires, loot, shops and respawn times', 'Your pictures on signs, and Steam skins'] },
  { name: 'See it like in the game', clip: 'see', icon: Eye, can: ['Rust’s own models, fire and smoke', 'Walk around in sun, rain, storms or snow', 'Test it in Rust itself, in the Windows app'] },
  { name: 'Show it off', clip: 'show', icon: Camera, can: ['Pictures up to 4K for your store page', 'Videos with your own camera moves', 'Your own look and watermark, and folders'] },
  { name: 'Build together', clip: 'together', icon: Users, can: ['Up to eight others join with a link', 'See each other on the map as players', 'Chat, and undo only what you did'] },
  { name: 'Keep track', clip: 'track', icon: NotebookPen, can: ['Pin notes to places on the map', 'Compare two maps to see what changed', 'Measure distance, height and slope'] },
  { name: 'Keep it safe', clip: 'safe', icon: ShieldCheck, can: ['A check that finds and repairs mistakes', 'Up to ten earlier versions to go back to', 'Saves a .map file any server can load'] },
  { name: 'Find your way', clip: 'find', icon: Compass, can: ['Tutorials to read, or to do on your map', 'Ctrl K finds every tool, prefab and place', 'M shows the whole map, tunnels included'] },
]
