/** A folder of shots, or one of scenes. Each kind has its own. */
export interface Folder {
  id: number
  name: string
}

/** What can be in one. */
export interface Filed {
  id: number
  /** Beside the folders without one. */
  folder?: number
}

export interface FolderGroup<T> {
  /** Null for what is in no folder. */
  folder: Folder | null
  items: T[]
}

/** What is in no folder comes first, then one folder after the other. */
export function groupsOf<T extends Filed>(items: T[], folders: Folder[]): FolderGroup<T>[] {
  const known = new Set(folders.map((x) => x.id))
  return [{ folder: null, items: items.filter((x) => x.folder === undefined || !known.has(x.folder)) }, ...folders.map((folder) => ({ folder, items: items.filter((x) => x.folder === folder.id) }))]
}

/** The list is always kept like this, so its order is the one people see, and that of the video. */
export const inOrder = <T extends Filed>(items: T[], folders: Folder[]): T[] => groupsOf(items, folders).flatMap((x) => x.items)

function filed<T extends Filed>({ folder: _, ...item }: T, folder: number | null): T {
  return (folder === null ? item : { ...item, folder }) as T
}

/** Puts some into a folder, or out of all of them with null: in front of another one there, or at the end. */
export function moveTo<T extends Filed>(items: T[], folders: Folder[], ids: ReadonlySet<number>, folder: number | null, before: number | null = null): T[] {
  // In front of one that moves too is in front of the next one that stays.
  const from = before === null ? -1 : items.findIndex((x) => x.id === before)
  const next = from < 0 ? undefined : items.slice(from).find((x) => !ids.has(x.id) && (x.folder ?? null) === folder)
  const moved = items.filter((x) => ids.has(x.id)).map((x) => filed(x, folder))
  const rest = items.filter((x) => !ids.has(x.id))
  const at = next ? rest.indexOf(next) : rest.length
  return inOrder(rest.toSpliced(at, 0, ...moved), folders)
}

/** Puts one folder in front of another, or at the end. */
export function moveFolder(folders: Folder[], id: number, before: number | null): Folder[] {
  const own = folders.find((x) => x.id === id)
  if (!own || before === id) return folders
  const rest = folders.filter((x) => x.id !== id)
  const at = before === null ? -1 : rest.findIndex((x) => x.id === before)
  return rest.toSpliced(at < 0 ? rest.length : at, 0, own)
}

/** What was in a folder that is gone stays, in none. */
export const withoutFolder = <T extends Filed>(items: T[], folders: Folder[], id: number): T[] => inOrder(items.map((x) => (x.folder === id ? filed(x, null) : x)), folders.filter((x) => x.id !== id))
