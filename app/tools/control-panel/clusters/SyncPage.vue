<script setup lang="ts" generic="Row extends SyncRow">
import { EyeOff, Eye, RefreshCw } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { nameOf, stateOf, useServers, type ServerEntry } from '../../server/servers'
import { number } from '../format'
import Notice from '../ui/Notice.vue'
import MainSelect from './MainSelect.vue'
import SyncReport from './SyncReport.vue'
import SyncTable from './SyncTable.vue'
import type { ClusterSync, SyncRow } from './cluster-sync'
import { serversOf } from './clusters'
import { whyNot } from './readiness'

/** Compares the servers of a cluster in a table, and syncs what is ticked in it. */
const props = defineProps<{
  sync: ClusterSync<Row>
  heading: string
  /** What the button says for this many. */
  labelOf: (count: number) => string
  /** When there is nothing to compare. */
  emptyTitle: string
  emptyText: string
  /** Rows come from a search of their own. */
  isSearched?: boolean
}>()
const emit = defineEmits<{ sync: [rows: Row[]] }>()
defineSlots<{ tools?(): unknown; notes?(): unknown; empty?(): unknown; name(props: { row: Row }): unknown; cell(props: { row: Row; entry: ServerEntry }): unknown }>()
const { connect } = useServers()

const show = ref<'different' | 'all' | 'leftOut'>(props.isSearched ? 'all' : 'different')
const search = ref('')
const ticked = ref(new Set<string>())

const servers = computed(() => serversOf(props.sync.cluster))
const main = computed(() => props.sync.main.value)
const idle = computed(() => servers.value.filter((x) => ['idle', 'failed'].includes(stateOf(x).status)))
const isMainIn = computed(() => !!main.value && props.sync.isIn(main.value))

const lists = computed(() => {
  const rows = props.sync.rows.value
  const kept = rows.filter((x) => !props.sync.isLeftOut(x))
  return { different: kept.filter(props.sync.hasDifference), all: kept, leftOut: rows.filter(props.sync.isLeftOut) }
})
const shown = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return lists.value[show.value].filter((x) => !needle || x.id.toLowerCase().includes(needle) || x.name.toLowerCase().includes(needle))
})
const chosen = computed(() => props.sync.rows.value.filter((x) => ticked.value.has(x.id) && props.sync.targetsOf(x).length > 0))

/** Compares again whenever a server is ready or gone. */
watch(() => props.sync.ready.value.map((x) => x.saved.Id).join(), () => props.sync.compare(), { immediate: true })
watch(
  () => lists.value.leftOut.length,
  (count) => {
    if (!count && show.value === 'leftOut') show.value = 'different'
  }
)
// What was synced or changed since isn't ticked anymore.
watch(props.sync.rows, (rows) => {
  const open = new Set(rows.filter((x) => props.sync.targetsOf(x).length > 0).map((x) => x.id))
  ticked.value = new Set([...ticked.value].filter((x) => open.has(x)))
})
</script>

<template>
  <div class="page">
    <div class="toolbar">
      <MainSelect :cluster="sync.cluster" />
      <div v-if="!isSearched" class="segments" role="group" aria-label="What to show">
        <button type="button" :aria-pressed="show === 'different'" @click="show = 'different'">Differences <span class="numbers">{{ number(lists.different.length) }}</span></button>
        <button type="button" :aria-pressed="show === 'all'" @click="show = 'all'">All <span class="numbers">{{ number(lists.all.length) }}</span></button>
        <button v-if="lists.leftOut.length" type="button" :aria-pressed="show === 'leftOut'" @click="show = 'leftOut'">Left out <span class="numbers">{{ number(lists.leftOut.length) }}</span></button>
      </div>
      <input v-if="!isSearched" v-model="search" type="search" class="field" placeholder="Find" aria-label="Find" />
      <slot name="tools" />
      <button type="button" class="button small quiet end" aria-label="Compare again" title="Compare again" :disabled="sync.isComparing.value || sync.isRunning.value" @click="sync.compare()"><RefreshCw :size="15" /></button>
      <button type="button" class="button small primary" :disabled="!chosen.length || sync.isRunning.value || sync.isComparing.value" @click="emit('sync', chosen)">{{ labelOf(chosen.length) }}</button>
    </div>
    <div class="progress" :class="{ on: sync.progress.value }"><span :style="{ width: sync.progress.value?.total ? `${(sync.progress.value.done / sync.progress.value.total) * 100}%` : '0' }" /></div>
    <p v-if="sync.isRunning.value && sync.progress.value" class="running" role="status">{{ sync.progress.value.text }}<span v-if="sync.progress.value.done < sync.progress.value.total" class="numbers muted">{{ number(sync.progress.value.done) }} of {{ number(sync.progress.value.total) }}</span></p>
    <SyncReport v-else-if="sync.report.value" :report="sync.report.value" @close="sync.report.value = null" />

    <div class="content">
      <Notice v-if="sync.ready.value.length < 2" title="Connect at least two servers">
        <ul>
          <li v-for="entry in servers" :key="entry.key"><b>{{ nameOf(entry) }}</b> {{ whyNot(entry, sync.toSee) || 'Ready' }}</li>
        </ul>
        <button v-if="idle.length" type="button" class="button primary" @click="idle.forEach(connect)">Connect</button>
      </Notice>
      <Notice v-else-if="!sync.compared.size && !sync.isComparing.value" title="These servers can’t be compared">
        <ul>
          <li v-for="entry in servers" :key="entry.key"><b>{{ nameOf(entry) }}</b> {{ sync.noteOn(entry) }}</li>
        </ul>
        <button type="button" class="button" @click="sync.compare()">Try again</button>
      </Notice>
      <Notice v-else-if="!sync.compared.size" title="Comparing" :text="sync.progress.value?.total ? `${number(sync.progress.value.done)} of ${number(sync.progress.value.total)}` : undefined" is-loading />
      <Notice v-else-if="!isMainIn" title="There is nothing to copy from" :text="main ? `${nameOf(main)}: ${sync.noteOn(main) || 'Comparing'}. Connect it, or copy from another server.` : 'A server with only WebRCON has nothing to copy.'" />
      <Notice v-else-if="!lists.all.length && !lists.leftOut.length" :title="emptyTitle" :text="emptyText"><slot name="empty" /></Notice>
      <Notice v-else-if="!shown.length && search.trim()" title="Nothing matches" />
      <Notice v-else-if="!shown.length" title="Everything is the same" :text="`Nothing here differs from ${nameOf(main!)}.`">
        <button type="button" class="button" @click="show = 'all'">Show all</button>
      </Notice>
      <SyncTable v-else v-model:ticked="ticked" :rows="shown" :servers="servers" :main="main!" :heading="heading" :note-on="sync.noteOn" :can-tick="(row) => !sync.isRunning.value && sync.targetsOf(row).length > 0" :is-in-all="(row) => !sync.isExtra(row)">
        <template #name="{ row }"><slot name="name" :row="row" /></template>
        <template #cell="{ row, entry }"><slot v-if="sync.isIn(entry)" name="cell" :row="row" :entry="entry" /></template>
        <template #end="{ row }">
          <button v-if="!isSearched" type="button" class="leave" :aria-label="sync.isLeftOut(row) ? `Compare ${row.name} again` : `Leave out ${row.name}`" :title="sync.isLeftOut(row) ? 'Compare it again' : 'Leave it out, for what is meant to differ'" @click="sync.toggleLeftOut(row)"><component :is="sync.isLeftOut(row) ? Eye : EyeOff" :size="15" /></button>
        </template>
      </SyncTable>
    </div>
    <div v-if="$slots.notes && sync.compared.size" class="notes"><slot name="notes" /></div>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.progress {
  flex: none;
  height: 2px;
  margin-top: -2px;
}

.progress span {
  display: block;
  height: 100%;
  background: var(--ember);
  opacity: 0;
  transition: width 0.15s;
}

.progress.on span {
  opacity: 1;
}

.running {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 4px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--sheen), var(--surface);
  font-weight: 580;
}

.content {
  flex: 1;
  display: grid;
  min-height: 0;
  overflow: hidden;
}

.content > .notice {
  align-self: start;
  max-height: 100%;
  overflow-y: auto;
}

ul {
  flex-basis: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}

ul b {
  color: var(--text);
}

.leave {
  display: grid;
  place-items: center;
  width: 28px;
  height: 24px;
  color: var(--faint);
}

.leave:hover {
  color: var(--text);
}

.notes {
  flex: none;
  padding: 5px 12px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 12.5px;
}

.notes:not(:has(*)) {
  display: none;
}

@media (max-width: 640px) {
  .toolbar > .field {
    flex: 1 1 100%;
  }
}

@media (pointer: coarse) {
  .leave {
    width: 40px;
    height: 40px;
  }
}
</style>
