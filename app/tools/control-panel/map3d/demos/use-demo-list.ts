import { ref, shallowRef } from 'vue'
import { ask } from '../../ask'
import { messageOf, toast } from '../../toasts'
import { cleanText } from './clean-head'
import { clock, type Demo, DemoProblem } from './demo'
import { readDemo, writeDemo } from './demo-file'
import { LONGEST_NAME } from './limits'
import { Packer } from './packer'
import { checkStore, keeper, listDemos, readPart, removeDemo } from './store'

/** What a file can be called on any system. */
const fileName = (name: string) => `${name.replace(/[\\/:*?"<>|]+/g, '-').replace(/^\.+/, '') || 'demo'}.carbondemo`

/** The demos that are kept in this browser, and the files they go to and come from. */
export function useDemoList(isGone: () => boolean) {
  /** The newest first. */
  const list = shallowRef<Demo[]>([])
  const isListRead = ref(false)
  /** What didn't work, for the panel. */
  const problem = ref('')

  /** Errors that aren't meant to be read say something else instead. */
  function report(error: unknown, or: string) {
    problem.value = error instanceof DemoProblem ? error.message : or
    toast('bad', problem.value)
  }

  async function refresh() {
    try {
      list.value = await listDemos()
    } catch (error) {
      problem.value = messageOf(error)
    }
    isListRead.value = true
  }

  /** Does something with a demo, and says so when it didn't work. */
  async function attempt(work: () => Promise<unknown>, or: string) {
    problem.value = ''
    try {
      await work()
    } catch (error) {
      report(error, or)
    }
    await refresh()
  }

  async function rename(demo: Demo) {
    const answer = await ask({ title: 'Rename this demo', text: `${clock(demo.duration)} long${demo.server ? `, recorded on ${demo.server}` : ''}.`, confirm: 'Rename', input: { label: 'Name', value: demo.name, maxLength: LONGEST_NAME } })
    const name = cleanText(answer)
    if (name && name !== demo.name) await attempt(() => keeper.change(demo.id, { name }), 'The demo couldn’t be renamed.')
  }

  async function remove(demo: Demo) {
    const answer = await ask({ title: `Delete ${demo.name}?`, text: 'It’s gone from this browser then. A file you downloaded stays.', confirm: 'Delete', isDangerous: true })
    if (answer !== null) await attempt(() => removeDemo(demo.id), 'The demo couldn’t be deleted.')
  }

  const download = ({ id, ...head }: Demo) =>
    attempt(async () => {
      const parts: Blob[] = []
      // As a blob each, so the browser can put them on the disk instead of having all of them in memory.
      for (let i = 0; i < head.parts.length; i++) parts.push(new Blob([(await readPart(id, i)) as Uint8Array<ArrayBuffer>]))
      const url = URL.createObjectURL(writeDemo(head, parts))
      Object.assign(document.createElement('a'), { href: url, download: fileName(head.name) }).click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    }, 'The demo couldn’t be downloaded.')

  /** How much of a file was read, from 0 to 1. Null while none is. */
  const reading = ref<number | null>(null)
  let isCancelled = false

  /** Puts a file into the list, once it's sure that all of it can be played. */
  async function openFile(file: File) {
    if (reading.value !== null) return
    reading.value = 0
    isCancelled = false
    const packer = new Packer()
    let id: number | null = null
    await attempt(async () => {
      try {
        await checkStore()
        await readDemo(file, packer, async (head, index, packed) => {
          if (isCancelled || isGone()) throw new Error('Cancelled')
          // Until all of it is there it's as long as what is there.
          id = await keeper.append(id, { ...head, duration: head.parts[index + 1]?.at ?? head.duration, parts: head.parts.slice(0, index + 1) }, packed)
          reading.value = (index + 1) / head.parts.length
        })
      } catch (error) {
        if (id !== null) await removeDemo(id).catch(() => {})
        if (!isCancelled && !isGone()) throw error
      }
    }, 'This file couldn’t be read.')
    packer.stop()
    reading.value = null
  }

  return { list, isListRead, problem, report, refresh, rename, remove, download, reading, openFile, cancelOpening: () => void (isCancelled = true) }
}
