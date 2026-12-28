import { parse as parseTemplate } from '@vue/compiler-dom'
import { parse as parseVue } from '@vue/compiler-sfc'
import ts from 'typescript'

/**
 * Finds the text people read in Vue and TypeScript, and puts other text in its place. The English text is the key:
 *
 *   Download {version}              a value
 *   Read <a>the guide</a> first     an element. <Icon/> is one whose content isn't part of the sentence.
 *   {n} [n:object|objects]          words that depend on a number. Each language has its own number of forms.
 *   [isOpen?Close|Open] the door    one text or the other
 */
export interface Message {
  start: number
  end: number
  key: string
  /** What is in it that may have text of its own, by its name in the key. */
  parts: Map<string, Part>
  kind: 'text' | 'attribute' | 'script' | 'line'
  write: (translation: string, partOf: (part: Range) => string) => string
}

export interface Range {
  start: number
  end: number
}

export interface Part extends Range {
  /** Value: what is in ${} or {{}}. Forms: the number, or the question. Pair: an element, with the end of its first tag and the start of its last. */
  type: 'value' | 'plural' | 'choice' | 'pair' | 'single'
  inner?: Range
}

export const PLURAL = '__plural'
export const HREF = '__href'

const HAS_WORD = /\p{L}{2}/u
const CODE = /[{}<>;=]|\d(px|%|deg|ms|vh|vw|rem|em)\b|^(https?:|[./#@]|--|data:|rgb|url\(|var\()|^\w+\(|^[\w-]+\/[\w-./]+$|\)\s*\{|^assets\/|^[+-]?(c|o|server|rcon|inventory|chat|carbon|oxide)\.\w|\bnew [A-Z]\w+(\(|$)|^\s*(private|public|protected|internal) |^\s*container\.|\bcui\.v2\.|, (sans-serif|monospace|cursive)$|^(abstract|using) /
/** Helpers that put a number and its word together: count(n, 'object', 'objects') */
const COUNTERS = new Set(['count', 'plural', 'counted'])
/** What these are given is a name for the program. */
const NAMED = new Set(['querySelector', 'querySelectorAll', 'closest', 'matches', 'getItem', 'setItem', 'removeItem', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'getContext', 'createElement', 'startsWith', 'endsWith', 'includes', 'indexOf', 'split', 'has', 'get', 'set', 'delete', 'getElementById', 'getAttribute', 'setAttribute', 'removeAttribute', 'toggleAttribute', 'localeCompare', 'replaceAll', 'getExtension', 'hasOwn', 'require', 'defineEmits', 'send', 'invoke'])
const ATTRIBUTES = new Set(['title', 'label', 'placeholder', 'aria-label', 'alt', 'aria-description', 'aria-valuetext', 'aria-roledescription'])
const NOT_TEXT = new Set(['class', 'style', 'key', 'is', 'type', 'id', 'name', 'for', 'src', 'href', 'to', 'rel', 'target', 'role', 'd', 'viewBox', 'width', 'height', 'method', 'autocomplete', 'mode', 'kind', 'as', 'edition'])
const INLINE = new Set(['a', 'b', 'strong', 'em', 'i', 'span', 'code', 'kbd', 'small', 'sup', 'sub', 'br', 'abbr', 'mark', 'u', 's', 'q', 'time', 'var', 'samp', 'wbr'])
/** What is in these is shown as it is. */
const RAW = new Set(['pre', 'script', 'style', 'svg', 'textarea'])

/** Whether a string in the code looks like something people read. i18n/not-text has those that only look like it. */
function isText(text: string) {
  const trimmed = text.trim()
  if (!HAS_WORD.test(trimmed) || CODE.test(trimmed)) return false
  return /\s/.test(trimmed) || /^\p{Lu}[\p{Ll}’'-]+[.…!?:,]?$/u.test(trimmed)
}

const NONE: ReadonlySet<string> = new Set()

const lettersOf = (key: string) => key.replace(/<[^>]*>|\{[^}]*\}|\[[\w]+[?:]|[\]|]/g, ' ')

// ---------- TypeScript ----------

const isPlain = (node: ts.Node): node is ts.StringLiteralLike => ts.isStringLiteralLike(node)
const unwrap = (node: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) ? unwrap(node.expression) : node)

/** The number in a question like "n === 1", when a text depends on it. `isOneFirst` says which text is for one. */
function countIn(test: ts.Expression): { count: ts.Expression; isOneFirst: boolean } | null {
  const node = unwrap(test)
  if (!ts.isBinaryExpression(node) || !ts.isNumericLiteral(node.right)) return null
  const { kind } = node.operatorToken
  if (node.right.text !== '1') return null
  if (kind === ts.SyntaxKind.EqualsEqualsEqualsToken || kind === ts.SyntaxKind.EqualsEqualsToken) return { count: node.left, isOneFirst: true }
  if (kind === ts.SyntaxKind.ExclamationEqualsEqualsToken || kind === ts.SyntaxKind.GreaterThanToken) return { count: node.left, isOneFirst: false }
  return null
}

const DULL = new Set(['value', 'length', 'size', 'toLocaleString', 'toString', 'trim', 'join', 'toFixed', 'map', 'filter', 'slice', 'at', 'toLowerCase', 'toUpperCase'])

/** A word for a value, for whoever translates. */
function labelOf(node: ts.Expression): string {
  node = unwrap(node)
  if (ts.isIdentifier(node)) return node.text
  if (ts.isPropertyAccessExpression(node)) return DULL.has(node.name.text) ? labelOf(node.expression) : node.name.text
  if (ts.isElementAccessExpression(node)) return labelOf(node.expression)
  if (ts.isCallExpression(node)) {
    const called = unwrap(node.expression)
    if (ts.isPropertyAccessExpression(called) && DULL.has(called.name.text)) return labelOf(called.expression)
    const inner = node.arguments[0] && labelOf(node.arguments[0])
    return inner && inner !== 'x' ? inner : ts.isIdentifier(called) ? called.text : ts.isPropertyAccessExpression(called) ? called.name.text : 'x'
  }
  if (ts.isBinaryExpression(node)) return labelOf(node.left)
  if (ts.isConditionalExpression(node)) return labelOf(node.condition)
  if (ts.isPrefixUnaryExpression(node)) return labelOf(node.operand)
  return 'x'
}

/** Gives every part of a key a name of its own. The same value keeps the one it has. */
class Names {
  readonly parts = new Map<string, Part>()
  private readonly sources = new Map<string, string>()

  add(name: string, part: Part, source: string) {
    const known = [...this.sources].find(([key, x]) => x === source && !/^[<]/.test(key))
    if (known && part.type !== 'pair' && part.type !== 'single') {
      const own = this.parts.get(known[0])!
      if (own.type === part.type) return known[0]
    }
    let label = name
    for (let i = 2; this.parts.has(this.keyOf(label, part)); i++) label = `${name}${i}`
    const key = this.keyOf(label, part)
    this.parts.set(key, part)
    this.sources.set(key, source)
    return key
  }

  /** "n" as a value and "n" as what a word depends on are two parts. */
  private keyOf(label: string, { type }: Part) {
    return type === 'plural' ? `${label}:` : type === 'choice' ? `${label}?` : type === 'value' ? label : `<${label}>`
  }
}

const quoted = (text: string, isInMarkup: boolean) => {
  const json = JSON.stringify(text).replace(/[\u2028\u2029]/g, (x) => `\\u${x.charCodeAt(0).toString(16)}`)
  // In a template the quote could end the attribute, and Vue would read the others as markup.
  return isInMarkup ? `'${json.slice(1, -1).replaceAll('\\"', '\\u0022').replaceAll("'", '\\u0027').replaceAll('&', '\\u0026').replaceAll('<', '\\u003c').replaceAll('}}', '}\\u007d')}'` : json
}

/** Splits a translation at its parts. Throws when it has one that isn't in the English text. */
type NamedPiece = { name: string; forms?: string[]; tag?: 'open' | 'close' | 'single' }
export type Piece = { text: string } | NamedPiece

export function piecesOf(translation: string, parts: Map<string, Part>): Piece[] {
  const pieces: Piece[] = []
  let text = ''
  let at = 0
  const push = (piece: Piece) => {
    if (text) pieces.push({ text })
    text = ''
    pieces.push(piece)
  }
  const PART = /\{([\w$]+)\}|\[([\w$]+[?:])([^\]]*)\]|<(\/?)([\w.-]+?)(\/?)>/y
  while (at < translation.length) {
    PART.lastIndex = at
    const match = PART.exec(translation)
    const [all, value, asked, forms, closes, tag, isSingle] = match ?? []
    if (match && value && parts.get(value)?.type === 'value') push({ name: value })
    else if (match && asked && parts.has(asked)) push({ name: asked, forms: forms!.split('|') })
    else if (match && tag && parts.has(`<${tag}>`)) push({ name: `<${tag}>`, tag: closes ? 'close' : isSingle ? 'single' : 'open' })
    else {
      text += translation[at++]
      continue
    }
    at += all!.length
  }
  if (text) pieces.push({ text })
  return pieces
}

/** `also` has strings that are text although they don't look like it, such as a word in small letters. */
export function collectScript(code: string, also: ReadonlySet<string> = NONE, offset = 0, isInMarkup = false, isWhole = true): Message[] {
  const messages: Message[] = []
  const source = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const rangeOf = (node: ts.Node): Range => ({ start: node.getStart(source) + offset, end: node.end + offset })
  const add = (message: Omit<Message, 'kind'>) => messages.push({ ...message, kind: 'script' })

  /** Whether the program itself uses the string. */
  function isForProgram(node: ts.Node): boolean {
    const { parent } = node
    if (!parent) return false
    if (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent)) return isForProgram(parent)
    if (ts.isPropertyAssignment(parent) && parent.initializer === node && parent.name.getText(source) === 'id') return true
    if (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isEnumMember(parent)) return parent.name === node
    if (ts.isElementAccessExpression(parent)) return parent.argumentExpression === node
    if (ts.isCaseClause(parent) || ts.isLiteralTypeNode(parent) || ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent) || ts.isTaggedTemplateExpression(parent)) return true
    if (ts.isBinaryExpression(parent)) return /^(===|!==|==|!=|in|<|>|<=|>=)$/.test(parent.operatorToken.getText(source))
    if (ts.isExpressionStatement(parent)) return isWhole
    if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
      const { expression } = parent
      if (expression.kind === ts.SyntaxKind.ImportKeyword) return true
      const name = ts.isPropertyAccessExpression(expression) ? expression.name.text : ts.isIdentifier(expression) ? expression.text : ''
      if (/^(console|Symbol|RegExp|URL|Worker|BroadcastChannel)$/.test(ts.isPropertyAccessExpression(expression) ? expression.expression.getText(source) : name)) return true
      return NAMED.has(name)
    }
    return false
  }

  const formsPart = (test: ts.Expression) => {
    const counted = countIn(test)
    return counted ? { part: { type: 'plural' as const, ...rangeOf(counted.count) }, label: labelOf(counted.count), isOneFirst: counted.isOneFirst, node: counted.count } : { part: { type: 'choice' as const, ...rangeOf(test) }, label: labelOf(test), isOneFirst: true, node: test }
  }

  const writePiece = (piece: NamedPiece, parts: Map<string, Part>, partOf: (part: Range) => string) => {
    const part = parts.get(piece.name)!
    if (part.type === 'plural') return `${PLURAL}(${partOf(part)}, [${piece.forms!.map((x) => quoted(x, isInMarkup)).join(', ')}])`
    if (part.type === 'choice') return `(${partOf(part)}) ? ${quoted(piece.forms![0]!, isInMarkup)} : ${quoted(piece.forms![1] ?? '', isInMarkup)}`
    return partOf(part)
  }

  function template(node: ts.TemplateExpression) {
    const names = new Names()
    let key = node.head.text
    let hasForms = false
    for (const { expression, literal } of node.templateSpans) {
      const inner = unwrap(expression)
      if (ts.isConditionalExpression(inner) && isPlain(inner.whenTrue) && isPlain(inner.whenFalse) && !CODE.test(inner.whenTrue.text + inner.whenFalse.text)) {
        const { part, label, isOneFirst, node: asked } = formsPart(inner.condition)
        const name = names.add(label, part, asked.getText(source))
        const words = [inner.whenTrue.text, inner.whenFalse.text]
        key += `[${name}${(isOneFirst ? words : words.reverse()).join('|')}]`
        hasForms = true
      } else key += `{${names.add(labelOf(expression), { type: 'value', ...rangeOf(expression) }, expression.getText(source))}}`
      key += literal.text
    }
    const fixed = lettersOf(key)
    // Of a text that is only a value and one word, most are names for the program.
    if (!HAS_WORD.test(fixed) || CODE.test(node.head.text + node.templateSpans.map((x) => `X${x.literal.text}`).join('')) || !(/\s/.test(key.trim()) || hasForms) || isForProgram(node)) return false
    const { parts } = names
    add({
      ...rangeOf(node),
      key,
      parts,
      write: (translation, partOf) =>
        `\`${piecesOf(translation, parts)
          .map((piece) => ('text' in piece ? piece.text.replace(/[\\`]|\$\{/g, '\\$&') : `\${${writePiece(piece, parts, partOf)}}`))
          .join('')}\``,
    })
    return true
  }

  function visit(node: ts.Node) {
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return
    if (ts.isTemplateExpression(node)) {
      if (template(node)) {
        // Only what is in its values. The words that belong to the text are in its own message.
        for (const { expression } of node.templateSpans) {
          const inner = unwrap(expression)
          if (ts.isConditionalExpression(inner) && isPlain(inner.whenTrue) && isPlain(inner.whenFalse)) visit(inner.condition)
          else visit(expression)
        }
        return
      }
    } else if (ts.isConditionalExpression(node) && isPlain(node.whenTrue) && isPlain(node.whenFalse) && countIn(node.condition) && HAS_WORD.test(node.whenTrue.text + node.whenFalse.text) && !CODE.test(`${node.whenTrue.text} ${node.whenFalse.text}`) && !isForProgram(node)) {
      const names = new Names()
      const { part, label, isOneFirst, node: asked } = formsPart(node.condition)
      const name = names.add(label, part, asked.getText(source))
      const words = [node.whenTrue.text, node.whenFalse.text]
      const { parts } = names
      add({
        ...rangeOf(node),
        key: `[${name}${(isOneFirst ? words : words.reverse()).join('|')}]`,
        parts,
        write: (translation, partOf) => {
          const pieces = piecesOf(translation, parts)
          return pieces.map((piece) => ('text' in piece ? quoted(piece.text, isInMarkup) : writePiece(piece, parts, partOf))).join(' + ')
        },
      })
      return visit(node.condition)
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && COUNTERS.has(node.expression.text) && node.arguments[1] && isPlain(node.arguments[1]) && node.arguments.length <= 3 && (!node.arguments[2] || isPlain(node.arguments[2]))) {
      const [count, one, many] = node.arguments as unknown as [ts.Expression, ts.StringLiteralLike, ts.StringLiteralLike | undefined]
      const names = new Names()
      const name = names.add(labelOf(count), { type: 'plural', ...rangeOf(count) }, count.getText(source))
      const { parts } = names
      add({
        start: one.getStart(source) + offset,
        end: (many ?? one).end + offset,
        key: `[${name}${one.text}|${many?.text ?? `${one.text}s`}]`,
        parts,
        write: (translation, partOf) => {
          const forms = piecesOf(translation, parts).find((x) => 'name' in x)!.forms!
          return `${quoted(forms[0]!, isInMarkup)}, ${PLURAL}(${partOf(parts.get(name)!)}, [${forms.map((x) => quoted(x, isInMarkup)).join(', ')}])`
        },
      })
      return visit(count)
    } else if (isPlain(node)) {
      if ((also.has(node.text) || isText(node.text)) && !isForProgram(node)) add({ ...rangeOf(node), key: node.text, parts: new Map(), write: (translation) => quoted(translation, isInMarkup) })
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return messages
}

/** The locale numbers and dates are written in. The English site leaves some of them to the browser, a translated one has them all in its language. */
const LOCALE = /(\.toLocale(?:Date|Time)?String\(\s*|new Intl\.(?:NumberFormat|DateTimeFormat|DisplayNames|ListFormat|RelativeTimeFormat)\(\s*\[?)(?:(['"])en(?:-US|-GB)?\2|undefined\b|\[\]|(?=\)))/g
export const withLocale = (code: string, locale: string) => code.replace(LOCALE, (_, call: string, quote = "'") => `${call}${quote}${locale}${quote}`)

// ---------- Vue templates ----------

interface Node {
  type: number
  tag?: string
  props?: any[]
  children?: Node[]
  content?: any
  isSelfClosing?: boolean
  loc: { start: { offset: number }; end: { offset: number }; source: string }
}
const ELEMENT = 1
const TEXT = 2
const COMMENT = 3
const VALUE = 5

const directive = (node: Node, ...names: string[]) => node.props?.some((x) => x.type === 7 && names.includes(x.name))
const collapse = (text: string) => text.replace(/[ \t\r\n\f]+/g, ' ')
const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('{{', '{&#123;')

export function collectTemplate(root: Node, code: string, also: ReadonlySet<string> = NONE, offset = 0, isMarkdown = false): Message[] {
  const messages: Message[] = []
  const rangeOf = (node: Node): Range => ({ start: node.loc.start.offset + offset, end: node.loc.end.offset + offset })
  const own = ({ start, end }: Range) => code.slice(start, end)

  function expression(range: Range, isStatement = false) {
    const text = own(range)
    // Something like "(a) => b" or "x in list" is no expression by itself. Brackets keep an object from being read as a block.
    if (!/['"`]/.test(text)) return
    messages.push(...(isStatement ? collectScript(text, also, range.start, true, false) : collectScript(`(${text})`, also, range.start - 1, true, false)))
  }

  function attributes(node: Node) {
    const isComponent = /[A-Z.-]/.test(node.tag!) || node.tag === 'component'
    for (const prop of node.props ?? []) {
      if (prop.type === 6) {
        const text: string | undefined = prop.value?.content
        if (!text || !(ATTRIBUTES.has(prop.name) ? HAS_WORD.test(text) : isComponent && !NOT_TEXT.has(prop.name) && isText(text))) continue
        const { start, end } = prop.value.loc
        messages.push({ start: start.offset + offset, end: end.offset + offset, key: collapse(text), parts: new Map(), kind: 'attribute', write: (x) => `"${x.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')}"` })
      } else if (prop.type === 7 && prop.exp) {
        const { start, end } = prop.exp.loc
        const range = { start: start.offset + offset, end: end.offset + offset }
        const name = prop.arg?.content as string | undefined
        if (prop.name === 'model' || prop.name === 'slot') continue
        if (prop.name === 'bind' && name && NOT_TEXT.has(name)) continue
        if (prop.name === 'for') {
          const at = own(range).search(/\s(in|of)\s/)
          if (at >= 0) expression({ start: range.start + at + 4, end: range.end })
        } else expression(range, prop.name === 'on')
      }
    }
  }

  /** Whether the content of an element can be a part of the sentence around it. */
  const isInSentence = (node: Node): boolean => node.type !== ELEMENT || (INLINE.has(node.tag!) && !directive(node, 'if', 'else-if', 'else', 'for', 'html', 'text') && node.children!.every(isInSentence))
  const isInline = (node: Node) => node.type !== ELEMENT || INLINE.has(node.tag!) || node.tag === 'template' || /^[A-Z]/.test(node.tag!) || node.tag === 'component' || node.tag === 'button'

  /** Neighbours that stay together: whatever hangs on the same question. */
  function unitsOf(children: Node[]) {
    const units: Node[][] = []
    for (const child of children) {
      const last = units.at(-1)
      if (child.type === ELEMENT && directive(child, 'else', 'else-if')) {
        while (units.length && units.at(-1)!.at(-1)!.type !== ELEMENT) units.pop()
        units.at(-1)?.push(child)
      } else if (last || child) units.push([child])
    }
    return units
  }

  function sentence(units: Node[][]) {
    const names = new Names()
    let key = ''
    const walk = (unit: Node[]) => {
      const [node] = unit as [Node]
      if (node.type === TEXT) key += collapse(node.content)
      else if (node.type === VALUE) {
        const range = { start: node.content.loc.start.offset + offset, end: node.content.loc.end.offset + offset }
        const text = own(range)
        const file = ts.createSourceFile('x.ts', `(${text})`, ts.ScriptTarget.Latest, true)
        const statement = file.statements[0] as ts.ExpressionStatement | undefined
        const inner = statement?.expression && unwrap(statement.expression)
        const at = (x: ts.Node): Range => ({ start: x.getStart(file) - 1 + range.start, end: x.end - 1 + range.start })
        if (inner && ts.isConditionalExpression(inner) && isPlain(inner.whenTrue) && isPlain(inner.whenFalse)) {
          const counted = countIn(inner.condition)
          const asked = counted?.count ?? inner.condition
          const name = names.add(labelOf(asked), { type: counted ? 'plural' : 'choice', ...at(asked) }, asked.getText(file))
          const words = [inner.whenTrue.text, inner.whenFalse.text]
          key += `[${name}${(counted?.isOneFirst === false ? words.reverse() : words).join('|')}]`
          // Its words are in this message. Only the question may have some of its own.
          expression(at(asked))
        } else {
          key += `{${names.add(inner ? labelOf(inner) : 'x', { type: 'value', ...range }, text)}}`
          expression(range)
        }
      } else if (node.type === ELEMENT) {
        const range = { start: rangeOf(node).start, end: rangeOf(unit.at(-1)!).end }
        const tag = node.tag === 'template' || node.tag === 'component' ? 'part' : node.tag!
        if (unit.length === 1 && node.children!.length && isInSentence(node)) {
          const first = rangeOf(node.children![0]!).start
          const last = rangeOf(node.children!.at(-1)!).end
          const name = names.add(tag, { type: 'pair', ...range, inner: { start: first, end: last } }, own(range))
          attributes(node)
          key += name
          for (const inner of unitsOf(node.children!)) walk(inner)
          key += `</${name.slice(1)}`
        } else {
          const name = names.add(tag, { type: 'single', ...range }, own(range))
          key += `${name.slice(0, -1)}/>`
          for (const x of unit) element(x)
        }
      }
    }
    for (const unit of units) walk(unit)

    const start = rangeOf(units[0]![0]!).start
    const end = rangeOf(units.at(-1)!.at(-1)!).end
    const space = own({ start, end })
    const before = /^\s*/.exec(space)![0].length
    const after = /\s*$/.exec(space)![0].length
    const { parts } = names
    messages.push({
      start: start + before,
      end: end - after,
      key: key.trim(),
      parts,
      kind: 'text',
      write: (translation, partOf) =>
        piecesOf(translation, parts)
          .map((piece) => {
            if ('text' in piece) return escaped(piece.text)
            const part = parts.get(piece.name)!
            if (part.type === 'value') return `{{ ${partOf(part)} }}`
            if (part.type === 'plural') return `{{ ${PLURAL}(${partOf(part)}, [${piece.forms!.map((x) => quoted(x, true)).join(', ')}]) }}`
            if (part.type === 'choice') return `{{ (${partOf(part)}) ? ${quoted(piece.forms![0]!, true)} : ${quoted(piece.forms![1] ?? '', true)} }}`
            if (part.type === 'single') return partOf(part)
            return piece.tag === 'close' ? own({ start: part.inner!.end, end: part.end }) : partOf({ start: part.start, end: part.inner!.start })
          })
          .join(''),
    })
  }

  function inside(node: Node) {
    let run: Node[][] = []
    const flush = () => {
      const isWordy = (unit: Node[]) => unit[0]!.type === TEXT && /\p{L}/u.test(unit[0]!.content)
      const isEdge = (unit: Node[]) => unit[0]!.type === COMMENT || (unit[0]!.type === TEXT && !unit[0]!.content.trim()) || (unit[0]!.type === ELEMENT && !isWordyElement(unit))
      if (run.some(isWordy) || run.some((unit) => isWords(unit))) {
        // Icons at either end aren't a part of the sentence.
        while (isEdge(run[0]!)) for (const x of run.shift()!) if (x.type === ELEMENT) element(x)
        while (isEdge(run.at(-1)!)) for (const x of run.pop()!) if (x.type === ELEMENT) element(x)
        sentence(run)
      } else for (const x of run.flat()) single(x)
      run = []
    }
    for (const unit of unitsOf(node.children ?? [])) {
      if (isInline(unit[0]!)) run.push(unit)
      else {
        flush()
        for (const x of unit) element(x)
      }
    }
    flush()
  }

  /** {{ n === 1 ? 'day' : 'days' }} has words, too. */
  const isWords = ([node]: Node[]) => node!.type === VALUE && /\?\s*(['"`])[^'"`]*\1\s*:\s*(['"`])[^'"`]*\2\s*$/.test(node!.content.loc.source) && countSource(node!.content.loc.source)
  const countSource = (text: string) => /(===?|!==|>)\s*1\s*\)?\s*\?/.test(text)
  const isWordyElement = (unit: Node[]) => unit.length > 1 || (isInSentence(unit[0]!) && !!unit[0]!.children!.length && unit[0]!.tag !== 'br')

  function single(node: Node) {
    if (node.type === ELEMENT) element(node)
    else if (node.type === VALUE) expression({ start: node.content.loc.start.offset + offset, end: node.content.loc.end.offset + offset })
  }

  function element(node: Node) {
    attributes(node)
    if (RAW.has(node.tag!)) return
    if (node.tag === 'code' || node.tag === 'kbd') return node.children!.forEach(single)
    inside(node)
  }

  if (isMarkdown) for (const child of root.children!) single(child)
  else inside(root)
  return messages
}

/** Links written in a template: href="/owners/" and :href="link" of <a>. */
export function collectLinks(root: Node, code: string, offset = 0) {
  const links: { range: Range; isBound: boolean }[] = []
  const walk = (node: Node) => {
    if (node.type === ELEMENT && node.tag === 'a') {
      for (const prop of node.props!) {
        if (prop.type === 6 && prop.name === 'href' && prop.value) links.push({ isBound: false, range: { start: prop.value.loc.start.offset + offset, end: prop.value.loc.end.offset + offset } })
        if (prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'href' && prop.exp) links.push({ isBound: true, range: { start: prop.exp.loc.start.offset + offset, end: prop.exp.loc.end.offset + offset } })
      }
    }
    node.children?.forEach(walk)
  }
  walk(root)
  return links
}

/** A piece of HTML that stands in Markdown. Its first or last tag may be somewhere else. */
export const parseFragment = (html: string) => parseTemplate(html, { onError() {}, parseMode: 'html' } as never) as unknown as Node

export function readVue(code: string) {
  const { descriptor } = parseVue(code, { ignoreEmpty: false, sourceMap: false, templateParseOptions: { onError() {} } as never })
  const root = descriptor.template?.ast as unknown as Node | undefined
  const scripts = [descriptor.script, descriptor.scriptSetup].filter((x) => x !== null)
  return { root, scripts, hasSetup: !!descriptor.scriptSetup, setupStart: descriptor.scriptSetup?.loc.start.offset }
}

export function collectVue(code: string, also?: ReadonlySet<string>): Message[] {
  const { root, scripts } = readVue(code)
  return [...scripts.flatMap((x) => collectScript(x.content, also, x.loc.start.offset)), ...(root ? collectTemplate(root, code, also) : [])]
}

// ---------- Putting it together ----------

/**
 * Writes the code again with every message that has a translation. The others stay, but what is in them may have one.
 * `keepsCapitals` is for German: a name in the middle of a sentence keeps its capital, as nouns have one there.
 */
export function rewrite(code: string, messages: Message[], translationOf: (message: Message) => string | undefined, keepsCapitals = false) {
  const sorted = [...messages].sort((a, b) => a.start - b.start || b.end - a.end)
  let isChanged = false

  function render({ start, end }: Range, isInside: (x: Message) => boolean = () => true): string {
    let out = ''
    let at = start
    for (const message of sorted) {
      if (message.start < at || message.end > end || !isInside(message)) continue
      const translation = translationOf(message)
      if (translation === undefined) continue
      const partOf = (part: Range) => {
        const text = render(part, (x) => x !== message)
        return keepsCapitals ? text.replace(/\.toLowerCase\(\)(?=\s*$)/, '') : text
      }
      out += code.slice(at, message.start) + message.write(translation, partOf)
      at = message.end
      isChanged = true
    }
    return out + code.slice(at, end)
  }
  const out = render({ start: 0, end: code.length })
  return { code: out, isChanged }
}

/** What is wrong with a translation, or nothing. */
export function faultOf(message: Message, translation: string, forms: number): string | undefined {
  if (!translation.trim()) return 'is empty'
  const names = (text: string) =>
    piecesOf(text, message.parts)
      .filter((x) => 'name' in x)
      .map((x) => `${x.tag === 'close' ? '/' : ''}${x.name}`)
  const wanted = new Set(names(message.key))
  const found = names(translation)
  const got = new Set(found)
  for (const name of wanted) if (!got.has(name) && message.parts.get(name.replace(/^\//, ''))?.type !== 'plural') return `misses ${name}`
  for (const name of got) if (!wanted.has(name)) return `has ${name}, which the English text doesn't`
  const open: string[] = []
  for (const piece of piecesOf(translation, message.parts)) {
    if ('text' in piece) continue
    if (piece.tag === 'open') open.push(piece.name)
    else if (piece.tag === 'close' && open.pop() !== piece.name) return `doesn't close ${piece.name} where it should`
    if (piece.tag && found.filter((x) => x === piece.name).length > 1) return `has ${piece.name} twice`
    if (!piece.forms) continue
    const count = message.parts.get(piece.name)!.type === 'choice' ? 2 : forms
    if (piece.forms.length !== count) return `needs ${count} forms in [${piece.name}…], not ${piece.forms.length}`
  }
  if (open.length) return `doesn't close ${open[0]}`
}
