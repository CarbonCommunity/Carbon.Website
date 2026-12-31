import { inOrder, type Folder } from './showcase-folders'
import { markOf, nextId, readShowcase, type Scene, type Shot, type ShowcaseData, showcaseFile } from './showcase'

/** Shots and scenes in a file of their own, for where no map keeps them. */
export const SHOTS_ENDING = '.carbonshots'
const KIND = 'carbon-shots'
const VERSION = 1
/** With the logo and a small picture of every view none gets close to this (bytes). */
const LARGEST = 200 * 2 ** 20

export interface Shots {
  data: ShowcaseData
  logo: string | null
}

/** `world` tells maps apart. */
export function writeShots({ data, logo }: Shots, map: string, world: string) {
  return new Blob([JSON.stringify({ kind: KIND, version: VERSION, map, world, ...showcaseFile(data), logo })], { type: 'application/json' })
}

export async function readShots(file: Blob): Promise<Shots & { world: string }> {
  if (file.size > LARGEST) throw new Error('This file is too large to be one with shots.')
  let content: any = null
  try {
    content = JSON.parse(await file.text())
  } catch {
    // Said below.
  }
  if (content?.kind !== KIND) throw new Error('This isn’t a file with shots and scenes.')
  if (content.version > VERSION) throw new Error('This file is from a newer version of this page. Reload it.')
  const { data, logo } = readShowcase(content)!
  return { data, logo, world: typeof content.world === 'string' ? content.world : '' }
}

const isAlike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Puts others behind those that are there. They go on looking the way they did: where what is for all differs, they get their own. */
export function withShots(own: Shots, more: Shots): Shots {
  const { data } = own
  // Nothing is lost then, and what is for all belongs to them.
  if (!data.shots.length && !data.scenes.length) return more
  const hasLook = !isAlike(data.look, more.data.look)
  const hasMark = !isAlike(data.mark, more.data.mark)

  function add<T extends Shot | Scene>(items: T[], folders: Folder[], added: T[], theirs: Folder[], isVideo: boolean) {
    const [id, folder] = [nextId(items), nextId(folders)]
    const all = [...folders, ...theirs.map((x, i) => ({ ...x, id: folder + i }))]
    const next = added.map((x, i): T => ({
      ...x,
      id: id + i,
      ...(x.folder === undefined ? {} : { folder: folder + theirs.findIndex((one) => one.id === x.folder) }),
      ...(hasLook && !x.look ? { look: more.data.look } : {}),
      ...(hasMark && !x.mark ? { mark: { ...markOf(more.data, x, isVideo), onPictures: true, onVideo: true } } : {}),
    }))
    return { items: inOrder([...items, ...next], all), folders: all }
  }

  const shots = add(data.shots, data.shotFolders, more.data.shots, more.data.shotFolders, false)
  const scenes = add(data.scenes, data.sceneFolders, more.data.scenes, more.data.sceneFolders, true)
  return { logo: own.logo ?? more.logo, data: { ...data, shots: shots.items, shotFolders: shots.folders, scenes: scenes.items, sceneFolders: scenes.folders } }
}
