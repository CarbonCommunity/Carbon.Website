/**
 * Records the clips of "What you can do here" on the start screen of the Map Editor, from the real editor. README.md has
 * what it needs.
 *
 *     npm run clips                  the ones that are old, see check.mjs
 *     npm run clips -- shape paint   these
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, Page, wait } from './browser.mjs'
import { MADE_FROM, oldClips, OUT, sourcesOf } from './check.mjs'
import { film } from './film.mjs'
import { go, plant, SCENES, tidy } from './scenes.mjs'

const at = (path) => fileURLToPath(new URL(path, import.meta.url))
const EDITOR = process.env.EDITOR_URL ?? 'http://localhost:4173/tools/map-editor/'
const RELAY = 'http://127.0.0.1:8787'
const LIST = at('../../app/tools/map-editor/ui/feature-clips.ts')
/** This many at the same time, each in a browser of its own. */
const CREWS = 2
/** Without what is there for someone new. And sharing goes through a relay on this computer, not through the one people use. */
const PREPARE = `{
  try {
    localStorage.setItem('map-editor-tips', '{"isOn":false}')
    localStorage.setItem('map-editor-guide', '{"isOffered":true}')
  } catch {}
  const Real = WebSocket
  window.WebSocket = class extends Real {
    constructor(url, ...more) {
      super(String(url).replace(/^wss:\\/\\/[^/]+/, '${RELAY.replace('http', 'ws')}'), ...more)
    }
  }
}`

/** Where Steam has Rust, or RUST says. */
function findRust() {
  if (process.env.RUST) return process.env.RUST
  const list = 'C:/Program Files (x86)/Steam/steamapps/libraryfolders.vdf'
  const folders = existsSync(list) ? [...readFileSync(list, 'utf8').matchAll(/"path"\s+"([^"]+)"/g)].map((x) => x[1].replaceAll('\\\\', '/')) : []
  const rust = folders.map((x) => `${x}/steamapps/common/Rust`).find((x) => existsSync(`${x}/Bundles`))
  if (!rust) throw new Error('Rust isn’t here. Say where it is with RUST=...')
  return rust
}

/** Starts what the editor needs, and gives back what stops it. With EDITOR_URL everything is there already. */
async function serve() {
  if (process.env.EDITOR_URL) return () => {}
  console.log('Building the site')
  if (spawnSync('npm run build', { cwd: at('../..'), shell: true, stdio: ['ignore', 'ignore', 'inherit'] }).status) throw new Error('The site doesn’t build.')
  const started = [
    spawn('npm run preview', { cwd: at('../..'), shell: true, stdio: 'ignore' }),
    spawn('npx wrangler dev -c wrangler.jsonc --port 8787', { cwd: at('../../relay'), shell: true, stdio: 'ignore' }),
  ]
  const stop = () => started.forEach((x) => (process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(x.pid), '/t', '/f']) : x.kill()))
  for (const url of [EDITOR, RELAY]) {
    for (let i = 0; !(await fetch(url).catch(() => null)); i++) {
      if (i > 120) {
        stop()
        throw new Error(`Nothing answers at ${url}`)
      }
      await wait(500)
    }
  }
  return stop
}

/** Until everything near the camera is there. The editor says so a little later than it starts. */
async function settle(page) {
  for (let calm = 0; calm < 12; calm++) {
    await page.until(`!document.body.innerText.includes('Loading nearby objects')`, { most: 120_000, what: 'the objects' })
    await wait(250)
  }
  await page.calm()
}

/** The list is code, as the translations only look for texts there. What comes before the list stays as it is. */
const [intro, listed] = readFileSync(LIST, 'utf8').split(/(?<=export default )/)
const list = JSON.parse(listed)
const made = existsSync(MADE_FROM) ? JSON.parse(readFileSync(MADE_FROM, 'utf8')) : {}
const films = []
/** After each clip, so none is lost when a later one fails. */
function keep() {
  const write = (path, of, before = '') => writeFileSync(path, `${before}${JSON.stringify(Object.fromEntries(Object.keys(SCENES).filter((x) => of[x]).map((x) => [x, of[x]])), null, 2)}\n`)
  write(LIST, list, intro)
  write(MADE_FROM, made)
}

/** One browser with one map, for some of the clips. */
async function crew(number, names, rust) {
  const browser = await launch(join(process.env.CLIPS_PROFILE ?? join(tmpdir(), 'carbon-clips'), String(number)))
  const pages = []
  const open = async (url) => {
    const page = await Page.open(browser.port, url, { width: 1280, height: 720, scale: 1.5, prepare: PREPARE })
    pages.push(page)
    return page
  }

  /** Someone else opens the link. They come close, and what it gives makes them say something. */
  const invite = async (link) => {
    const friend = await open(link)
    await friend.until(`document.querySelector('[data-guide="tool-select"]')`, { what: 'the friend to join' })
    await wait(2500)
    await go(friend, 'H9')
    await friend.move([640, 420], 100)
    await friend.wheel(-120, 7)
    return async () => {
      await friend.click('input[aria-label="Message"]')
      await friend.type('Nice! I will do the roads', 10)
      await friend.key('Enter')
      await wait(300)
    }
  }

  const take = async (page, name) => {
    const scene = SCENES[name]
    try {
      if (!scene.isAtStart) await tidy(page)
      await scene.before?.(page)
      await wait(500)
      await settle(page)
      await page.record()
      await wait(150)
      await scene.run(page, invite)
      const taken = await page.stop()
      await scene.after?.(page)
      const path = join(OUT, name)
      films.push(
        film(taken, path).then((steps) => {
          list[name] = { version: createHash('sha256').update(readFileSync(`${path}.webm`)).digest('hex').slice(0, 8), steps }
          made[name] = sourcesOf(name)
          keep()
          console.log(`${name}: ${(taken.frames.at(-1).time - taken.frames[0].time).toFixed(1)} s`)
        }).catch((problem) => {
          process.exitCode = 1
          console.error(`${name}: ${problem.message}`)
        }),
      )
    } catch (problem) {
      process.exitCode = 1
      const picture = join(tmpdir(), `clip-${name}.jpg`)
      await page.shoot(picture)
      console.error(`${name}: ${problem.message} (${picture})`)
      if (page.frames) await page.stop()
    }
  }

  try {
    const page = await open(EDITOR)
    await page.until(`document.querySelector('.models input[webkitdirectory]')`)
    await wait(1500)
    await page.files('.models input[webkitdirectory]', [rust])
    await page.until(`/is open/.test(document.querySelector('.models')?.innerText)`, { what: 'the files of Rust' })
    await page.until(`document.querySelector('.new .rules')`, { what: 'the monuments' })
    await plant(page)
    await wait(1500)
    for (const name of names.filter((x) => SCENES[x].isAtStart)) await take(page, name)
    const others = names.filter((x) => !SCENES[x].isAtStart).sort((a, b) => !!SCENES[a].isLast - !!SCENES[b].isLast)
    if (others.length) {
      await page.click('.create')
      await page.until(`document.querySelector('[data-guide="tool-select"]')`, { what: 'the map' })
      await wait(4000)
      for (const name of others) await take(page, name)
    }
    for (const x of pages) for (const problem of x.errors) console.error('On the page:', problem)
  } finally {
    browser.close()
  }
}

const picked = process.argv.slice(2)
const unknown = picked.filter((x) => !SCENES[x])
if (unknown.length) throw new Error(`No such clips: ${unknown.join(', ')}`)
const names = picked.length ? picked : oldClips().map((x) => x.name)
if (!names.length) {
  console.log('All clips show the editor as it is.')
  process.exit()
}
const rust = findRust()
const stop = await serve()
try {
  mkdirSync(OUT, { recursive: true })
  const count = Math.min(CREWS, names.length)
  const crews = Array.from({ length: count }, (_, i) => crew(i, names.filter((_, k) => k % count === i), rust))
  for (const { reason } of await Promise.allSettled(crews)) {
    if (!reason) continue
    console.error(reason.message)
    process.exitCode = 1
  }
  await Promise.all(films)
} finally {
  stop()
}
process.exit()
