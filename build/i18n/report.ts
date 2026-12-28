import type { Language } from '../../app/lib/languages'
import { AREA_NAMES, readCatalog } from './catalogs'

/** Every translation with its English text and the catalog it is in, for finding what somebody reports. */
export const textsOf = (language: Language) =>
  AREA_NAMES.flatMap((area) =>
    Object.entries(readCatalog(language, area)).flatMap(([english, entry]) => (typeof entry === 'string' ? [entry] : Object.values(entry)).map((text): [text: string, english: string, area: string] => [text, english, area]))
  )
