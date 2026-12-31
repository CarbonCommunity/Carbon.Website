/** Builds the tools as pages of their own, and the app around it. Vite, Vue and Tailwind come from the site's node_modules. */
import { spawn } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { build, runnerImport } from 'vite'

// Loading the data below makes Vite think of all this as development, with Vue's slow checks in it.
process.env.NODE_ENV = 'production'

const at = (path) => fileURLToPath(new URL(path, import.meta.url))
/** Each language is a build of its own, as on the site. */
const language = process.env.SITE_LANGUAGE || 'en'
/** English is all of the page. The others only have what is different, see src/files.ts. */
const outDir = at(language === 'en' ? 'dist/page' : `dist/languages/${language}`)

// Some of the site's data is put into the code while it is built. It looks for that from the root of the repository.
process.chdir(at('..'))
const load = async (path) => (await runnerImport(at(path), { configFile: false, logLevel: 'error' })).module
const { dataLoaders } = await load('../build/data.ts')
const { translations } = await load('../build/i18n/plugin.ts')
const { LANGUAGES } = await load('../app/lib/languages.ts')
const { locale } = LANGUAGES.find((x) => x.id === language)

const translate = () => translations({ language, hasLinks: false })
const define = { __LANGUAGE__: JSON.stringify(language) }

await build({
  configFile: false,
  logLevel: language === 'en' ? 'info' : 'warn',
  root: at('page'),
  resolve: { alias: { '@': at('../app') } },
  plugins: [translate(), dataLoaders(), vue(), tailwindcss(), { name: 'carbon:language', transformIndexHtml: (html) => html.replace('lang="en-US"', `lang="${locale}"`) }],
  // Nuxt sets these for the site.
  define: { ...define, 'import.meta.client': 'true', 'import.meta.server': 'false', 'import.meta.dev': 'false' },
  worker: { format: 'es', plugins: () => [translate()] },
  build: { outDir, emptyOutDir: true, target: 'esnext', chunkSizeWarningLimit: 4000 },
})

async function buildScript(name, format, file) {
  await build({
    configFile: false,
    logLevel: language === 'en' ? 'info' : 'warn',
    root: at('.'),
    publicDir: false,
    plugins: [translate()],
    define,
    build: {
      ssr: at(`src/${name}.ts`),
      outDir: at('dist'),
      emptyOutDir: false,
      target: 'esnext',
      rollupOptions: { external: ['electron', 'original-fs'], output: { format, entryFileNames: file } },
    },
  })
}
await buildScript('main', 'es', `main-${language}.js`)

if (language !== 'en') {
  const { textsOf } = await load('../build/i18n/report.ts')
  mkdirSync(join(outDir, language), { recursive: true })
  // For reporting a translation. The app has none of the site's pages.
  writeFileSync(join(outDir, language, 'texts.json'), JSON.stringify(textsOf(language).filter(([, , area]) => !area.startsWith('pages'))))
  process.exit()
}

// A preload script has to be CommonJS while the page is sandboxed.
for (const [name, format, file] of [['start', 'es', 'main.js'], ['preload', 'cjs', 'preload.cjs'], ['swap', 'cjs', 'swap.cjs'], ['ai/cli', 'cjs', 'ai.cjs']]) await buildScript(name, format, file)

function buildLanguage(id) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, SITE_LANGUAGE: id }, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code) => (code ? reject(new Error(`The build in "${id}" failed.`)) : resolve()))
  })
}

const waiting = LANGUAGES.map((x) => x.id).filter((x) => x !== 'en')
rmSync(at('dist/languages'), { recursive: true, force: true })
await Promise.all(Array.from({ length: Math.max(1, Math.min(waiting.length, Math.floor(availableParallelism() / 3))) }, async () => {
  while (waiting.length) await buildLanguage(waiting.shift())
}))

/** Fonts, pictures and code without text are the same in every language, so they only have to be there once. */
function removeSame(folder, english) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const [own, other] = [join(folder, entry.name), join(english, entry.name)]
    if (entry.isDirectory()) removeSame(own, other)
    else if (existsSync(other) && readFileSync(own).equals(readFileSync(other))) rmSync(own)
  }
}
for (const { id } of LANGUAGES) if (id !== 'en') removeSame(at(`dist/languages/${id}`), at('dist/page'))

// The site has these beside its code: the examples of the Layout Designer, the clips of the Map Editor, and the blurred pictures behind the pages.
for (const name of ['layout-designer', 'map-editor', 'scenes']) cpSync(at(`../site/public/${name}`), at(`dist/page/${name}`), { recursive: true })

// It needs Rust's own files to build, see the README. Without it the app works, but can't test maps in the game.
const mod = at('server-mod/bin/Release/MapTest.dll')
if (existsSync(mod)) copyFileSync(mod, at('dist/MapTest.dll'))
else if (process.env.CI) throw new Error('The server mod isn’t built.')
else console.warn('No server mod: testing maps in the game won’t work.')

// Rust's items come along, so the pickers for loot and shops work even if the app never was online.
const response = await fetch('https://api.carbonmod.gg/meta/rust/items.json')
if (!response.ok) throw new Error(`Rust's items didn't load: ${response.status}`)
const items = (await response.json()).map(({ Id, ShortName, DisplayName, Hidden }) => ({ Id, ShortName, DisplayName, Hidden }))
mkdirSync(at('dist'), { recursive: true })
writeFileSync(at('dist/items.json'), JSON.stringify(items))
console.log(`${items.length} items`)
