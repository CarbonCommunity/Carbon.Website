import { createFile, deleteFile, listFiles, moveFile, readFile, saveFile } from '../../server/files'
import { CallError } from '../../server/link'
import type { ServerConnection } from '../../server/types'
import { folderOfPath, nameOfPath } from '../files/store'

/**
 * The same for the same text. Encodings and line ends don't count: a new file is always UTF-8, and Windows and Linux end lines
 * differently.
 */
export function digestOf(text: string) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  let length = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 13 && text.charCodeAt(i + 1) === 10) continue
    length++
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${length} ${(b >>> 0).toString(36)} ${(a >>> 0).toString(36)}`
}

/** Makes the folder and those around it when they aren't there. */
async function ensureFolder(link: ServerConnection, folder: string, known: Set<string>) {
  if (!folder || known.has(folder)) return
  try {
    await listFiles(link, folder)
  } catch (error) {
    // Anything else means that it isn't there.
    if (error instanceof CallError) throw error
    await ensureFolder(link, folderOfPath(folder), known)
    await createFile(link, folderOfPath(folder), nameOfPath(folder), true)
  }
  known.add(folder)
}

/** Written under another name first, so Carbon never loads half a plugin. Doesn't replace a file that came up in between. */
async function addFile(link: ServerConnection, path: string, text: string, folders: Set<string>) {
  const folder = folderOfPath(path)
  await ensureFolder(link, folder, folders)
  const part = await createFile(link, folder, `${nameOfPath(path)}.${Math.random().toString(36).slice(2, 8)}.part`, false)
  try {
    await saveFile(link, part, text, null)
    await moveFile(link, part, folder, nameOfPath(path))
  } catch (error) {
    await deleteFile(link, part).catch(() => {})
    throw error
  }
}

export interface FileChange {
  path: string
  /** The digest of what is there as far as anyone here knows. Null for nothing. */
  expected: string | null
  /** Null takes the file away. */
  text: string | null
}

/**
 * Changes one file, unless someone else did since it was looked at. Gives the text it had, or null when it's new.
 * `folders` are those known to be there.
 */
export async function changeFile(link: ServerConnection, { path, expected, text }: FileChange, folders: Set<string>) {
  if (expected === null) {
    if (text !== null) await addFile(link, path, text, folders)
    return null
  }
  const now = await readFile(link, path)
  if (now.isCut || digestOf(now.text) !== expected) throw new Error('It changed on this server since it was compared.')
  if (text === null) await deleteFile(link, path)
  else await saveFile(link, path, text, now.version)
  return now.text
}
