import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Language } from '../../app/lib/languages'
import type { Message } from './messages'

export const root = fileURLToPath(new URL('../..', import.meta.url)).replaceAll('\\', '/').replace(/\/$/, '')
export const catalogDir = `${root}/i18n`

/** One text for all files, or a different one for files whose path ends like one of the names. "*" is for the others. */
export type Entry = string | Record<string, string>
export type Catalog = Record<string, Entry>

/** Which catalog has the text of a file. The first that fits. */
const AREAS: [start: string, area: string][] = [
  ['site/owners/', 'pages-owners'],
  ['site/devs/', 'pages-devs'],
  ['site/', 'pages'],
  ['app/tools/map-editor/', 'map-editor'],
  ['app/tools/control-panel/', 'control-panel'],
  ['app/tools/layout-designer/', 'layout-designer'],
  ['app/tools/', 'tools'],
  ['desktop/', 'suite'],
  ['', 'site'],
]
export const AREA_NAMES = AREAS.map(([, area]) => area)

/** `file` is a path in the repository. */
export const areaOf = (file: string) => AREAS.find(([start]) => file.startsWith(start))![1]

export function readJson<T>(path: string, fallback: T): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : fallback
}

export const readCatalog = (language: Language, area: string) => readJson<Catalog>(`${catalogDir}/${language}/${area}.json`, {})

/**
 * Strings that look like text, but are for the program or have to stay English, by file. "*" as the text stands for all of a file,
 * and as the file for all files.
 */
export function readNotText(): (file: string) => (key: string) => boolean {
  const folder = `${catalogDir}/not-text`
  const lists = existsSync(folder) ? readdirSync(folder).map((name) => readJson<Record<string, string[]>>(`${folder}/${name}`, {})) : []
  const everywhere = lists.flatMap((x) => x['*'] ?? [])
  return (file) => {
    const own = new Set([...everywhere, ...lists.flatMap((x) => x[file] ?? [])])
    return own.has('*') ? () => true : (key) => own.has(key)
  }
}

/** Strings that are text although they don't look like it, by file: single words in small letters. */
export function readAlsoText() {
  const files = readJson<Record<string, string[]>>(`${catalogDir}/also-text.json`, {})
  return (file: string): ReadonlySet<string> => new Set(files[file])
}

export function entryFor(entry: Entry | undefined, file: string) {
  if (typeof entry !== 'object') return entry
  const own = Object.keys(entry).find((end) => end !== '*' && file.endsWith(end))
  return entry[own ?? '*']
}

/** Finds translations for one language. Reads each catalog once. */
export function createTranslator(language: Language) {
  const catalogs = new Map<string, Catalog>()
  const notText = readNotText()
  return (file: string) => {
    const area = areaOf(file)
    if (!catalogs.has(area)) catalogs.set(area, readCatalog(language, area))
    const catalog = catalogs.get(area)!
    const isSkipped = notText(file)
    return ({ key }: Pick<Message, 'key'>) => (isSkipped(key) || !Object.hasOwn(catalog, key) ? undefined : entryFor(catalog[key], file))
  }
}
