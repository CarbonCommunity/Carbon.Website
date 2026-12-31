import type { Plugin } from 'vite'
import { href, LANGUAGES, type Language } from '../../app/lib/languages'
import { createTranslator, readAlsoText, root } from './catalogs'
import { collectLinks, collectScript, collectVue, HREF, type Message, PLURAL, type Range, readVue, rewrite, withLocale } from './messages'

const RUNTIME: [name: string, code: string][] = [
  [PLURAL, `import { plural as ${PLURAL} } from '${root}/app/lib/plural.ts'`],
  [HREF, `import { href as ${HREF} } from '${root}/app/lib/languages.ts'`],
]

/** Folders whose code has text of ours. */
const OURS = /^(app|desktop\/(page|src))\//
/** These work for the build or for all languages. */
const OTHERS = /^(app\/lib\/(plural|languages)\.ts$|app\/tools\/map-editor\/ai\/|desktop\/src\/ai\/)/

interface Options {
  language: Language
  /** The app opens links of the site itself, and its own pages have the same address in every language. */
  hasLinks?: boolean
}

/** Puts the translations into the code while it is built, so pages come out as if they had been written in the language. */
export function translations({ language, hasLinks = true }: Options): Plugin {
  const { locale } = LANGUAGES.find((x) => x.id === language)!
  const translator = createTranslator(language)
  const alsoText = readAlsoText()

  return {
    name: 'carbon:translations',
    enforce: 'pre',
    transform(code, id) {
      if (language === 'en' || id.startsWith('\0') || id.includes('?')) return
      const file = id.replaceAll('\\', '/').replace(`${root}/`, '')
      if (!OURS.test(file) || OTHERS.test(file) || file.includes('node_modules/')) return
      if (file.endsWith('.vue')) return { code: translateVue(withLocale(code, locale), translator(file), language, hasLinks, alsoText(file)), map: null }
      if (!/\.ts$/.test(file) || /\.(data|d)\.ts$/.test(file)) return
      return { code: translateScript(withLocale(code, locale), translator(file), language, alsoText(file)), map: null }
    },
  }
}

/** The same for the files that make data for pages, which the build runs. */
export function dataTranslations(language: Language): Plugin {
  const translator = createTranslator(language)
  const alsoText = readAlsoText()
  const { locale } = LANGUAGES.find((x) => x.id === language)!
  return {
    name: 'carbon:data-translations',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0]!.replaceAll('\\', '/').replace(`${root}/`, '')
      if (language === 'en' || !OURS.test(file) || OTHERS.test(file) || !file.endsWith('.ts')) return
      return { code: translateScript(withLocale(code, locale), translator(file), language, alsoText(file)), map: null }
    },
  }
}

type Translate = (message: Message) => string | undefined

const importsFor = (code: string) =>
  RUNTIME.filter(([name]) => code.includes(`${name}(`))
    .map(([, line]) => line)
    .join('\n')

export function translateScript(code: string, translate: Translate, language: Language, also?: ReadonlySet<string>) {
  const { code: out, isChanged } = rewrite(code, collectScript(code, also), translate, language === 'de')
  if (!isChanged) return code
  const imports = importsFor(out)
  return imports ? `${imports}\n${out}` : out
}

export function translateVue(code: string, translate: Translate, language: Language, hasLinks: boolean, also?: ReadonlySet<string>) {
  const { root: template } = readVue(code)
  const links = template && hasLinks ? collectLinks(template, code).map(linkMessage(code, language)) : []
  // Links are always written again. The marker can't be a text, as those have letters.
  const { code: out, isChanged } = rewrite(code, [...collectVue(code, also), ...links], (message) => (message.key === LINK ? LINK : translate(message)), language === 'de')
  return isChanged ? withImports(out) : code
}

const LINK = '\0'

function linkMessage(code: string, language: Language) {
  return ({ range, isBound }: { range: Range; isBound: boolean }): Message => {
    const inner = { type: 'value' as const, ...range }
    return {
      ...range,
      key: LINK,
      parts: new Map([['x', inner]]),
      kind: 'attribute',
      write: (_, partOf) => (isBound ? `${HREF}(${partOf(inner)})` : `"${href(code.slice(range.start, range.end).replace(/^["']|["']$/g, ''), language)}"`),
    }
  }
}

/** Puts the helpers a component now needs into its <script setup>. */
function withImports(code: string) {
  const imports = importsFor(code)
  if (!imports) return code
  const { setupStart, scripts } = readVue(code)
  if (setupStart !== undefined) return `${code.slice(0, setupStart)}\n${imports}${code.slice(setupStart)}`
  const lang = scripts[0]?.lang
  return `<script setup${lang ? ` lang="${lang}"` : ''}>\n${imports}\n</script>\n${code}`
}

/** Points the links of a page made from Markdown to the pages in this language. */
export function translateLinks(code: string, language: Language) {
  if (language === 'en') return code
  const { root: template } = readVue(code)
  if (!template) return code
  const { code: out, isChanged } = rewrite(code, collectLinks(template, code).map(linkMessage(code, language)), () => LINK)
  return isChanged ? withImports(out) : code
}
