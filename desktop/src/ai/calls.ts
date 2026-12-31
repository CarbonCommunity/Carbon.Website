import { type BrowserWindow, ipcMain } from 'electron'
import type { AiAnswer } from '../../../app/tools/map-editor/model/desktop'
import { senderOf } from '../windows'

/** The editor goes on at full speed for this long after a command, as the next one usually comes soon (ms). */
const AWAKE = 30_000

let window: () => BrowserWindow | null = () => null
/** The page is there and takes commands. */
let isReady = false
let round = 0
const waiting = new Map<number, (answer: AiAnswer) => void>()
/** One after the other, as each goes by what the one before did. */
let last: Promise<unknown> = Promise.resolve()

const failed = (text: string): AiAnswer => ({ text, isError: true })

/** @param onWork Told whether an AI is at work, or just was. */
export function startCalls(current: () => BrowserWindow | null, onWork: (isWorking: boolean) => void) {
  window = current
  onAwake = onWork
  ipcMain.on('ai-ready', (event) => {
    if (senderOf(event) === window()) isReady = true
  })
  ipcMain.on('ai-answer', (event, id: number, answer: AiAnswer) => {
    if (senderOf(event) !== window()) return
    waiting.get(id)?.(answer)
    waiting.delete(id)
  })
}

let onAwake: (isWorking: boolean) => void = () => {}
let timer: ReturnType<typeof setTimeout> | undefined
function stayAwake() {
  clearTimeout(timer)
  onAwake(true)
  timer = setTimeout(() => (waiting.size ? stayAwake() : onAwake(false)), AWAKE)
}

/** The page is gone or starts over. */
export function dropCalls() {
  isReady = false
  for (const answer of waiting.values()) answer(failed('The Map Editor was closed or loaded anew meanwhile, so this may not have been done. Look with get_map once it is open again.'))
  waiting.clear()
}

/** Has the page do a command. */
export function callEditor(name: string, input: unknown, signal: AbortSignal): Promise<AiAnswer> {
  const answer = last.then(() => {
    // Whoever asked doesn't wait anymore, and would be surprised by the change.
    if (signal.aborted) return failed('Cancelled.')
    const contents = window()?.webContents
    if (!contents || !isReady) return failed('The Map Editor isn’t open in Carbon Suite. Ask the person to open it, and a map in it.')
    stayAwake()
    return new Promise<AiAnswer>((resolve) => {
      waiting.set(++round, resolve)
      contents.send('ai-call', round, name, input)
    }).finally(stayAwake)
  })
  last = answer.catch(() => {})
  return answer
}
