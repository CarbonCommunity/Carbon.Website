import { Box, Braces, Gauge, History, Landmark, LayoutTemplate, Mountain, Package, ScrollText, Server, Shapes, SlidersHorizontal, Terminal } from '@lucide/vue'
import type { Component } from 'vue'
import { byUse } from './lib/modules'
import type { Audience } from './lib/prefs'
import { data as modules } from './reference/modules/modules.data'

export interface NavLink {
  text: string
  link: string
  /** Pages under this one. The sidebar shows them while you are on one of them, or after a click on the arrow. */
  pages?: NavLink[]
}

export interface NavGroup {
  text: string
  items: NavLink[]
}

/** In the order of the Modules page. */
const modulePages: NavLink[] = byUse(modules).map((x) => ({ text: x.title, link: `/modules/${x.slug}` }))

const owners: NavGroup[] = [
  {
    text: 'Getting started',
    items: [
      { text: 'About Carbon', link: '/owners/' },
      { text: 'Carbon 3.0', link: '/carbon-3' },
      { text: 'Installation', link: '/owners/install' },
      { text: 'Editions', link: '/owners/editions' },
      { text: 'From Oxide', link: '/owners/from-oxide' },
      { text: 'Plugins', link: '/owners/plugins' },
      { text: 'Permissions', link: '/owners/permissions' },
    ],
  },
  {
    text: 'Your server',
    items: [
      { text: 'Admin panel', link: '/owners/admin-panel' },
      { text: 'Control Panel', link: '/owners/web-panel' },
      { text: 'Settings', link: '/owners/config' },
      { text: 'Updates', link: '/owners/updates' },
      { text: 'Gameplay', link: '/owners/gameplay' },
      { text: 'Custom maps', link: '/owners/custom-maps' },
      { text: 'Map tutorials', link: '/tools/map-editor/tutorials' },
      { text: 'Performance', link: '/owners/performance' },
      { text: 'Extensions', link: '/owners/extensions' },
      { text: 'Vault', link: '/owners/vault' },
      { text: 'Hosting', link: '/owners/hosting' },
      { text: 'Troubleshooting', link: '/owners/troubleshooting' },
    ],
  },
  {
    text: 'Reference',
    items: [
      { text: 'Modules', link: '/modules/', pages: modulePages },
      { text: 'Console commands', link: '/references/commands/' },
      { text: 'Launch switches', link: '/references/switches/' },
      { text: 'Release notes', link: '/references/release-notes/' },
      { text: 'Help', link: '/help' },
    ],
  },
]

const developers: NavGroup[] = [
  {
    text: 'Getting started',
    items: [
      { text: 'Overview', link: '/devs/' },
      { text: 'Setup', link: '/devs/setup' },
      { text: 'First plugin', link: '/devs/first-plugin' },
      { text: 'Plugin lifecycle', link: '/devs/plugin-anatomy' },
      { text: 'Editions', link: '/devs/editions' },
      { text: 'Recipes', link: '/devs/recipes' },
    ],
  },
  {
    text: 'Game',
    items: [
      { text: 'Hooks', link: '/devs/hooks' },
      { text: 'Harmony patches', link: '/devs/harmony' },
      { text: 'Timers', link: '/devs/timers' },
      { text: 'Plugin calls', link: '/devs/plugin-calls' },
    ],
  },
  {
    text: 'Players',
    items: [
      { text: 'Commands', link: '/devs/commands' },
      { text: 'Permissions', link: '/devs/permissions' },
      { text: 'Translations', link: '/devs/localization' },
      { text: 'CUI interfaces', link: '/devs/cui' },
      { text: 'LUI interfaces', link: '/devs/lui' },
      { text: 'Custom vitals', link: '/devs/vitals' },
      { text: 'Client entities', link: '/devs/client-entities' },
    ],
  },
  {
    text: 'Data and web',
    items: [
      { text: 'Config files', link: '/devs/config' },
      { text: 'Data files', link: '/devs/data' },
      { text: 'Web requests', link: '/devs/web-requests' },
      { text: 'Vault', link: '/devs/vault' },
      { text: 'Bridge', link: '/devs/bridge' },
    ],
  },
  {
    text: 'Advanced',
    items: [
      { text: 'Multi-file plugins', link: '/devs/zip-plugins' },
      { text: 'Compiler', link: '/devs/compiler' },
      { text: 'Extensions', link: '/devs/extensions' },
      { text: 'Modifiers', link: '/devs/modifiers' },
      { text: 'Shutdown', link: '/devs/shutdown' },
      { text: 'Debugging', link: '/devs/profiling' },
    ],
  },
  {
    text: 'Modules',
    items: [
      { text: 'All modules', link: '/modules/', pages: modulePages },
      { text: 'Using modules', link: '/devs/using-modules' },
      { text: 'Writing modules', link: '/devs/writing-modules' },
    ],
  },
  {
    text: 'Internals',
    items: [
      { text: 'Architecture', link: '/devs/internals/' },
      { text: 'Startup', link: '/devs/internals/boot' },
      { text: 'Compilation', link: '/devs/internals/compilation' },
      { text: 'Hook internals', link: '/devs/internals/hooks' },
      { text: 'Adding hooks', link: '/devs/internals/writing-hooks' },
      { text: 'Extension points', link: '/devs/internals/extension-points' },
      { text: 'Lifecycle events', link: '/devs/internals/events' },
      { text: 'Ferrite', link: '/devs/internals/ferrite' },
      { text: 'Building', link: '/devs/internals/building' },
      { text: 'Contributing', link: '/devs/internals/contributing' },
    ],
  },
  {
    text: 'Reference',
    items: [
      { text: 'API reference', link: '/api/' },
      { text: 'Hook list', link: '/references/hooks/' },
      { text: 'Console commands', link: '/references/commands/' },
      { text: 'Launch switches', link: '/references/switches/' },
      { text: 'Metadata API', link: '/references/metadata/' },
      { text: 'Commits', link: '/references/commits/' },
    ],
  },
]

export const sidebars: Record<Audience, NavGroup[]> = { owner: owners, developer: developers }

export const landing: Record<Audience, string> = { owner: '/owners/', developer: '/devs/' }

/** Pages covering the same subject for the other audience, so switching keeps your place. */
const pairs: [owner: string, developer: string][] = [
  ['/owners/', '/devs/'],
  ['/owners/install', '/devs/setup'],
  ['/owners/editions', '/devs/editions'],
  ['/owners/plugins', '/devs/first-plugin'],
  ['/owners/permissions', '/devs/permissions'],
  ['/owners/config', '/devs/config'],
  ['/owners/performance', '/devs/profiling'],
  ['/owners/web-panel', '/devs/bridge'],
  ['/owners/extensions', '/devs/extensions'],
  ['/owners/vault', '/devs/vault'],
  ['/owners/from-oxide', '/devs/editions'],
]

export function counterpart(path: string, audience: Audience) {
  const from = audience === 'developer' ? 0 : 1
  return pairs.find((pair) => pair[from] === path)?.[1 - from] ?? landing[audience]
}

export const tools: (NavLink & { icon: Component; summary: string })[] = [
  { text: 'Control Panel', link: '/tools/control-panel/', icon: SlidersHorizontal, summary: 'Run your server from a browser: console, players, plugins, permissions, map.' },
  { text: 'Layout Designer', link: '/tools/layout-designer/', icon: LayoutTemplate, summary: 'Draw an in-game interface and copy the C# for it.' },
  { text: 'Asset Explorer', link: '/tools/asset-explorer/', icon: Box, summary: 'Look through Rust’s prefabs, textures, sounds and sprites, and copy their paths.' },
  { text: 'Map Editor', link: '/tools/map-editor/', icon: Mountain, summary: 'Make a Rust map: shape the land, place prefabs, draw roads, wire things up.' },
  { text: 'Profiler', link: '/tools/profiler-panel/', icon: Gauge, summary: 'Open a recording and see which plugin costs you frames.' },
  { text: 'Server Browser', link: '/tools/server-browser/', icon: Server, summary: 'Look through servers running Carbon.' },
  { text: 'Changelog Generator', link: '/tools/changelog-generator/', icon: ScrollText, summary: 'Write release notes in the format Carbon uses.' },
]

export const topNav: Record<Audience, NavLink[]> = {
  owner: [
    { text: 'Guides', link: '/owners/' },
    { text: 'Modules', link: '/modules/' },
    { text: 'Commands', link: '/references/commands/' },
  ],
  developer: [
    { text: 'Guides', link: '/devs/' },
    { text: 'API', link: '/api/' },
    { text: 'Hooks', link: '/references/hooks/' },
    { text: 'Modules', link: '/modules/' },
  ],
}

export const rustlas: (NavLink & { icon: Component; summary: string })[] = [
  { text: 'Items', link: 'https://rustlas.com/public/items', icon: Package, summary: 'Shortnames, IDs, stack sizes and stats' },
  { text: 'Entities and prefabs', link: 'https://rustlas.com/public/entities', icon: Shapes, summary: 'Every prefab with its ID and components' },
  { text: 'Monuments', link: 'https://rustlas.com/public/monuments', icon: Landmark, summary: 'What spawns where' },
  { text: 'Rust commands and convars', link: 'https://rustlas.com/public/commands', icon: Terminal, summary: 'The game’s own console commands' },
  { text: 'What changed in Rust', link: 'https://rustlas.com/public/history', icon: History, summary: 'Compare two game builds' },
  { text: 'Rustlas API', link: 'https://rustlas.com/api/docs', icon: Braces, summary: 'The same data for your own scripts' },
]
