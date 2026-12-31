import { timeOf } from '../format/file-handle'
import { type Answer, type Desk, Refusal, waitUntilFree } from './desk'

interface SaveInput {
  path?: string
  replaces?: boolean
  is_original?: boolean
}

export async function saveMap({ document, page }: Desk, { path, replaces = false, is_original: isOriginal = false }: SaveInput): Promise<Answer> {
  await waitUntilFree(document)
  if (isOriginal) {
    const { handle, fileTime } = page.place()
    if (!handle) throw new Refusal('This map has no file yet. Save a copy, or ask the person to save it with Ctrl S.')
    // The editor would ask the person, and wait for as long as they are away.
    if (fileTime && (await timeOf(handle).catch(() => fileTime)) !== fileTime) throw new Refusal(`Something else changed ${handle.name} since it was opened. Ask the person to save it with Ctrl S.`)
    const problem = await page.save()
    if (problem) throw new Refusal(problem)
    return { text: `Saved into ${handle.name}.` }
  }
  const file = await page.fileFor(document.name.value, path, replaces)
  if ('problem' in file) throw new Refusal(file.problem)
  const keeper = page.keeper()
  if (!keeper) throw new Refusal('The map is still being opened. Try again in a moment.')
  document.commit()
  await keeper.sync(document)
  const { size } = await keeper.save({ isInApp: true, id: file.id, name: file.name }, () => {})
  return { text: `Saved a copy to ${file.path}, ${(size / 1048576).toFixed(1)} MB. The map that is open still belongs to its own file, which wasn’t changed.` }
}
