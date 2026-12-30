import type { ServerEntry } from '../../server/servers'

export interface ReportLine {
  server: ServerEntry
  /** What it is about, a file or a group. Empty for the whole server. */
  name: string
  text: string
}

/** What came out of syncing something. */
export interface SyncReport {
  /** How many of them something changed on. */
  servers: number
  /** How many changes, with those that were removed. */
  done: number
  removed: number
  problems: ReportLine[]
  notes: ReportLine[]
  undo: (() => Promise<void>) | null
  isUndo?: boolean
}
