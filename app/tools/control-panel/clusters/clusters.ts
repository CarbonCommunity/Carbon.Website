import { reactive, watch } from 'vue'
import { useServers, type ServerEntry } from '../../server/servers'

const KEY = 'rcon-clusters'

/** Servers from the list that are looked after together. */
export interface Cluster {
  id: string
  name: string
  /** The IDs of its servers. */
  servers: string[]
  /** The ID of the server the others are made like. */
  main: string
  /** What the Files page compares, as in shared-paths. */
  paths: string[]
  /** Files that are meant to differ, by the page they are on and their shared path. */
  leftOut: string[]
}

export const NEW_PATHS = ['lang:', 'modules:']

const clusters = reactive<Cluster[]>([])
let isLoaded = false
/** So a change from another tab isn't saved right back. */
let savedText = ''

function parse(text: string | null): Cluster[] {
  if (!text) return []
  const found: unknown = JSON.parse(text)
  if (!Array.isArray(found)) return []
  return (found as Partial<Cluster>[])
    .filter((x) => typeof x?.id === 'string' && Array.isArray(x.servers))
    .map((x) => ({ id: x.id!, name: x.name ?? '', servers: x.servers!, main: x.main ?? '', paths: x.paths ?? [...NEW_PATHS], leftOut: x.leftOut ?? [] }))
}

function load() {
  isLoaded = true
  const take = (text: string | null) => {
    try {
      const found = parse(text)
      savedText = JSON.stringify(found)
      clusters.splice(0, clusters.length, ...found)
    } catch {
      // Something else wrote to the key. Leaving it alone until a cluster changes keeps it recoverable.
    }
  }
  take(localStorage.getItem(KEY))
  watch(clusters, () => {
    const text = JSON.stringify(clusters)
    if (text === savedText) return
    savedText = text
    try {
      localStorage.setItem(KEY, text)
    } catch {
      // Private windows can refuse storage. The clusters then last until the page closes.
    }
  }, { deep: true, flush: 'sync' })
  window.addEventListener('storage', (event) => {
    if (event.key === KEY) take(event.newValue)
  })
}

/** Every cluster of this browser. Only for the browser. */
export function useClusters() {
  if (!isLoaded && typeof window !== 'undefined') load()
  return clusters
}

export function addCluster(name: string, servers: string[], main: string) {
  const id = Math.random().toString(36).slice(2, 10)
  useClusters().push({ id, name, servers, main, paths: [...NEW_PATHS], leftOut: [] })
  return id
}

export function removeCluster(cluster: Cluster) {
  const index = clusters.findIndex((x) => x.id === cluster.id)
  if (index >= 0) clusters.splice(index, 1)
}

/** In the order of the list. Servers that were removed from it are gone here too. */
export const serversOf = (cluster: Cluster): ServerEntry[] => useServers().list.filter((x) => cluster.servers.includes(x.saved.Id))

/** The one to copy from. WebRCON has no files and permissions to give. */
export function mainOf(cluster: Cluster): ServerEntry | null {
  const able = serversOf(cluster).filter((x) => x.saved.Bridge)
  return able.find((x) => x.saved.Id === cluster.main) ?? able[0] ?? null
}
