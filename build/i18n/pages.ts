import type { Token } from 'markdown-it'
import { createTranslator } from './catalogs'
import { language } from './current'
import { collectMarkdown } from './markdown'
import { type Message, rewrite } from './messages'

let translator: ReturnType<typeof createTranslator> | undefined

/** A page in the language of this build. What has no translation yet stays English. `file` is the path in site/. */
export function translatePage(source: string, file: string, parse: (source: string) => Token[], translate?: (message: Message) => string | undefined) {
  if (language === 'en' && !translate) return source
  const text = source.replaceAll('\r\n', '\n')
  translate ??= (translator ??= createTranslator(language))(`site/${file}`)
  return rewrite(text, collectMarkdown(text, parse(text)), translate).code
}

/** The title or description of a page, for lists of pages. */
export function translateLine<T extends string | undefined>(key: T, file: string): T {
  if (language === 'en' || !key) return key
  return ((translator ??= createTranslator(language))(`site/${file}`)({ key }) as T | undefined) ?? key
}
