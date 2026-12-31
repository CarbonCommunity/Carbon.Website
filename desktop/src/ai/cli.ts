import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { COMMANDS, commandOf } from '../../../app/tools/map-editor/ai/definitions'
import type { Schema } from '../../../app/tools/map-editor/ai/schema'

/** The commands of the Map Editor for scripts and terminals. The app has to run, with the connection for AI turned on. */
const HELP = `Works on the map that is open in the Map Editor of Carbon Suite.
Turn on "AI" in the editor's menu first.

  map-ai tools                    Lists all commands
  map-ai help <command>           Says what one takes
  map-ai <command> name=value …   Does one, e.g. map-ai sculpt_land mode=raise points=[[0,0]] radius=80 by=20
  map-ai <command> @input.json    Takes the values from a file, or from what is piped in with @-

  --picture <file>                Where a picture is saved. Without it, in a new temporary folder
  --json                          Answers with JSON`

const META = 'io.modelcontextprotocol/'
const VERSION = '2026-07-28'

class Misuse extends Error {}

function connection() {
  // Another folder than the usual one, for tests.
  const folder = process.env.CARBON_SUITE_DATA ?? join(process.env.APPDATA ?? '', 'Carbon Suite')
  try {
    const { isOn, port, key } = JSON.parse(readFileSync(join(folder, 'map-ai.json'), 'utf8'))
    if (isOn) return { address: `http://127.0.0.1:${port}/mcp`, key: key as string }
  } catch {
    // It was never on.
  }
  throw new Misuse('The connection for AI is off. Turn it on in the Map Editor of Carbon Suite: menu, "AI".')
}

/** Such as "list of [number, number]", with the least and the most of what it can be. */
function typeOf(schema: Schema): string {
  const { type, enum: values, items, minItems, maxItems, minimum, maximum } = schema
  if (values) return values.join('|')
  if (type === 'array' && items) {
    if (minItems === maxItems && minItems) return `[${Array.from({ length: minItems }, () => typeOf(items)).join(', ')}]`
    return `list of ${typeOf(items)}${maxItems ? `, up to ${maxItems}` : ''}`
  }
  if (minimum !== undefined && maximum !== undefined) return `${type} ${minimum} to ${maximum}`
  return minimum === undefined ? maximum === undefined ? type : `${type} up to ${maximum}` : `${type} from ${minimum}`
}

/** What an object takes, and under each part what that takes in turn. */
function partsOf({ properties = {}, required = [] }: Schema, indent = '  '): string[] {
  return Object.entries(properties).flatMap(([key, schema]) => {
    let inner = schema
    while (inner.items) inner = inner.items
    return [`${indent}${key}${required.includes(key) ? ' (needed)' : ''}: ${typeOf(schema)}${schema.description ? `. ${schema.description}` : ''}`, ...partsOf(inner, `${indent}  `)]
  })
}

function describe(name: string) {
  const command = commandOf(name)
  if (!command) throw new Misuse(`There is no command "${name}". "map-ai tools" lists them.`)
  return [`${name}: ${command.description}`, ...partsOf(command.inputSchema)].join('\n')
}

function valueOf(text: string, schema: Schema | undefined) {
  // Text can look like a number, as the name of a map can.
  if (schema?.type === 'string') return text
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

function inputOf(name: string, args: string[]) {
  const input: Record<string, unknown> = {}
  for (const arg of args) {
    if (arg.startsWith('@')) {
      // PowerShell puts a mark at the start of files.
      const text = readFileSync(arg === '@-' ? 0 : resolve(arg.slice(1)), 'utf8').replace(/^\uFEFF/, '')
      try {
        Object.assign(input, JSON.parse(text))
      } catch {
        throw new Misuse(`${arg.slice(1)} isn't JSON.`)
      }
      continue
    }
    const at = arg.indexOf('=')
    if (at < 1) throw new Misuse(`"${arg}" has to be name=value.`)
    const key = arg.slice(0, at)
    input[key] = valueOf(arg.slice(at + 1), commandOf(name)?.inputSchema.properties?.[key])
  }
  return input
}

interface Reply {
  result?: { content: ({ type: 'text'; text: string } | { type: 'image'; data: string })[]; isError?: boolean }
  error?: { message: string }
}

async function call(name: string, input: unknown): Promise<Reply> {
  const { address, key } = connection()
  const response = await fetch(address, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${key}`, 'MCP-Protocol-Version': VERSION, 'Mcp-Method': 'tools/call', 'Mcp-Name': name },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input, _meta: { [`${META}protocolVersion`]: VERSION, [`${META}clientCapabilities`]: {}, [`${META}clientInfo`]: { name: 'map-ai', version: '1' } } } }),
  }).catch(() => {
    throw new Misuse('Carbon Suite doesn’t answer. Is it open?')
  })
  if (!response.headers.get('Content-Type')?.includes('json')) throw new Misuse(await response.text())
  return (await response.json()) as Reply
}

/** Takes an option with its value out of the arguments. */
function take(args: string[], name: string) {
  const at = args.indexOf(name)
  if (at < 0) return undefined
  const [, value] = args.splice(at, 2)
  if (!value) throw new Misuse(`${name} needs a value.`)
  return value
}

async function run(args: string[]) {
  const picture = take(args, '--picture')
  const isJson = args.includes('--json')
  const [name, ...rest] = args.filter((x) => x !== '--json')
  if (!name || (name === 'help' && !rest[0]) || name === '--help' || name === '-h') return console.log(HELP)
  if (name === 'help') return console.log(describe(rest[0]))
  if (name === 'tools') return console.log(isJson ? JSON.stringify(COMMANDS, null, 2) : COMMANDS.map((x) => `${x.name.padEnd(22)}${x.title}`).join('\n'))
  if (!commandOf(name)) throw new Misuse(`There is no command "${name}". "map-ai tools" lists them.`)
  const { result, error } = await call(name, inputOf(name, rest))
  if (!result) throw new Misuse(error?.message ?? 'There was no answer.')
  let saved = ''
  const texts: string[] = []
  for (const part of result.content) {
    if (part.type === 'text') texts.push(part.text)
    else writeFileSync((saved = picture ? resolve(picture) : join(mkdtempSync(join(tmpdir(), 'map-ai-')), 'picture.jpg')), Buffer.from(part.data, 'base64'))
  }
  if (isJson) console.log(JSON.stringify({ text: texts.join('\n'), isError: !!result.isError, ...(saved ? { picture: saved } : {}) }))
  else (result.isError ? console.error : console.log)([...texts, ...(saved ? [`Picture: ${saved}`] : [])].join('\n'))
  if (result.isError) process.exitCode = 1
}

run(process.argv.slice(2)).catch((ex: unknown) => {
  console.error(ex instanceof Misuse ? ex.message : ex)
  process.exitCode = 2
})
