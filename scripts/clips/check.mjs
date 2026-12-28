/**
 * Says which clips of the start screen show an editor that has changed since they were recorded.
 *
 *     npm run clips:check
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SCENES } from './scenes.mjs'

const at = (path) => fileURLToPath(new URL(path, import.meta.url))
const UI = at('../../app/tools/map-editor/ui')
export const OUT = at('../../site/public/map-editor')
/** The look of everything, so all clips show it. */
const LOOK = ['../../../styles/tokens.css', '../../../styles/base.css', '../../../styles/depth.css', '../map-editor.css', 'bars.css', 'panels.css']
/** What each clip was made from, the last time. */
export const MADE_FROM = at('made-from.json')

const filesIn = (path) => (statSync(path).isDirectory() ? readdirSync(path).sort().flatMap((x) => filesIn(join(path, x))) : [path])

/** What a clip shows, as a few letters for each file, and its own scene. Only what is in the files counts, not the spaces. */
export function sourcesOf(name) {
  const scene = SCENES[name]
  const short = (text) => createHash('sha256').update(text.replace(/\s+/g, ' ')).digest('hex').slice(0, 10)
  const files = [...scene.shows, ...LOOK].flatMap((x) => filesIn(join(UI, x)).map((path) => [relative(join(UI, '..'), path).replaceAll('\\', '/'), short(readFileSync(path, 'utf8'))]))
  return { ...Object.fromEntries(files), scene: short([scene.before, scene.run, scene.after].join()) }
}

/** The clips that are old or missing, and what changed. */
export function oldClips() {
  const made = existsSync(MADE_FROM) ? JSON.parse(readFileSync(MADE_FROM, 'utf8')) : {}
  return Object.keys(SCENES).flatMap((name) => {
    if (!made[name] || !existsSync(join(OUT, `${name}.webm`))) return [{ name, changed: ['not recorded yet'] }]
    const now = sourcesOf(name)
    const changed = [...new Set([...Object.keys(now), ...Object.keys(made[name])])].filter((x) => now[x] !== made[name][x])
    return changed.length ? [{ name, changed }] : []
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const old = oldClips()
  for (const { name, changed } of old) console.log(`${name}: ${changed.join(', ')}`)
  console.log(old.length ? `\n${old.length} of ${Object.keys(SCENES).length} clips are old. "npm run clips" records them again. Also look at their steps in scenes.mjs and at what FeatureList.vue says.` : 'All clips show the editor as it is.')
  process.exitCode = old.length ? 1 : 0
}
