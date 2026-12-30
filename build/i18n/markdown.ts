import type { Token } from 'markdown-it'
import { collectScript, collectTemplate, type Message, parseFragment } from './messages'

const HAS_WORD = /\p{L}{2}/u
/** What readers see of a line, without code and addresses. */
const wordsOf = (text: string) => text.replace(/(`+).*?\1/g, ' ').replace(/\]\([^)]*\)/g, ' ').replace(/<[^>]*>/g, ' ')

/**
 * Finds the text of a page: a message for each heading, paragraph, line of a list, cell of a table and title of a box. Code stays as it is.
 * `tokens` is what markdown-it made of the whole file.
 */
export function collectMarkdown(source: string, tokens: Token[], onLost: (text: string) => void = () => {}): Message[] {
  const messages: Message[] = []
  const lines = source.split('\n')
  const starts: number[] = []
  let at = 0
  for (const line of lines) {
    starts.push(at)
    at += line.length + 1
  }
  const add = (start: number, end: number, key: string, write: (translation: string) => string) => messages.push({ start, end, key, parts: new Map(), kind: 'line', write })

  /** Tokens count their lines without what the page says about itself. */
  let shift = 0
  if (lines[0]?.trim() === '---') {
    shift = lines.findIndex((x, i) => i > 0 && x.trim() === '---') + 1
    for (let i = 1; i < shift - 1; i++) {
      const [, name, value] = /^(title|description|keywords):\s*(.+?)\s*$/.exec(lines[i]!) ?? []
      if (!name || !value) continue
      const key = /^(['"]).*\1$/.test(value) ? (value.startsWith('"') ? JSON.parse(value) : value.slice(1, -1).replaceAll("''", "'")) : value
      const start = starts[i]! + lines[i]!.indexOf(value, name.length + 1)
      add(start, start + value.length, key, (x) => JSON.stringify(x))
    }
  }

  for (const match of source.matchAll(/^<script\b[^>]*>([\s\S]*?)^<\/script>/gm)) messages.push(...collectScript(match[1]!, undefined, match.index + match[0].indexOf('>') + 1))

  let cell = 0
  /** Cells don't know their line, only their row does. */
  let row = 0
  for (const [index, token] of tokens.entries()) {
    if (token.type === 'tr_open') {
      cell = -1
      row = token.map![0] + shift
    }
    if (token.type === 'th_open' || token.type === 'td_open') cell++
    if (token.type === 'html_block' && token.map) {
      const start = starts[token.map[0] + shift]!
      const html = source.slice(start, starts[token.map[1] + shift] ?? source.length)
      if (!html.startsWith('<!--')) messages.push(...collectTemplate(parseFragment(html), source, undefined, start, true))
    }
    if (/^container_\w+_open$/.test(token.type) && token.map) {
      const line = token.map[0] + shift
      const [all, before, title] = /^(\s*:{3,}\s*\w+\s+)(.*?)\s*$/.exec(lines[line]!) ?? []
      if (all && title && HAS_WORD.test(wordsOf(title)) && !/^\s*:{3,}\s*code-group/.test(all)) add(starts[line]! + before!.length, starts[line]! + before!.length + title.length, title, (x) => x)
    }
    if (token.type !== 'inline' || !HAS_WORD.test(wordsOf(token.content))) continue

    const open = tokens[index - 1]!
    if (open.type === 'th_open' || open.type === 'td_open') {
      const from = row
      const line = lines[from]!
      const bars = [...line.matchAll(/(?<!\\)\|/g)].map((x) => x.index)
      const isEdged = /^\s*\|/.test(line)
      const start = isEdged ? bars[cell]! + 1 : cell === 0 ? 0 : bars[cell - 1]! + 1
      const text = line.slice(start, bars[isEdged ? cell + 1 : cell] ?? line.length)
      const space = /^\s*/.exec(text)![0].length
      const trimmed = text.trim()
      add(starts[from]! + start + space, starts[from]! + start + space + trimmed.length, trimmed.replaceAll('\\|', '|'), (x) => x.replace(/(?<!\\)\|/g, '\\|'))
      continue
    }

    if (!token.map) {
      onLost(token.content)
      continue
    }
    const [from, to] = token.map.map((x) => x + shift) as [number, number]
    // A name somebody gave the heading themselves isn't a part of its text.
    const text = open.type === 'heading_open' ? token.content.replace(/\s*\{[^{}]*\}$/, '') : token.content
    const content = text.split('\n')
    const first = lines[from]!.indexOf(content[0]!)
    const lastLine = lines[to - 1]!
    const last = lastLine.lastIndexOf(content.at(-1)!)
    if (first < 0 || last < 0) {
      onLost(token.content)
      continue
    }
    const id = open.type === 'heading_open' ? open.attrGet('id') : null
    // Links lead to the English name of a heading, in every language.
    const suffix = id && !/\{[^}]*#/.test(lines[from]!) ? ` {#${id}}` : ''
    add(starts[from]! + first, starts[to - 1]! + last + content.at(-1)!.length, text.replace(/ {2,}\n\s*/g, '<br>').replace(/\s*\n\s*/g, ' ').trim(), (x) => x + suffix)
  }

  return messages
}

/** What is wrong with a translated line, or nothing: code, links and tags have to be the same. */
export function lineFault(key: string, translation: string): string | undefined {
  const partsOf = (text: string) => ({
    code: [...text.matchAll(/(`+)(.+?)\1/g)].map((x) => x[2]!).sort(),
    links: [...text.matchAll(/\]\(([^)]*)\)/g)].map((x) => x[1]!).sort(),
    tags: [...text.replace(/(`+).+?\1/g, '').matchAll(/<\/?[a-zA-Z][^>]*>/g)].map((x) => x[0]).sort(),
  })
  const wanted = partsOf(key)
  const got = partsOf(translation)
  for (const name of ['code', 'links', 'tags'] as const) {
    if (JSON.stringify(wanted[name]) !== JSON.stringify(got[name])) return `has other ${name}: ${got[name].filter((x) => !wanted[name].includes(x)).join(', ') || 'missing'} instead of ${wanted[name].filter((x) => !got[name].includes(x)).join(', ') || 'none'}`
  }
}
