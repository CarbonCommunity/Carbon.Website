import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize } from 'node:path'
import { app } from 'electron'
import type { AiFile } from '../../../app/tools/map-editor/model/desktop'
import { knowMap } from '../maps'

/** Files an AI wrote since the app started. It may write over those again. */
const written = new Set<string>()
const lower = (path: string) => path.toLowerCase()
const folder = () => join(app.getPath('documents'), 'Carbon Suite')

/** Where the copy of a map goes when nobody said where: always the same file while the app runs, and never one from before. */
function freshCopy(name: string) {
  const plain = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim() || 'map'
  for (let i = 1; ; i++) {
    const path = join(folder(), `${plain}-ai${i === 1 ? '' : `-${i}`}.map`)
    if (written.has(lower(path)) || !existsSync(path)) return path
  }
}

/** Lets the page write one file that an AI asked for. */
export async function fileFor(name: string, wanted: string | undefined, mayReplace: boolean): Promise<AiFile | { problem: string }> {
  let path = freshCopy(name)
  if (wanted !== undefined) {
    if (/^[\\/]{2}/.test(wanted)) return { problem: 'It can only be saved on a drive of this computer.' }
    if (/[*?"<>|\u0000-\u001f]/.test(wanted) || wanted.replace(/^[a-z]:/i, '').includes(':')) return { problem: 'Windows doesn’t allow a name like that.' }
    if (/^[a-z]:(?![\\/])/i.test(wanted) || /^[\\/]/.test(wanted)) return { problem: 'Give a whole path with the drive, or only a name.' }
    path = isAbsolute(wanted) ? normalize(wanted) : join(folder(), basename(wanted))
    if (!/\.map$/i.test(path)) path += '.map'
    if (isAbsolute(wanted) && !existsSync(dirname(path))) return { problem: `There is no folder ${dirname(path)}.` }
    if (existsSync(path) && !mayReplace && !written.has(lower(path))) return { problem: `${path} is there already. Pick another name, or set "replaces" if the person wants it to be replaced.` }
  }
  await mkdir(dirname(path), { recursive: true })
  written.add(lower(path))
  return { id: knowMap(path).id, name: basename(path), path }
}
