import { locale } from './languages'

const rules = new Intl.PluralRules(locale)
/** The forms of this language, as translations list them. "many" of French and Spanish is only for millions and reads like the last one. */
const forms = (['one', 'few', 'many', 'other'] as const).filter((x) => rules.resolvedOptions().pluralCategories.includes(x))
const listed = locale.startsWith('ru') ? forms.filter((x) => x !== 'other') : forms.filter((x) => x !== 'many')

/** The word that goes with the number. The build writes this wherever a translation has forms, like "[n:объект|объекта|объектов]". */
export function plural(count: number, words: string[]) {
  const at = listed.indexOf(rules.select(Number(count) || 0) as (typeof listed)[number])
  return words[at < 0 ? words.length - 1 : Math.min(at, words.length - 1)]!
}
