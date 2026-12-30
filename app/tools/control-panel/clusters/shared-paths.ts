import { listFiles, FILE_PLACES, type FilePlaceKind } from '../../server/files'
import type { ServerEntry } from '../../server/servers'
import { isInside, storeOf } from '../files/store'
import { sessionOf, type Session } from '../session'

/**
 * A file that is on several servers, as `place:path/in/it`. Switches can put Carbon's folders anywhere, and every server names
 * its folder in `server` differently, so the same file can have another path on each.
 */
export type SharedPath = string

/** `identity` is the folder in `server` with the cfg and the map of this server, `root` everything that isn't in another place. */
type Place = FilePlaceKind | 'identity' | 'root'
export type Places = Partial<Record<Place, string>>

const IDENTITY = 'identity:'
/** Those that aren't in Carbon's folder under their own name. */
const USUAL: Partial<Record<FilePlaceKind, string>> = { settings: 'carbon', harmony: 'HarmonyMods' }

/** The name of its folder in `server`, or nothing when there is no telling. */
async function findIdentity(session: Session) {
  if (session.can('console_input') && session.can('console_view')) {
    const answer = await session.askConsole('server.identity', (x) => x.startsWith('server.identity:'))
    const name = /^server\.identity:\s*"([^"]+)"/.exec(answer ?? '')?.[1]
    if (name) return `server/${name}`
  }
  try {
    const folders = (await listFiles(session.link, 'server')).entries.filter((x) => x.kind === 'folder')
    return folders.length === 1 ? folders[0].path : undefined
  } catch {
    return undefined
  }
}

const found = new WeakMap<Session, { visit: number; places: Promise<Places> }>()

async function askPlaces(entry: ServerEntry, session: Session): Promise<Places> {
  const store = storeOf(entry, session)
  await store.loadFolder('')
  await store.findPlace('carbon')
  const carbon = store.placeOf('carbon') ?? 'carbon'
  // Older servers don't say where all of them are.
  return { ...Object.fromEntries(FILE_PLACES.map((x) => [x, store.placeOf(x) ?? (USUAL[x] ?? `${carbon}/${x}`)])), root: '' }
}

/** Where Carbon's folders are on this server. Only starting it again can change that. */
function carbonPlacesOf(entry: ServerEntry) {
  const session = sessionOf(entry)!
  const { visit } = session.data
  const known = found.get(session)
  if (known?.visit === visit) return known.places
  const places = askPlaces(entry, session)
  found.set(session, { visit, places })
  places.catch(() => found.delete(session))
  return places
}

/** Everywhere the shared path leads, or all there is. Its folder in `server` takes a question, so that is only asked for when it's needed. */
export async function placesOf(entry: ServerEntry, shared: SharedPath = IDENTITY): Promise<Places> {
  const places = await carbonPlacesOf(entry)
  if (!shared.startsWith(IDENTITY)) return places
  return { ...places, identity: (places.identity ??= await findIdentity(sessionOf(entry)!)) }
}

export function toShared(places: Places, path: string): SharedPath {
  const [place, folder] = Object.entries(places)
    .filter(([place, folder]) => place !== 'root' && folder !== undefined && isInside(path, folder))
    .sort((a, b) => b[1].length - a[1].length)[0] ?? ['root', '']
  return `${place}:${path.slice(folder.length).replace(/^\//, '')}`
}

const split = (shared: SharedPath) => [shared.slice(0, shared.indexOf(':')) as Place, shared.slice(shared.indexOf(':') + 1)] as const

/** Its path on one server. Null when that server doesn't say where such files are. */
export function toReal(places: Places, shared: SharedPath) {
  const [place, rest] = split(shared)
  const folder = places[place]
  return folder === undefined ? null : [folder, rest].filter(Boolean).join('/')
}

export const joinShared = (folder: SharedPath, name: string): SharedPath => `${folder}${folder.endsWith(':') ? '' : '/'}${name}`

/** Files that are only read when the server starts, or that something on it writes over. */
export const isWrittenByServer = (shared: SharedPath) => /^(data|identity|logs|profiles):/.test(shared)
