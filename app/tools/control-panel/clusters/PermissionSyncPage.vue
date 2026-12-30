<script setup lang="ts">
import { Check, Search } from '@lucide/vue'
import { shallowRef, watch } from 'vue'
import { nameOf, type ServerEntry } from '../../server/servers'
import { ask } from '../ask'
import { plural } from '../format'
import HolderCompare from './HolderCompare.vue'
import SyncPage from './SyncPage.vue'
import type { Cluster } from './clusters'
import { AUTOMATIC, permissionSyncOf, type HolderKind, type HolderRow } from './permission-sync'

const { cluster } = defineProps<{ cluster: Cluster }>()
const kind = defineModel<HolderKind>('kind', { required: true })
const isGroups = kind.value === 'groups'
const sync = permissionSyncOf(cluster, kind.value)
const { hasMembers, search } = sync

const comparing = shallowRef<{ row: HolderRow; entry: ServerEntry } | null>(null)
const label = (count: number) => {
  if (!count) return 'Sync'
  return isGroups ? `Sync ${plural(count, 'group')}` : `Sync ${plural(count, 'player')}`
}

const linksOf = (row: HolderRow, entry: ServerEntry) => sync.holderOn(row, entry)?.links

/** Few words for how it is on a server. */
function stateOf(row: HolderRow, entry: ServerEntry) {
  const holder = sync.holderOn(row, entry)
  if (entry === sync.main.value) {
    if (!holder) return { text: isGroups ? 'Not there' : 'Never joined', kind: 'none' }
    return { text: plural(holder.permissions.size, 'permission'), kind: 'from' }
  }
  if (sync.isExtra(row) && isGroups) return holder ? { text: 'Extra', kind: 'extra' } : { text: 'Not there', kind: 'none' }
  const difference = sync.differenceOn(row, entry)
  if (!difference) return { text: isGroups ? 'Not there' : 'Never joined', kind: 'none' }
  if (!sync.differs(row, entry)) {
    if (!holder) return { text: 'Never joined', kind: 'none' }
    if (!difference.absent.length) return { text: 'Same', kind: 'same' }
    const lacksGroup = !isGroups && difference.absent.some((x) => linksOf(row, sync.main.value!)?.has(x))
    return { text: lacksGroup ? 'Group missing' : 'Plugin missing', kind: 'different' }
  }
  if (isGroups && !holder) return { text: 'Missing', kind: 'missing' }
  return { text: 'Different', kind: 'different', plus: difference.gives.length + difference.adds.length, minus: difference.takes.length + difference.removes.length }
}

watch(hasMembers, () => sync.compare())

async function start(rows: HolderRow[]) {
  const main = nameOf(sync.main.value!)
  const targets = new Set(rows.flatMap(sync.targetsOf)).size
  const text = [isGroups ? `On ${plural(targets, 'server')} these groups will have the permissions they have on ${main}, and lose the others.` : `On ${plural(targets, 'server')} these players will have the permissions and groups they have on ${main}, and lose the others.`]
  if (isGroups && hasMembers.value) text.push('Their members will be the same too.')
  const answer = await ask({ title: `${label(rows.length)}?`, text: text.join(' '), confirm: 'Sync' })
  if (answer !== null) await sync.sync(rows)
}
</script>

<template>
  <SyncPage
    :sync="sync"
    :heading="isGroups ? 'Group' : 'Player'"
    :label-of="label"
    :is-searched="!isGroups"
    :empty-title="isGroups ? 'No groups' : search.trim() ? 'Nobody found' : 'Find a player'"
    :empty-text="isGroups ? 'None of these servers has a group.' : search.trim() ? 'None of these servers has seen a player with that name or Steam ID.' : 'Search for a name or a Steam ID to compare what they may do on each server.'"
    @sync="start"
  >
    <template #tools>
      <div class="segments kinds" role="group" aria-label="What to compare">
        <button type="button" :aria-pressed="isGroups" @click="kind = 'groups'">Groups</button>
        <button type="button" :aria-pressed="!isGroups" @click="kind = 'players'">Players</button>
      </div>
      <label v-if="isGroups" class="check" title="Not for the groups that fill by themselves: default, admin and moderator"><input v-model="hasMembers" type="checkbox" /> Members too</label>
      <form v-else @submit.prevent="sync.compare()">
        <input v-model="search" type="search" class="field" placeholder="Name or Steam ID" aria-label="Name or Steam ID" enterkeyhint="search" />
        <button type="submit" class="button small" aria-label="Search" :disabled="sync.isRunning.value"><Search :size="15" /></button>
      </form>
    </template>
    <template #name="{ row }">
      {{ row.name }} <small v-if="!isGroups">{{ row.id }}</small><small v-else-if="hasMembers && AUTOMATIC.includes(row.id)" title="Rust and Carbon fill it by themselves">Without members</small>
    </template>
    <template #cell="{ row, entry }">
      <component :is="stateOf(row, entry).kind === 'none' ? 'span' : 'button'" :type="stateOf(row, entry).kind === 'none' ? undefined : 'button'" class="state" :class="stateOf(row, entry).kind" @click="stateOf(row, entry).kind !== 'none' && (comparing = { row, entry })">
        <Check v-if="stateOf(row, entry).kind === 'same'" :size="13" aria-hidden="true" />{{ stateOf(row, entry).text }}
        <small v-if="stateOf(row, entry).plus" class="plus numbers">+{{ stateOf(row, entry).plus }}</small>
        <small v-if="stateOf(row, entry).minus" class="minus numbers">−{{ stateOf(row, entry).minus }}</small>
        <small v-if="entry === sync.main.value && linksOf(row, entry)" class="numbers">{{ isGroups ? plural(linksOf(row, entry)!.size, 'member') : plural(linksOf(row, entry)!.size, 'group') }}</small>
      </component>
    </template>
    <template v-if="sync.isCut.value" #notes><p>More players match. Type more of the name to see the others.</p></template>
  </SyncPage>
  <HolderCompare v-if="comparing" :sync="sync" :row="comparing.row" :entry="comparing.entry" @close="comparing = null" />
</template>

<style scoped>
.kinds {
  order: -1;
}

form {
  display: flex;
  flex: 1 1 200px;
  gap: 4px;
  max-width: 320px;
}

form .field {
  flex: 1;
  min-width: 0;
}

small {
  color: var(--faint);
  font-size: 12px;
}

.state {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  color: var(--muted);
}

.state svg {
  align-self: center;
}

button.state:hover {
  color: var(--text);
}

.same,
.none {
  color: var(--faint);
}

.different {
  color: var(--warn);
  text-decoration: underline dotted;
  text-underline-offset: 3px;
}

.missing {
  color: var(--bad);
}

.extra {
  color: var(--ember);
}

.plus {
  color: var(--good);
}

.minus {
  color: var(--bad);
}

@media (max-width: 800px) {
  form {
    flex-basis: 100%;
    max-width: none;
  }
}
</style>
