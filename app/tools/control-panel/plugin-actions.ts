import { loadPlugin, pluginDetails, unloadPlugin, type Plugin, type PluginList } from '../server/calls'
import { quote, withoutExtension } from './format'
import type { Session } from './session'
import { change, messageOf, toast } from './toasts'

const COMPILE_TIMEOUT = 25_000
/** Older versions of Carbon don't announce a failure. After this long with the same errors, it failed the same way again. */
const SAME_ERRORS = 8000
const CHECK_EVERY = 700

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time))

const errorsOf = (list: PluginList, file: string) => list.failed.find((x) => x.file === file)?.errors ?? []

/** Tells the server to load it again. What comes of it shows in the list of plugins. */
export async function sendReload(session: Session, plugin: Plugin, canReload: boolean) {
  const file = withoutExtension(plugin.file)
  // The command looks for one name among both files and titles, so it only works where they are the same.
  if (canReload && plugin.name.toLowerCase() === file.toLowerCase()) return session.run(`c.reload ${file.includes(' ') ? quote(file) : file}`)
  unloadPlugin(session.link, plugin.name)
  await wait(500)
  loadPlugin(session.link, file)
}

/** A fresh copy hasn't been up longer than this has been waiting. */
async function isFresh(session: Session, name: string, start: number) {
  const { uptime } = await pluginDetails(session.link, name)
  return uptime <= (Date.now() - start) / 1000 + 1
}

export type PluginOutcome = 'loaded' | 'failed' | 'unknown'

/** Waits for several plugins to compile after their files changed or they were told to load, at `start` with this list. */
export async function settlePlugins(session: Session, files: string[], before: PluginList, start: number) {
  const outcomes = new Map<string, PluginOutcome>()
  const failures = new Map(files.map((x) => [x, session.pluginFailures.get(x)]))
  let left = files
  // They compile one after the other.
  const patience = COMPILE_TIMEOUT + files.length * 1500
  while (left.length && Date.now() - start < patience) {
    await wait(CHECK_EVERY)
    const list = await session.refreshPlugins()
    for (const file of left) {
      const now = list.loaded.find((x) => withoutExtension(x.file) === file)
      if (now && (await isFresh(session, now.name, start))) outcomes.set(file, 'loaded')
      const errors = errorsOf(list, file)
      if (errors.length && (session.pluginFailures.get(file) !== failures.get(file) || JSON.stringify(errors) !== JSON.stringify(errorsOf(before, file)) || Date.now() - start > SAME_ERRORS)) outcomes.set(file, 'failed')
    }
    left = left.filter((x) => !outcomes.has(x))
  }
  for (const file of left) outcomes.set(file, 'unknown')
  return outcomes
}

/** Loading, unloading and reloading, with what happened told at the end. */
export function usePluginActions(session: Session, canReload: () => boolean) {
  const busy = session.busyPlugins

  async function whileBusy(file: string, run: () => Promise<unknown>) {
    if (busy.has(file)) return
    busy.add(file)
    try {
      await run()
    } catch (error) {
      toast('bad', messageOf(error))
    } finally {
      busy.delete(file)
    }
  }

  /** Compiling takes seconds, so this looks until it is over. */
  async function follow(file: string, before: PluginList, isDone: (list: PluginList) => Promise<boolean>) {
    const start = Date.now()
    const known = JSON.stringify(errorsOf(before, file))
    const failures = session.pluginFailures.get(file)
    while (Date.now() - start < COMPILE_TIMEOUT) {
      await wait(CHECK_EVERY)
      const list = await session.refreshPlugins()
      if (await isDone(list)) return 'loaded'
      const errors = errorsOf(list, file)
      if (errors.length && (session.pluginFailures.get(file) !== failures || JSON.stringify(errors) !== known || Date.now() - start > SAME_ERRORS)) return 'failed'
    }
    return errorsOf(await session.refreshPlugins(), file).length ? 'failed' : 'unknown'
  }

  function tell(result: string, name: string, done: string) {
    if (result === 'loaded') toast('good', done)
    else if (result === 'failed') toast('bad', `${name} didn’t compile. Its errors are under Plugins.`)
    else toast('bad', `The server didn’t confirm ${name}. Look in the console.`)
  }

  const load = (file: string) =>
    whileBusy(file, async () => {
      const before = await session.refreshPlugins()
      loadPlugin(session.link, file)
      tell(await follow(file, before, async (list) => list.loaded.some((x) => withoutExtension(x.file) === file)), file, `${file} is loaded`)
    })

  const unload = (plugin: Plugin) =>
    whileBusy(withoutExtension(plugin.file), () =>
      change({
        write: () => unloadPlugin(session.link, plugin.name),
        check: async () => !(await session.refreshPlugins()).loaded.some((x) => x.file === plugin.file),
        done: `${plugin.name} is unloaded`,
        failed: `${plugin.name} is still loaded.`,
      })
    )

  const reload = (plugin: Plugin) => {
    const file = withoutExtension(plugin.file)
    return whileBusy(file, async () => {
      const before = await session.refreshPlugins()
      const start = Date.now()
      await sendReload(session, plugin, canReload())
      const result = await follow(file, before, async (list) => {
        const now = list.loaded.find((x) => x.file === plugin.file)
        return !!now && isFresh(session, now.name, start)
      })
      tell(result, plugin.name, `${plugin.name} is reloaded`)
    })
  }

  return { busy, load, unload, reload }
}
