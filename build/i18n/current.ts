import { isLanguage, type Language } from '../../app/lib/languages'

const asked = process.env.SITE_LANGUAGE || 'en'
if (!isLanguage(asked)) throw new Error(`There is no language "${asked}". app/lib/languages.ts lists them.`)

/** The language of this build. */
export const language: Language = asked
