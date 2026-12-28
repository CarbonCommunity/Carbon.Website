import { readLanguage } from './language'

/** The first thing that runs. The app is built once for each language, and this opens the one somebody picked. Before the app is ready, as main.ts has to be. */
await import(/* @vite-ignore */ `./main-${readLanguage()}.js`)
