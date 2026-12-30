import { reactive } from 'vue'
import type { ChatEntry, LogEntry } from '../../session'

export type FeedKind = 'all' | 'console' | 'chat'

/** What every tile shows. Stays while the page is open. */
export const view = reactive({ kind: 'all' as FeedKind, search: '', hasPlayers: true })

export type FeedLine = { id: number; log: LogEntry; chat?: undefined } | { id: number; chat: ChatEntry; log?: undefined }

/** Enough to scroll back a bit. Everything is on the server's own page. */
const MOST = 300
/** Rust prints the chat into the console as well. */
const CHAT_IN_CONSOLE = /^\[(?:\w+ )?CHAT\]/

function lastOf<T>(list: T[], isWanted: (item: T) => boolean) {
  const found: T[] = []
  for (let i = list.length - 1; i >= 0 && found.length < MOST; i--) if (isWanted(list[i])) found.push(list[i])
  return found.reverse()
}

/** The newest lines of the console and the chat in the order they happened. */
export function mergeFeed(logs: LogEntry[], chat: ChatEntry[], kind: FeedKind, search: string) {
  const needle = search.trim().toLowerCase()
  const has = (text: string) => !needle || text.toLowerCase().includes(needle)
  const lines = kind === 'chat' ? [] : lastOf(logs, (x) => has(x.message) && !(chat.length && CHAT_IN_CONSOLE.test(x.message)))
  const messages = kind === 'console' ? [] : lastOf(chat, (x) => has(x.message) || has(x.username))

  const feed: FeedLine[] = []
  let next = 0
  let time = 0
  for (const log of lines) {
    // Commands have the time of this computer, which can differ from the server's.
    if (!log.isInput) time = log.time
    while (next < messages.length && (messages[next].time < time || (messages[next].time === time && messages[next].id < log.id))) feed.push({ id: messages[next].id, chat: messages[next++] })
    feed.push({ id: log.id, log })
  }
  for (const message of messages.slice(next)) feed.push({ id: message.id, chat: message })
  return feed.slice(-MOST)
}
