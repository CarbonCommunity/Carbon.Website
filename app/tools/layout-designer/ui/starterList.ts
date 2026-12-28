import type { LayoutPreset } from '../model/types'

/** What a new layout can start as. */
export const STARTERS: { id: LayoutPreset; name: string; hint: string }[] = [
  { id: 'default', name: 'Window', hint: 'A title, some text and an OK button' },
  { id: 'confirm', name: 'Question', hint: 'Yes or no, before something happens' },
  { id: 'menu', name: 'Menu', hint: 'Buttons that run commands' },
  { id: 'tabbed', name: 'Menu with tabs', hint: 'Two pages and the buttons to switch' },
  { id: 'list', name: 'List', hint: 'One row you design, repeated for every entry' },
  { id: 'hud', name: 'Status bar', hint: 'Stays on screen while people play' },
  { id: 'empty', name: 'Blank', hint: 'Nothing on it yet' },
]
