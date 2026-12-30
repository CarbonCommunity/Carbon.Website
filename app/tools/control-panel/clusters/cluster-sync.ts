import { computed, reactive, ref, shallowRef } from 'vue'
import type { Permission } from '../../server/calls'
import type { ServerEntry } from '../../server/servers'
import { messageOf } from '../toasts'
import { mainOf, serversOf, type Cluster } from './clusters'
import { isReady, whyNot } from './readiness'
import type { SyncReport } from './report'

/** One thing that can be on several servers. */
export interface SyncRow {
  id: string
  name: string
}

export interface Progress {
  /** What is going on. */
  text: string
  done: number
  total: number
}

/** Something that is compared over a cluster and made the same as on its main server. */
export abstract class ClusterSync<Row extends SyncRow> {
  readonly rows = shallowRef<Row[]>([])
  /** Why a server couldn't be compared, by its ID. */
  readonly problems = reactive(new Map<string, string>())
  /** The servers on screen, by ID. Empty until the first time is over. */
  readonly compared = reactive(new Set<string>())
  readonly progress = ref<Progress | null>(null)
  readonly isComparing = ref(false)
  readonly isRunning = ref(false)
  readonly report = shallowRef<SyncReport | null>(null)
  private attempt = 0

  /** `name` keeps what is left out here apart from the other pages. The others are the rights an account needs. */
  constructor(
    readonly cluster: Cluster,
    readonly name: string,
    readonly toSee: Permission[],
    readonly toChange: Permission[]
  ) {}

  readonly main = computed(() => mainOf(this.cluster))
  readonly ready = computed(() => serversOf(this.cluster).filter((x) => isReady(x, this.toSee)))

  /** Whether what is on screen counts for this server. */
  isIn = (entry: ServerEntry) => this.compared.has(entry.saved.Id) && isReady(entry, this.toSee)

  /** Why a server is out of it, or can only be looked at. */
  noteOn = (entry: ServerEntry) => {
    const reason = whyNot(entry, this.toSee) || this.problems.get(entry.saved.Id)
    if (reason) return reason
    return entry === this.main.value || isReady(entry, this.toChange) ? '' : 'Your account can’t change it'
  }

  /** Whether it isn't the same there as on the main server. */
  abstract differs(row: Row, entry: ServerEntry): boolean
  /** The main server has nothing of it, so syncing would take it away from the others. */
  abstract isExtra(row: Row): boolean

  /** Asks all that are ready. Rows and the servers that answered, or nothing when it was stopped. */
  protected abstract gather(progress: Progress, isOld: () => boolean): Promise<{ rows: Row[]; servers: ServerEntry[] } | null>

  readonly others = computed(() => serversOf(this.cluster).filter((x) => x !== this.main.value && this.isIn(x)))
  hasDifference = (row: Row) => this.others.value.some((x) => this.differs(row, x))

  /** Whether this can be synced at all. */
  protected isSyncable(_row: Row) {
    return true
  }

  /** The servers where syncing this would change something. */
  targetsOf = (row: Row) => {
    const main = this.main.value
    if (!main || !this.isIn(main) || this.isLeftOut(row) || !this.isSyncable(row)) return []
    return this.others.value.filter((x) => isReady(x, this.toChange) && this.differs(row, x))
  }

  private readonly leftOut = computed(() => new Set(this.cluster.leftOut))
  isLeftOut = (row: Row) => this.leftOut.value.has(`${this.name} ${row.id}`)
  toggleLeftOut(row: Row) {
    const name = `${this.name} ${row.id}`
    this.cluster.leftOut = this.isLeftOut(row) ? this.cluster.leftOut.filter((x) => x !== name) : [...this.cluster.leftOut, name]
  }

  async compare() {
    const attempt = ++this.attempt
    const isOld = () => attempt !== this.attempt
    this.isComparing.value = true
    this.problems.clear()
    const progress = reactive({ text: 'Comparing', done: 0, total: 0 })
    this.progress.value = progress
    const found = await this.gather(progress, isOld)
    if (!found || isOld()) return
    this.rows.value = found.rows
    this.compared.clear()
    for (const entry of found.servers) this.compared.add(entry.saved.Id)
    this.isComparing.value = false
    this.progress.value = null
  }

  /** Runs something on each of the servers at the same time. Those where it fails are out. */
  protected async onEach(servers: ServerEntry[], run: (entry: ServerEntry) => Promise<void>) {
    const done: ServerEntry[] = []
    await Promise.all(
      servers.map(async (entry) => {
        try {
          await run(entry)
          done.push(entry)
        } catch (error) {
          this.problems.set(entry.saved.Id, messageOf(error))
        }
      })
    )
    return done
  }

  /** One run at a time, with a report at the end. */
  protected async change(run: (report: SyncReport, progress: Progress) => Promise<void>, isUndo = false) {
    const main = this.main.value
    if (!main || this.isRunning.value) return
    this.isRunning.value = true
    this.report.value = null
    const progress = reactive({ text: isUndo ? 'Undoing' : 'Syncing', done: 0, total: 0 })
    // A comparison that is still going on would show how it was before.
    this.attempt++
    this.isComparing.value = false
    this.progress.value = progress
    const report: SyncReport = { servers: 0, done: 0, removed: 0, problems: [], notes: [], undo: null, isUndo }
    try {
      await run(report, progress)
    } catch (error) {
      report.problems.push({ server: main, name: '', text: messageOf(error) })
    }
    this.report.value = report
    this.isRunning.value = false
    this.progress.value = null
    void this.compare()
  }
}

const syncs = new Map<string, unknown>()

/** Stays while the page is open, so going to another page of the cluster and back shows the same. */
export function keptSync<T extends { readonly cluster: Cluster }>(cluster: Cluster, name: string, make: () => T) {
  const key = `${cluster.id} ${name}`
  const known = syncs.get(key) as T | undefined
  if (known?.cluster === cluster) return known
  const made = make()
  syncs.set(key, made)
  return made
}
