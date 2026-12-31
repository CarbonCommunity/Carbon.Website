import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { LANGUAGES, type Language } from '../../app/lib/languages'
import { pageTokens } from '../markdown'
import { AREA_NAMES, areaOf, type Catalog, catalogDir, entryFor, readAlsoText, readCatalog, readNotText, root } from './catalogs'
import { collectMarkdown, lineFault } from './markdown'
import { collectScript, collectVue, faultOf, type Message } from './messages'

export interface Found {
  file: string
  line: number
  message: Message
}

const languages = LANGUAGES.map((x) => x.id).filter((x) => x !== 'en')
export const formsOf = (language: Language) => (language === 'zh' ? 1 : language === 'ru' ? 3 : 2)

/** Everything that looks like text, in the files that git knows or could know. */
export function collectAll(only = ''): Found[] {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'app', 'site', 'desktop/page', 'desktop/src'], { cwd: root, encoding: 'utf8' }).split('\n')
  const all: Found[] = []
  const alsoText = readAlsoText()
  for (const file of files) {
    if (!/\.(vue|ts|md)$/.test(file) || /\.d\.ts$|^app\/lib\/(plural|languages)\.ts$|^(app\/tools\/map-editor|desktop\/src)\/ai\/|^site\/public\//.test(file) || !file.startsWith(only)) continue
    let code: string
    try {
      code = readFileSync(`${root}/${file}`, 'utf8').replaceAll('\r\n', '\n')
    } catch {
      continue // Deleted, but git still has it.
    }
    const messages = file.endsWith('.vue') ? collectVue(code, alsoText(file)) : file.endsWith('.ts') ? collectScript(code, alsoText(file)) : collectMarkdown(code, pageTokens(code, file.slice('site/'.length)), (text) => console.warn(`${file}: can't find "${text}"`))
    const starts = [0, ...[...code.matchAll(/\n/g)].map((x) => x.index + 1)]
    let line = 0
    for (const message of messages.sort((a, b) => a.start - b.start || b.end - a.end)) {
      while (line + 1 < starts.length && starts[line + 1]! <= message.start) line++
      all.push({ file, line: line + 1, message })
    }
  }
  const notText = readNotText()
  const tests = new Map(files.map((file) => [file, notText(file)]))
  return all.filter(({ file, message }) => !tests.get(file)!(message.key))
}

/** Texts without a translation, each with the first file it is in. */
function missing(language: Language, found: Found[]) {
  const byArea = new Map<string, Map<string, Found>>()
  const catalogs = new Map(AREA_NAMES.map((area) => [area, readCatalog(language, area)]))
  for (const x of found) {
    const area = areaOf(x.file)
    const catalog = catalogs.get(area)!
    if (Object.hasOwn(catalog, x.message.key) && entryFor(catalog[x.message.key], x.file) !== undefined) continue
    if (!byArea.has(area)) byArea.set(area, new Map())
    if (!byArea.get(area)!.has(x.message.key)) byArea.get(area)!.set(x.message.key, x)
  }
  return byArea
}

const oneLine = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll('\t', '\\t')
const manyLines = (text: string) => text.replace(/\\(.)/g, (_, x: string) => (x === 'n' ? '\n' : x === 't' ? '\t' : x))

/** Says for each language how much has a translation, and what is wrong with those that are there. */
export function status() {
  const found = collectAll()
  const keys = new Set(found.map((x) => `${areaOf(x.file)}\0${x.message.key}`))
  console.log(`${keys.size} texts`)
  let faults = 0
  for (const language of languages) {
    const areas = missing(language, found)
    const count = [...areas.values()].reduce((sum, x) => sum + x.size, 0)
    const parts = [...areas].map(([area, x]) => `${area} ${x.size}`).join(', ')
    console.log(`${language}: ${count ? `${count} missing (${parts})` : 'complete'}`)
    for (const { file, line, message } of found) {
      const translation = entryFor(readCached(language, areaOf(file))[message.key], file)
      const fault = translation !== undefined && check(message, translation, language)
      if (fault) console.log(`  ${file}:${line} ${fault}: ${translation}`)
      if (fault) faults++
    }
  }
  return faults
}

const cached = new Map<string, Catalog>()
function readCached(language: Language, area: string) {
  const key = `${language}/${area}`
  if (!cached.has(key)) cached.set(key, readCatalog(language, area))
  return cached.get(key)!
}

const check = (message: Message, translation: string, language: Language) => (message.kind === 'line' ? lineFault(message.key, translation) : faultOf(message, translation, formsOf(language)))

/** Behind a text in a list: other files with the same one. */
const ALSO = '\t<- also in '

/** Writes what is missing into lists of a handy size: a number and the text in each line, below the file it is from. */
export function list(folder: string, language: Language, size = 700, only = '') {
  if (!languages.includes(language)) throw new Error(`There is no language "${language}".`)
  // Never empties a folder itself: whatever is in there may be somebody's work.
  if (existsSync(folder) && readdirSync(folder).length) throw new Error(`${folder} isn't empty.`)
  mkdirSync(folder, { recursive: true })
  const written: string[] = []
  const all = collectAll()
  const files = new Map<string, Set<string>>()
  for (const { file, message } of all) {
    const key = `${areaOf(file)}\0${message.key}`
    files.set(key, (files.get(key) ?? new Set()).add(file.split('/').at(-1)!))
  }
  for (const [area, texts] of missing(language, all)) {
    if (only && area !== only) continue
    let part = 0
    let lines: string[] = []
    let file = ''
    let count = 0
    const keys: Record<string, string> = {}
    const flush = () => {
      if (!lines.length) return
      const path = `${folder}/${area}-${String(++part).padStart(2, '0')}.txt`
      writeFileSync(path, `${lines.join('\n')}\n`)
      written.push(path)
      lines = []
      count = 0
    }
    let id = 0
    for (const [key, found] of texts) {
      if (found.file !== file) {
        if (count >= size) flush()
        file = found.file
        lines.push(`## ${file}`)
      } else if (!lines.length) lines.push(`## ${file}`)
      keys[++id] = key
      const others = key.length < 25 ? [...files.get(`${area}\0${key}`)!].slice(1, 6) : []
      lines.push(`${id}\t${oneLine(key)}${others.length ? ALSO + others.join(', ') : ''}`)
      if (++count >= size * 1.3) flush()
    }
    flush()
    writeFileSync(`${folder}/${area}.keys.json`, JSON.stringify(keys))
  }
  return written
}

/**
 * Takes a list back in, with the translation behind each number. Says what can't be used, and keeps the rest.
 * A line like "12@TopBar.vue" is only for files whose path ends like that, next to the "12" for the others.
 */
export function take(folder: string, language: Language, paths: string[]) {
  const all = new Map<string, Message>()
  for (const { file, message } of collectAll()) all.set(`${areaOf(file)}\0${message.key}`, message)
  const problems: string[] = []
  let count = 0
  for (const path of paths) {
    const area = AREA_NAMES.toSorted((a, b) => b.length - a.length).find((x) => path.replaceAll('\\', '/').split('/').at(-1)!.startsWith(`${x}-`) || path.endsWith(`${x}.txt`))!
    const keys = JSON.parse(readFileSync(`${folder}/${area}.keys.json`, 'utf8')) as Record<string, string>
    const catalog = readCatalog(language, area)
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      if (!line.trim() || line.startsWith('##')) continue
      const [, id, place, text] = /^(\d+)(@\S+)?\t(.*)$/.exec(line.split(ALSO)[0]!) ?? []
      const key = id && keys[id]
      if (!key) {
        problems.push(`${path}: no such number: ${line.slice(0, 80)}`)
        continue
      }
      const message = all.get(`${area}\0${key}`)
      if (!message) continue
      // Editors and people drop the space at the end of a line, and the next word would stick to it. Chinese has none.
      const translation = manyLines(text!) + (key.endsWith(' ') && language !== 'zh' && !/\s$/.test(text!) ? ' ' : '')
      const fault = check(message, translation, language)
      if (fault) problems.push(`${id}\t${fault}\n\t${oneLine(key)}\n\t${text}`)
      else {
        const known = Object.hasOwn(catalog, key) ? catalog[key] : undefined
        const own = typeof known === 'object' ? known : known === undefined ? {} : { '*': known }
        if (place) catalog[key] = { ...own, [place.slice(1)]: translation }
        else catalog[key] = typeof known === 'object' ? { ...known, '*': translation } : translation
        count++
      }
    }
    write(language, area, catalog)
  }
  return { count, problems }
}

export function write(language: Language, area: string, catalog: Catalog) {
  mkdirSync(`${catalogDir}/${language}`, { recursive: true })
  const sorted = Object.fromEntries(Object.entries(catalog).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  writeFileSync(`${catalogDir}/${language}/${area}.json`, `${JSON.stringify(sorted, null, 2)}\n`)
}

/** Takes out translations of texts that are no longer there. */
export function clean() {
  const keys = new Set(collectAll().map((x) => `${areaOf(x.file)}\0${x.message.key}`))
  let count = 0
  for (const language of languages) {
    for (const area of AREA_NAMES) {
      const catalog = readCatalog(language, area)
      const old = Object.keys(catalog).filter((key) => !keys.has(`${area}\0${key}`))
      for (const key of old) delete catalog[key]
      if (old.length) write(language, area, catalog)
      count += old.length
    }
  }
  return count
}
