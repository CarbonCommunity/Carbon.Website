import { reactive } from 'vue'

/** The form for a translation that is wrong. It is only there in the other languages. */
export const report = reactive({ isLoaded: false, isOpen: false })

export function reportTranslation() {
  report.isLoaded = true
  report.isOpen = true
}

/** Where a translation is from: its text in this language, the English one, and the catalog in i18n/. */
export type Known = [text: string, english: string, area: string]

const oneSpace = (text: string) => text.replace(/\s+/g, ' ').trim()
const inRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** What Markdown and the marks for elements add to a text, which nobody sees on the page. */
const withoutMarks = (text: string) =>
  text
    .replace(/\{#[^}]*\}\s*$/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[\w.-]+\/?>/g, '')
    .replace(/\*\*|`/g, '')

/** "{n} [n:Karte|Karten]" as something that finds "3 Karten". */
function patternOf(text: string) {
  let pattern = ''
  let at = 0
  let longest = ''
  for (const match of [...text.matchAll(/\{[\w$]+\}|\[[\w$]+[?:]([^\]]*)\]/g), undefined]) {
    const words = text.slice(at, match?.index)
    if (words.length > longest.length) longest = words
    pattern += inRegExp(words)
    if (!match) break
    pattern += match[1] === undefined ? '.*?' : `(?:${match[1].split('|').map(inRegExp).join('|')})`
    at = match.index + match[0].length
  }
  return { pattern, longest: longest.trim() }
}

/** The texts that `seen` was made from. The one that explains most of it comes first, and only those that are as good. */
export function originOf(seen: string, all: Known[]): Known[] {
  const text = oneSpace(seen)
  let best = 0
  let found: Known[] = []
  for (const known of all) {
    const { pattern, longest } = patternOf(oneSpace(withoutMarks(known[0])))
    if (longest.length < 2 || !text.includes(longest)) continue
    const isWhole = new RegExp(`^${pattern}$`, 'su').test(text)
    if (!isWhole && !new RegExp(pattern, 'su').test(text)) continue
    const score = longest.length + (isWhole ? 10_000 : 0)
    if (score > best) found = []
    if (score >= best) found.push(known)
    best = Math.max(best, score)
  }
  return found.slice(0, 3)
}

interface Report {
  language: string
  page: string
  text: string
  english: string
  suggestion: string
  note: string
}

/** GitHub refuses addresses that are much longer. */
const LONGEST = 7500

/** A new issue on GitHub with everything filled in. The fields are the ones of .github/ISSUE_TEMPLATE/translation.yml. */
export function issueLink(report: Report) {
  const fields = { ...report }
  const link = () => {
    const query = new URLSearchParams({ template: 'translation.yml', title: `Translation (${fields.language}): ${fields.text.slice(0, 60)}`, ...fields })
    return `https://github.com/CarbonCommunity/Carbon.Website/issues/new?${query}`
  }
  for (const name of ['english', 'text', 'note', 'suggestion'] as const) while (link().length > LONGEST && fields[name].length > 80) fields[name] = `${fields[name].slice(0, Math.floor(fields[name].length / 2))}…`
  return link()
}
