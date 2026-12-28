/**
 * Keeps the translations in i18n/ up to date.
 *
 *   npm run i18n                              what is missing or broken in each language
 *   npm run i18n -- list de <folder> [area]   writes what is missing into lists: a number and the English text in each line
 *   npm run i18n -- take de <folder> <files>  takes the lists back in, with the translation behind each number
 *   npm run i18n -- clean                     removes what no page uses anymore
 */
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const { module: tasks } = await runnerImport(fileURLToPath(new URL('../build/i18n/tasks.ts', import.meta.url)), { configFile: false, logLevel: 'error' })
const [what = 'status', language, folder, ...rest] = process.argv.slice(2)

if (what === 'status') process.exitCode = tasks.status() ? 1 : 0
else if (what === 'clean') console.log(`${tasks.clean()} removed`)
else if (what === 'list') console.log(tasks.list(folder, language, 700, rest[0]).join('\n'))
else if (what === 'take') {
  const { count, problems } = tasks.take(folder, language, rest)
  console.log(`${count} taken, ${problems.length} can't be used`)
  if (problems.length) console.log(problems.join('\n'))
  process.exitCode = problems.length ? 1 : 0
} else throw new Error(`There is no "${what}". Use list, take, clean or nothing.`)
