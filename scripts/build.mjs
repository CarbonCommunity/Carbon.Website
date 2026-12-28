/**
 * Builds the site in every language: English into .output, and the others below it, as in .output/public/de.
 * `npm run build -- en de` only builds those. English has to be one of them, as the others share its pictures.
 */
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, freemem } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const load = async (file) => (await runnerImport(join(root, file), { configFile: false, logLevel: 'error' })).module
const { LANGUAGES } = await load('app/lib/languages.ts')

const asked = process.argv.slice(2)
const languages = LANGUAGES.map((x) => x.id).filter((x) => !asked.length || asked.includes(x))
for (const x of asked) if (!languages.includes(x)) throw new Error(`There is no language "${x}".`)
if (!languages.includes('en')) throw new Error('English has to be built, too.')

// Reading the file above makes Vite think of all this as development.
const { NODE_ENV: _, ...env } = process.env

const running = new Set()
function build(language) {
  const begin = Date.now()
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, 'node_modules/nuxt/bin/nuxt.mjs'), 'build'], { cwd: root, env: { ...env, SITE_LANGUAGE: language }, stdio: ['ignore', 'pipe', 'pipe'] })
    running.add(child)
    let log = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (log += data))
    child.on('error', reject)
    child.on('exit', (code) => {
      running.delete(child)
      if (code) {
        console.error(log)
        for (const other of running) other.kill()
        return reject(new Error(`The build in "${language}" failed.`))
      }
      for (const line of new Set(log.split('\n').filter((x) => /\bWARN\b|warning/i.test(x)))) console.warn(`${language}: ${line.trim()}`)
      console.log(`${language}: ${Math.round((Date.now() - begin) / 1000)} s`)
      resolve()
    })
  })
}

// Each takes about 5 GB and two cores. What others need for their work stays free.
const atOnce = Math.max(1, Math.min(languages.length, Math.floor(availableParallelism() / 2), Math.floor(freemem() / 6e9)))
const waiting = [...languages]
await Promise.all(Array.from({ length: atOnce }, async () => {
  while (waiting.length) await build(waiting.shift())
}))

const { textsOf } = await load('build/i18n/report.ts')
for (const language of languages) {
  if (language === 'en') continue
  const from = join(root, 'node_modules/.cache/languages', language, 'public', language)
  if (!existsSync(join(from, 'index.html'))) throw new Error(`The build in "${language}" has no pages.`)
  const to = join(root, '.output/public', language)
  rmSync(to, { recursive: true, force: true })
  mkdirSync(to, { recursive: true })
  cpSync(from, to, { recursive: true })
  // For reporting a translation: which English text is behind the one on the page.
  writeFileSync(join(to, 'texts.json'), JSON.stringify(textsOf(language)))
}
