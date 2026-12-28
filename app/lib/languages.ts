/** What the site and the tools can be read in. English is what everything is written in, the others come from i18n/. */
export const LANGUAGES = [
  { id: 'en', name: 'English', locale: 'en-US', isLatin: true },
  { id: 'de', name: 'Deutsch', locale: 'de-DE', isLatin: true },
  { id: 'fr', name: 'Français', locale: 'fr-FR', isLatin: true },
  { id: 'es', name: 'Español', locale: 'es-ES', isLatin: true },
  { id: 'ru', name: 'Русский', locale: 'ru-RU', isLatin: false },
  { id: 'zh', name: '简体中文', locale: 'zh-CN', isLatin: false },
] as const

export type Language = (typeof LANGUAGES)[number]['id']

export const isLanguage = (x: unknown): x is Language => LANGUAGES.some((language) => language.id === x)

/** Each language is a build of its own, and this is the one it was made for. */
declare const __LANGUAGE__: Language | undefined
export const language: Language = typeof __LANGUAGE__ === 'undefined' ? 'en' : __LANGUAGE__!
export const { locale } = LANGUAGES.find((x) => x.id === language)!

/** The start of every address in this language: nothing, or "/de". */
export const prefix = language === 'en' ? '' : `/${language}`

const PREFIXED = new RegExp(`^/(${LANGUAGES.map((x) => x.id).join('|')})(?=/|$)`)

/** The address without the language, as pages are called in the code: "/de/owners/" is "/owners/". */
export const plainPath = (path: string) => path.replace(PREFIXED, '') || '/'

/** Pages that are only there in English, as they are made from Carbon's source. */
export const isEnglishOnly = (path: string) => /^\/api(\/|$)/.test(path)

/** Where a link of this site leads in this language. Files, the API and other sites stay as they are. The build puts this around every link. */
export function href<T>(url: T, to: Language = language): T | string {
  if (to === 'en' || typeof url !== 'string' || !/^\/(?!\/)/.test(url)) return url
  const [, path, rest] = /^([^?#]*)(.*)$/s.exec(url)!
  return isEnglishOnly(path!) || PREFIXED.test(path!) || /\.(?!html$)\w+$/.test(path!) ? url : `/${to}${path}${rest}`
}

const KEY = 'carbon:language'

/** What somebody picked themselves. Null when they never did. */
export function pickedLanguage(): Language | null {
  try {
    const picked = localStorage.getItem(KEY)
    return isLanguage(picked) ? picked : null
  } catch {
    return null
  }
}

export function pickLanguage(id: Language) {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // Private windows can refuse storage. The address still has the language in it.
  }
}

/**
 * Where a link of an English page leads for somebody who picked another language, or nothing. They only read English pages where
 * there is nothing else, as in the API reference.
 */
export function pickedHref(url: string) {
  const picked = language === 'en' ? pickedLanguage() : null
  if (picked && picked !== 'en' && href(url, picked) !== url) return href(url, picked)
}

/**
 * Runs in <head> of English pages: links from elsewhere, invitations and Steam all lead to those, and whoever picked
 * a language goes on to the page in it. Never for somebody who didn't pick one.
 */
export const languageScript = `(function(){try{var l=localStorage.getItem('${KEY}'),p=location.pathname;if(${JSON.stringify(LANGUAGES.map((x) => x.id).slice(1))}.indexOf(l)>=0&&!/^\\/(api|${LANGUAGES.map((x) => x.id).join('|')})(\\/|$)/.test(p))location.replace('/'+l+p+location.search+location.hash)}catch(e){}})();`
