/** Something to show on the map or not. The 3D map of the Control Panel has some of the same ones. */
export type ViewId = 'grid' | 'contours' | 'labels' | 'notes' | 'growth' | 'spawns' | 'zones' | 'water' | 'motion'
/** Only a server has something that happens. */
export type ServerViewId = ViewId | 'live' | 'voices'

export interface View<Id extends ServerViewId = ViewId> {
  id: Id
  name: string
  /** As people read it: "Shift S". */
  key?: string
  about: string
  isOff?: boolean
  /** While nobody can switch it: what it shows, if that isn't what was set before. */
  isStuckOn?: boolean
}

/** As far as volumes can be drawn (m). From here on it means all of them. */
export const FAR_ZONES = 5000

/** What the map shows, with Shift. */
export const VIEWS: (View & { key: string })[] = [
  { id: 'grid', name: 'Map squares', key: 'Shift S', about: 'The squares of the map in the game, A0 and so on' },
  { id: 'contours', name: 'Height lines', key: 'Shift H', about: 'Lines along places of the same height' },
  { id: 'labels', name: 'Monument names', key: 'Shift N', about: 'The names of monuments, over the map' },
  { id: 'notes', name: 'Notes', key: 'Shift Q', about: 'What is written down at places on the map. With the Notes tool they always show' },
  { id: 'water', name: 'Water', key: 'Shift W', about: 'The sea, lakes and rivers. Without it the ground below shows, to look at and to work on' },
  { id: 'motion', name: 'Effects and movement', key: 'Shift F', about: 'Fire, smoke and sparks, and what moves by itself: windmills, fans, pump jacks, lanterns and warning lights' },
  { id: 'growth', name: 'Trees and bushes', key: 'Shift T', about: 'What a server grows by itself, by the game’s own rules. It isn’t saved in the map' },
  { id: 'spawns', name: 'Map entities', key: 'Shift E', about: 'What a server spawns by itself: crates, barrels, guards, doors, recyclers, ore and junk piles. In monuments they have the game’s own places, elsewhere it’s where they are likely. Mannequins stand in for people. It isn’t saved in the map' },
  { id: 'zones', name: 'Volumes and triggers', key: 'Shift V', about: 'What nobody sees in the game, such as radiation and no building. Shift V goes from those of what is selected to all of them, to none' },
]

export type ZonesShown = 'none' | 'picked' | 'all'
type ZoneView = { zones?: boolean; pickedZones?: boolean }

/** Which volumes and triggers are drawn, in the order Shift V goes through them. */
export const ZONES_SHOWN: { id: ZonesShown; name: string; about: string }[] = [
  { id: 'none', name: 'Off', about: 'None of them' },
  { id: 'picked', name: 'Selected only', about: 'Those of what is selected' },
  { id: 'all', name: 'All', about: 'Those of everything on the map' },
]

export const zonesShown = (view: ZoneView): ZonesShown => (view.zones ? 'all' : view.pickedZones ? 'picked' : 'none')

export function showZones(view: ZoneView, shown: ZonesShown) {
  view.zones = shown === 'all'
  view.pickedZones = shown !== 'none'
}

export function nextZones(view: ZoneView) {
  const next = ZONES_SHOWN[(ZONES_SHOWN.findIndex((x) => x.id === zonesShown(view)) + 1) % ZONES_SHOWN.length]
  showZones(view, next.id)
  return next
}
