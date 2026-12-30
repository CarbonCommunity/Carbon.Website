import { ref } from 'vue'

const KEY = 'control-panel-given-items'
const MOST = 24

function load(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Short names of what was given last, the newest first. */
export const recentItems = ref(load())

export function remember(shortName: string) {
  recentItems.value = [shortName, ...recentItems.value.filter((x) => x !== shortName)].slice(0, MOST)
  try {
    localStorage.setItem(KEY, JSON.stringify(recentItems.value))
  } catch {
    // Without storage it's remembered until the page is closed.
  }
}
