import { ref } from 'vue'
import * as calls from '../../server/calls'
import { CallError } from '../../server/link'
import type { ServerEntry } from '../../server/servers'
import { quote } from '../format'
import { sessionOf, type Session } from '../session'
import { messageOf } from '../toasts'
import { ClusterSync, keptSync, type Progress, type SyncRow } from './cluster-sync'
import type { Cluster } from './clusters'
import type { SyncReport } from './report'

export type HolderKind = 'groups' | 'players'

/** What a group or a player has on one server. */
export interface Holder {
  permissions: Set<string>
  /** The members of a group, or the groups of a player. Null when that isn't compared. */
  links: Set<string> | null
}

export interface HolderRow extends SyncRow {
  /** By the ID of the server. Not there where the group or player isn't. */
  on: Map<string, Holder>
}

/** What syncing would change. */
export interface Difference {
  gives: string[]
  takes: string[]
  /** Members or groups. */
  adds: string[]
  removes: string[]
  /** Permissions and groups the server doesn't have. Those of a plugin are only there while it's loaded. */
  absent: string[]
}

/** Rust and Carbon fill these by themselves, from who joins and from the owners and moderators in users.cfg. */
export const AUTOMATIC = ['default', 'admin', 'moderator']
/** A panel may only send so much at once before the relay makes it wait. */
const PACE = 30
/** Asking for a player takes a question to each server. */
const MAX_PLAYERS = 25
const RETRIES = [300, 700, 1500, 3000]

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time))
const without = (list: Iterable<string>, other: Set<string>) => [...list].filter((x) => !other.has(x))
const NOTHING: Holder = { permissions: new Set(), links: new Set() }

/** The members of a group. Only the console tells, with names players pick themselves, so this can hold IDs that aren't in it. */
async function askMembers(session: Session, group: string) {
  const start = `group ${group.toLowerCase()} has `
  const answer = await session.askConsole(`c.show group ${quote(group)} users`, (x) => x.toLowerCase().startsWith(start) || x.startsWith('Couldn\'t find that group'))
  if (answer === null) throw new Error(`The server didn’t say who is in ${group}.`)
  return new Set([...answer.matchAll(/(?:^\s*|, )(\d{17}) \(/gm)].map((x) => x[1]))
}

/** Null when the server has never seen the player. Asking for one directly would make them known. */
async function askPlayer(session: Session, steamId: string): Promise<Holder | null> {
  if (!(await calls.searchUsers(session.link, steamId)).some((x) => x.steamId === steamId)) return null
  const { permissions, groups } = await calls.userPermissions(session.link, steamId)
  return { permissions: new Set(permissions), links: new Set(groups.filter((x) => !AUTOMATIC.includes(x))) }
}

/** Only those the server itself says are in the group. Anyone can put the ID of someone else in their name. */
async function checkMembers(session: Session, group: string, ids: Iterable<string>) {
  const members = new Set<string>()
  for (const id of ids) if ((await askPlayer(session, id))?.links?.has(group)) members.add(id)
  return members
}

interface Change {
  entry: ServerEntry
  row: Pick<HolderRow, 'id' | 'name'>
  /** Null takes the group away. */
  wanted: Holder | null
}

/** Compares the groups or some players over a cluster, and gives them the same permissions. */
export class PermissionSync extends ClusterSync<HolderRow> {
  /** Whether the members of groups are compared too. */
  readonly hasMembers = ref(false)
  /** Who to look for. Rows of players come from it. */
  readonly search = ref('')
  /** More players match than are shown. */
  readonly isCut = ref(false)
  private readonly metadata = new Map<string, calls.PermissionsMetadata>()

  constructor(
    cluster: Cluster,
    readonly kind: HolderKind
  ) {
    super(cluster, kind, ['permissions_view'], ['permissions_edit'])
  }

  private async askMetadata(entry: ServerEntry) {
    const metadata = await calls.permissionsMetadata(sessionOf(entry)!.link)
    this.metadata.set(entry.saved.Id, metadata)
    return metadata
  }

  private async ask(entry: ServerEntry, id: string, hasMembers = this.hasMembers.value): Promise<Holder | null> {
    const session = sessionOf(entry)
    if (!session) throw new CallError('closed', 'It isn’t connected anymore.')
    if (this.kind === 'players') return askPlayer(session, id)
    const permissions = new Set(await calls.groupPermissions(session.link, id))
    const canAsk = hasMembers && !AUTOMATIC.includes(id) && session.can('console_view') && session.can('console_input')
    return { permissions, links: canAsk ? await askMembers(session, id) : null }
  }

  protected async gather(progress: Progress, isOld: () => boolean) {
    const rows = new Map<string, HolderRow>()
    const ids = new Map<ServerEntry, string[]>()
    const isGroups = this.kind === 'groups'
    const text = this.search.value.trim()
    const listed = await this.onEach(this.ready.value, async (entry) => {
      const { groups } = await this.askMetadata(entry)
      const found = isGroups ? groups.map((x) => ({ id: x, name: x })) : text ? (await calls.searchUsers(sessionOf(entry)!.link, text)).map((x) => ({ id: x.steamId, name: x.name || x.steamId })) : []
      for (const { id, name } of found) if (!rows.has(id)) rows.set(id, { id, name, on: new Map() })
      ids.set(entry, found.map((x) => x.id))
    })
    if (isOld()) return null

    const picked = [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, isGroups ? undefined : MAX_PLAYERS)
    this.isCut.value = picked.length < rows.size
    progress.total = picked.length * listed.length
    const servers = await this.onEach(listed, async (entry) => {
      const has = new Set(ids.get(entry))
      for (const row of picked) {
        if (isOld()) return
        const holder = isGroups && !has.has(row.id) ? null : await this.ask(entry, row.id)
        if (holder) row.on.set(entry.saved.Id, holder)
        progress.done++
      }
    })
    return isOld() ? null : { rows: picked, servers }
  }

  /** What it takes to get from one to the other on this server. */
  private compareTo(entry: ServerEntry, wanted: Holder, now: Holder): Difference {
    const metadata = this.metadata.get(entry.saved.Id)
    const [permissions, groups] = [new Set(metadata?.permissions), new Set(metadata?.groups)]
    const missing = without(wanted.permissions, now.permissions)
    const adds = wanted.links && now.links ? without(wanted.links, now.links) : []
    const isJoinable = (x: string) => this.kind === 'groups' || groups.has(x)
    return {
      gives: missing.filter((x) => permissions.has(x)),
      takes: without(now.permissions, wanted.permissions),
      adds: adds.filter(isJoinable),
      removes: wanted.links && now.links ? without(now.links, wanted.links) : [],
      absent: [...missing.filter((x) => !permissions.has(x)), ...adds.filter((x) => !isJoinable(x))],
    }
  }

  holderOn = (row: HolderRow, entry: ServerEntry) => row.on.get(entry.saved.Id)

  /** Null when there is nothing to compare: neither has it. */
  differenceOn(row: HolderRow, entry: ServerEntry) {
    const [from, here] = [this.main.value && this.holderOn(row, this.main.value), this.holderOn(row, entry)]
    if (!from && !here) return null
    // Someone who was never on the server has nothing there. A group has to be made first.
    return this.compareTo(entry, from ?? NOTHING, here ?? { permissions: new Set(), links: from?.links ? new Set() : null })
  }

  differs(row: HolderRow, entry: ServerEntry) {
    if (this.kind === 'groups' && this.isExtra(row)) return !!this.holderOn(row, entry)
    const difference = this.differenceOn(row, entry)
    if (!difference) return false
    const { gives, takes, adds, removes } = difference
    return gives.length + takes.length + adds.length + removes.length > 0 || (this.kind === 'groups' && !this.holderOn(row, entry))
  }

  isExtra = (row: HolderRow) => !row.on.has(this.main.value?.saved.Id ?? '')

  /** Groups that only others have stay there. Taking away a whole group isn't something to do in passing. */
  protected override isSyncable(row: HolderRow) {
    return this.kind === 'players' || !this.isExtra(row)
  }

  /** Gives the ticked groups or players on the others what they have on the main server. */
  sync(rows: HolderRow[]) {
    return this.change(async (report, progress) => {
      const main = this.main.value!
      const changes: Change[] = []
      for (const row of rows) {
        const targets = this.targetsOf(row)
        if (!targets.length) continue
        try {
          const wanted = (await this.ask(main, row.id)) ?? NOTHING
          if (this.kind === 'groups' && wanted.links) wanted.links = await checkMembers(sessionOf(main)!, row.id, wanted.links)
          for (const entry of targets) changes.push({ entry, row, wanted })
        } catch (error) {
          report.problems.push({ server: main, name: row.name, text: messageOf(error) })
        }
      }
      await this.apply(changes, report, progress)
    })
  }

  private undo(done: Change[]) {
    return this.change(async (report, progress) => {
      const failed = await this.apply(done, report, progress)
      // What didn't work, like on a server that is away, can be tried again.
      report.undo = failed.length ? () => this.undo(failed) : null
    }, true)
  }

  /** Gives the changes that didn't work. */
  private async apply(changes: Change[], report: SyncReport, progress: Progress) {
    progress.total = changes.length
    const back: Change[] = []
    const failed: Change[] = []
    await Promise.all(
      [...new Set(changes.map((x) => x.entry))].map(async (entry) => {
        let count = 0
        const mine = changes.filter((x) => x.entry === entry)
        const fail = (name: string, error: unknown) => void report.problems.push({ server: entry, name, text: messageOf(error) })
        try {
          await this.askMetadata(entry)
        } catch (error) {
          failed.push(...mine)
          return fail('', error)
        }
        for (const change of mine) {
          try {
            count += await this.applyOne(change, report, back)
          } catch (error) {
            failed.push(change)
            fail(change.row.name, error)
          }
          progress.done++
        }
        if (count) report.servers++
        report.done += count
      })
    )
    // The last change goes first, so a group is empty again before it goes.
    if (back.length) report.undo = () => this.undo(back.reverse())
    return failed
  }

  /** Says how many changes it made. */
  private async applyOne({ entry, row, wanted }: Change, report: SyncReport, back: Change[]) {
    const session = sessionOf(entry)
    if (!session) throw new Error('It isn’t connected anymore.')
    const { link } = session
    const { id, name } = row
    const isGroup = this.kind === 'groups'
    const has = async () => (await this.askMetadata(entry)).groups.includes(id)
    let count = 0

    if (isGroup && (await has()) !== (wanted !== null)) {
      if (!session.can('console_input')) throw new Error('Your account can’t run commands there, and it takes one to make a group.')
      session.run(`c.group ${wanted ? 'add' : 'remove'} ${quote(id)}`)
      if (!(await this.waitUntil(async () => (await has()) === (wanted !== null)))) throw new Error('The server didn’t do it. Its console shows what it said.')
      if (wanted) back.push({ entry, row, wanted: null })
      count++
    }
    if (!wanted) return count

    const before = (await this.ask(entry, id, wanted.links !== null)) ?? { permissions: new Set<string>(), links: new Set<string>() }
    if (isGroup && wanted.links) {
      // A toggle does the opposite for those who aren't what they seemed to be.
      if (before.links) before.links = await checkMembers(session, id, new Set([...before.links, ...wanted.links]))
      else report.notes.push({ server: entry, name, text: 'Your account can’t read who is in it there, so its members stay as they are.' })
    }
    const { gives, takes, adds, removes, absent } = this.compareTo(entry, wanted, before)
    if (absent.length) report.notes.push({ server: entry, name, text: `Not there, because the plugin or group is missing: ${absent.join(', ')}` })
    const toggles = [
      ...[...gives, ...takes].map((x) => () => (isGroup ? calls.togglePermission(link, id, x, '') : calls.toggleUserPermission(link, id, x))),
      ...[...adds, ...removes].map((x) => () => (isGroup ? calls.toggleUserGroup(link, x, id) : calls.toggleUserGroup(link, id, x))),
    ]
    if (!toggles.length) return count
    back.push({ entry, row, wanted: before })
    for (const toggle of toggles) {
      toggle()
      await wait(PACE)
    }

    let left = [...gives, ...takes, ...adds, ...removes]
    await this.waitUntil(async () => {
      const now = await this.ask(entry, id, wanted.links !== null)
      if (now) {
        const rest = this.compareTo(entry, wanted, now)
        left = left.filter((x) => [rest.gives, rest.takes, rest.adds, rest.removes].some((list) => list.includes(x)))
      }
      return left.length === 0
    })
    if (left.length) report.problems.push({ server: entry, name, text: isGroup && left.every((x) => takes.includes(x)) ? `These stayed, probably because they come from a parent group: ${left.join(', ')}` : `The server didn’t change these: ${left.join(', ')}` })
    return count + toggles.length - left.length
  }

  /** Nothing answers a change, so this looks a few times. */
  private async waitUntil(isDone: () => Promise<boolean>) {
    for (const time of RETRIES) {
      await wait(time)
      if (await isDone()) return true
    }
    return false
  }
}

export const permissionSyncOf = (cluster: Cluster, kind: HolderKind) => keptSync(cluster, kind, () => new PermissionSync(cluster, kind))
