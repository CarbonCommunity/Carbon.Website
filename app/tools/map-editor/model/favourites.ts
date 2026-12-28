import { shallowRef } from 'vue'

/** Prefabs somebody marked, here or in the Asset Explorer, and those used last. Kept in the browser, for every map. */
const read = (key: string): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
const write = (key: string, list: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(list))
  } catch {
    // Private windows may not keep anything.
  }
}

const FAVOURITES = 'map-editor-favourites'
const RECENT = 'map-editor-recent'
const MOST_RECENT = 40

export const favourites = shallowRef(read(FAVOURITES))
export const recent = shallowRef(read(RECENT))

// Marked in another tab or window. Without a key, everything was cleared.
if (import.meta.client) window.addEventListener('storage', ({ key }) => (key === FAVOURITES || key === null) && (favourites.value = read(FAVOURITES)))

export function toggleFavourite(path: string) {
  favourites.value = favourites.value.includes(path) ? favourites.value.filter((x) => x !== path) : [...favourites.value, path]
  write(FAVOURITES, favourites.value)
}

export function noteUsed(path: string) {
  if (!path || recent.value[0] === path) return
  recent.value = [path, ...recent.value.filter((x) => x !== path)].slice(0, MOST_RECENT)
  write(RECENT, recent.value)
}
