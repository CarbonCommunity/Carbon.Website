import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { isLanguage, type Language } from '../../app/lib/languages'

/** Which language the app opens in the next time. */
const file = () => join(app.getPath('userData'), 'language.json')

export function readLanguage(): Language {
  try {
    const { language } = JSON.parse(readFileSync(file(), 'utf8'))
    return isLanguage(language) ? language : 'en'
  } catch {
    return 'en'
  }
}

export const writeLanguage = (language: Language) => writeFileSync(file(), JSON.stringify({ language }))
