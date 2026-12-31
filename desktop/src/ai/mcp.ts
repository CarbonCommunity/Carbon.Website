import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { COMMANDS, commandOf, INSTRUCTIONS, NAME } from '../../../app/tools/map-editor/ai/definitions'
import type { AiAnswer } from '../../../app/tools/map-editor/model/desktop'

/**
 * Speaks the Model Context Protocol over HTTP, which AI programs use to find and call tools. Programs of today send what
 * they are with each request (since 2026-07-28), older ones say it once at the start. Both are answered, and nothing is
 * remembered about either.
 */
const MODERN = ['2026-07-28']
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const META = 'io.modelcontextprotocol/'
export const PATH = '/mcp'
/** Of a request. The longest is a few hundred objects. */
const MOST_BYTES = 4 * 1024 * 1024
/** How long a program may go by the list of commands before it asks again (ms). They only change with the app. */
const FRESH = 60 * 60_000

const PARSE = -32700
const INVALID = -32600
const NO_METHOD = -32601
const PARAMS = -32602
const HEADERS = -32020
const VERSION = -32022

interface Request {
  jsonrpc: '2.0'
  id?: string | number
  method: string
  params?: Record<string, unknown> & { _meta?: Record<string, unknown> }
}

class Fault extends Error {
  constructor(readonly code: number, message: string, readonly status = 200, readonly data?: unknown) {
    super(message)
  }
}

export interface McpHost {
  key: () => string
  version: string
  /** The name of the program that asks. */
  onClient: (name: string) => void
  /** Aborted when the program no longer waits. */
  call: (name: string, input: unknown, signal: AbortSignal) => Promise<AiAnswer>
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const hashOf = (text: string) => createHash('sha256').update(text).digest()

const TOOLS = COMMANDS.map(({ name, title, description, inputSchema, isReadOnly = false, isFinal = false }) => ({
  name, title, description, inputSchema,
  annotations: { title, readOnlyHint: isReadOnly, destructiveHint: isFinal, idempotentHint: isReadOnly, openWorldHint: false },
}))

/** Header values that aren't plain ASCII come packed. */
function headerOf(request: IncomingMessage, name: string) {
  const value = request.headers[name]
  if (typeof value !== 'string') return undefined
  const [, packed] = /^=\?base64\?(.*)\?=$/i.exec(value) ?? []
  return packed === undefined ? value.trim() : Buffer.from(packed, 'base64').toString('utf8')
}

async function bodyOf(request: IncomingMessage) {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length
    if (size > MOST_BYTES) throw new Fault(INVALID, 'The request is too long.', 413)
    parts.push(part)
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown
  } catch {
    throw new Fault(PARSE, 'This is not JSON.', 400)
  }
}

/** Checks what a program of today has to send along. Gives whether it is one. */
function isModern(request: IncomingMessage, { method, params }: Request, onClient: McpHost['onClient']) {
  const meta = isRecord(params?._meta) ? params._meta : {}
  const header = headerOf(request, 'mcp-protocol-version')
  const version = meta[`${META}protocolVersion`]
  if (version === undefined && method !== 'server/discover' && !(header && !LEGACY.includes(header))) return false
  if (typeof version !== 'string') throw new Fault(PARAMS, `params._meta["${META}protocolVersion"] is missing.`, 400)
  if (header !== version) throw new Fault(HEADERS, 'The header MCP-Protocol-Version has to be the same as the version in _meta.', 400)
  if (!MODERN.includes(version)) throw new Fault(VERSION, 'Unsupported protocol version', 400, { supported: [...MODERN, ...LEGACY], requested: version })
  if (!isRecord(meta[`${META}clientCapabilities`])) throw new Fault(PARAMS, `params._meta["${META}clientCapabilities"] is missing.`, 400)
  if (headerOf(request, 'mcp-method') !== method) throw new Fault(HEADERS, 'The header Mcp-Method has to be the same as the method.', 400)
  if (method === 'tools/call' && headerOf(request, 'mcp-name') !== params?.name) throw new Fault(HEADERS, 'The header Mcp-Name has to be the same as the name of the tool.', 400)
  noteClient(meta[`${META}clientInfo`], onClient)
  return true
}

function noteClient(info: unknown, onClient: McpHost['onClient']) {
  if (isRecord(info) && typeof info.name === 'string') onClient((typeof info.title === 'string' && info.title) || info.name)
}

async function answerTo({ method, params = {} }: Request, modern: boolean, host: McpHost, signal: AbortSignal): Promise<Record<string, unknown>> {
  const serverInfo = { name: NAME, title: 'Carbon Map Editor', version: host.version }
  /** Adds what only programs of today want to see. */
  const result = (own: Record<string, unknown>, isLasting = false) => (modern ? { resultType: 'complete', ...own, ...(isLasting ? { ttlMs: FRESH, cacheScope: 'public' } : {}), _meta: { [`${META}serverInfo`]: serverInfo } } : own)
  const capabilities = { tools: {} }
  if (modern && method === 'server/discover') return result({ supportedVersions: [...MODERN, ...LEGACY], capabilities, instructions: INSTRUCTIONS }, true)
  if (!modern && method === 'initialize') {
    noteClient(params.clientInfo, host.onClient)
    const asked = String(params.protocolVersion)
    return { protocolVersion: LEGACY.includes(asked) ? asked : LEGACY[0], capabilities, serverInfo, instructions: INSTRUCTIONS }
  }
  if (!modern && method === 'ping') return {}
  if (method === 'tools/list') return result({ tools: TOOLS }, true)
  if (method === 'tools/call') {
    const { name, arguments: input = {} } = params
    if (typeof name !== 'string' || !commandOf(name)) throw new Fault(PARAMS, `There is no tool “${String(name)}”.`)
    const { text, picture, isError } = await host.call(name, input, signal)
    const content = [{ type: 'text', text }, ...(picture ? [{ type: 'image', data: picture, mimeType: 'image/jpeg' }] : [])]
    return result({ content, ...(isError ? { isError } : {}) })
  }
  throw new Fault(NO_METHOD, `There is no method “${method}”.`, modern ? 404 : 200)
}

async function serve(request: IncomingMessage, response: ServerResponse, host: McpHost) {
  const refuse = (status: number, text: string, headers = {}) => void response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers }).end(text)
  const send = (status: number, body: unknown) => void response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
  // Pages in a browser always say where they come from. None of them has any business here, also not one that made its own address lead to this computer.
  if (request.headers.origin !== undefined) return refuse(403, 'Web pages can’t use this.')
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(request.headers.host ?? '')) return refuse(403, 'This only answers to 127.0.0.1.')
  if (request.url?.split('?')[0] !== PATH) return refuse(404, `There is nothing here. The address ends with ${PATH}.`)
  const [, key = ''] = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '') ?? []
  if (!timingSafeEqual(hashOf(key.trim()), hashOf(host.key()))) return refuse(401, 'The key is missing or wrong. The AI panel of the Map Editor has the right one.', { 'WWW-Authenticate': 'Bearer' })
  if (request.method !== 'POST') return refuse(405, 'Only POST.', { Allow: 'POST' })
  if (!/^application\/json\b/i.test(request.headers['content-type'] ?? '')) return refuse(415, 'Send JSON.')

  let id: string | number | null = null
  try {
    const message = await bodyOf(request)
    if (!isRecord(message) || message.jsonrpc !== '2.0' || (message.params !== undefined && !isRecord(message.params))) throw new Fault(INVALID, 'This is not one JSON-RPC message.', 400)
    if (typeof message.id === 'string' || typeof message.id === 'number') ({ id } = message)
    // Nothing is ever asked of the program, so an answer of its own can't be right.
    if (typeof message.method !== 'string') throw new Fault(INVALID, 'The method is missing.', 400)
    if (id === null) return void response.writeHead(202).end()
    const wanted = message as unknown as Request
    const gone = new AbortController()
    response.on('close', () => response.writableFinished || gone.abort())
    const result = await answerTo(wanted, isModern(request, wanted, host.onClient), host, gone.signal)
    send(200, { jsonrpc: '2.0', id, result })
  } catch (ex) {
    if (response.destroyed) return
    const { code, status, message, data } = ex instanceof Fault ? ex : new Fault(-32603, ex instanceof Error ? ex.message : String(ex), 500)
    send(status, { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } })
  }
}

export const mcpServer = (host: McpHost) => createServer((request, response) => void serve(request, response, host).catch(() => response.destroy()))
