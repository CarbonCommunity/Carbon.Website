import { type Answer, counted, type Desk, round, waitUntilFree } from './desk'

/** So many places of each finding are told. */
const MOST_PLACES = 8
const LEVELS = { bad: 'BAD', warn: 'Worth a look', info: 'Good to know' }

export async function checkMap({ check, document }: Desk): Promise<Answer> {
  await waitUntilFree(document)
  await check.start()
  // The person can have started it anew meanwhile.
  while (check.progress.value) await new Promise((resolve) => setTimeout(resolve, 200))
  const { value: findings } = check.findings
  if (!findings) return { text: `The check didn’t finish. ${check.problem.value}`.trim() }
  if (!findings.length) return { text: 'The check found nothing wrong.' }
  const lines = findings.map(({ level, title, text, keys = [], places = [], fix }) => {
    const at = keys.length ? keys.flatMap((x) => document.objects.get(x) ?? []).slice(0, MOST_PLACES).map((x) => `key ${x.key} at ${round(x.position[0])}, ${round(x.position[2])}`) : places.slice(0, MOST_PLACES).map((x) => `${round(x[0])}, ${round(x[2])}`)
    const count = Math.max(keys.length, places.length)
    return `${LEVELS[level]}: ${title}. ${text}${at.length ? ` Where: ${at.join('; ')}${count > at.length ? ` and ${count - at.length} more` : ''}.` : ''}${fix ? ` Correct it yourself, or the person can with “${fix.name}” in the Map check panel.` : ''}`
  })
  return { text: `${check.problem.value ? `${check.problem.value}\n` : ''}${lines.join('\n')}` }
}

export async function undo({ document, isOwnStep }: Desk, { steps = 1 }: { steps?: number }): Promise<Answer> {
  await waitUntilFree(document)
  const undone: string[] = []
  while (undone.length < steps && isOwnStep()) {
    undone.push(document.undoName.value)
    document.undo()
  }
  const next = document.undoName.value
  if (!undone.length) return { text: next ? `Nothing was undone: the newest step, “${next}”, was made by the person.` : 'There is nothing to undo.' }
  return { text: `Took back ${counted(undone.length, 'step')}: ${undone.join(', ')}.${undone.length < steps ? ` There are no more of yours${next ? ` before “${next}”, which the person did` : ''}.` : ''}` }
}
