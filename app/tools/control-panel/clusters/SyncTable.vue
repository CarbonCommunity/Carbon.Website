<script setup lang="ts" generic="T extends { id: string }">
import { computed } from 'vue'
import { nameOf, type ServerEntry } from '../../server/servers'
import VirtualList from '../ui/VirtualList.vue'

/** One row for each thing and one column for each server, with a box to tick what gets synced. */
const props = defineProps<{
  rows: T[]
  servers: ServerEntry[]
  main: ServerEntry
  heading: string
  /** What stands under the name of a server. */
  noteOn: (entry: ServerEntry) => string
  canTick: (row: T) => boolean
  /** Those that come along when everything gets ticked. */
  isInAll: (row: T) => boolean
}>()
const ticked = defineModel<Set<string>>('ticked', { required: true })
defineSlots<{ name(props: { row: T }): unknown; cell(props: { row: T; entry: ServerEntry }): unknown; end(props: { row: T }): unknown }>()

const all = computed(() => props.rows.filter((x) => props.canTick(x) && props.isInAll(x)))
const hasAll = computed(() => all.value.length > 0 && all.value.every((x) => ticked.value.has(x.id)))

function toggle(id: string) {
  const next = new Set(ticked.value)
  if (!next.delete(id)) next.add(id)
  ticked.value = next
}

function toggleAll() {
  const next = new Set(ticked.value)
  for (const x of all.value) if (hasAll.value) next.delete(x.id)
    else next.add(x.id)
  ticked.value = next
}
</script>

<template>
  <div class="table">
    <div class="inner columns" :style="{ '--servers': servers.length }">
      <div class="list-head row">
        <input type="checkbox" aria-label="Tick all" :disabled="!all.length" :checked="hasAll" :indeterminate="!hasAll && ticked.size > 0" @change="toggleAll" />
        <span class="name">{{ heading }}</span>
        <span v-for="entry in servers" :key="entry.key" class="server">
          <b class="ellipsis" :title="nameOf(entry)">{{ nameOf(entry) }}</b>
          <span v-if="noteOn(entry)" class="warn ellipsis" :title="noteOn(entry)">{{ noteOn(entry) }}</span>
          <span v-else-if="entry === main" class="main">Copied from here</span>
        </span>
      </div>
      <VirtualList :items="rows" :row-height="29" :label="heading">
        <template #default="{ item }">
          <div class="row" :class="{ ticked: ticked.has(item.id) }">
            <input type="checkbox" :aria-label="item.id" :disabled="!canTick(item)" :checked="ticked.has(item.id)" @change="toggle(item.id)" />
            <div class="name"><slot name="name" :row="item" /></div>
            <div v-for="entry in servers" :key="entry.key" class="cell" :data-server="nameOf(entry)"><slot name="cell" :row="item" :entry="entry" /></div>
            <div class="end"><slot name="end" :row="item" /></div>
          </div>
        </template>
      </VirtualList>
    </div>
  </div>
</template>

<style scoped>
.table {
  min-width: 0;
  min-height: 0;
  overflow-x: auto;
  overflow-y: hidden;
}

.inner {
  min-width: calc(260px + var(--servers) * 130px);
  height: 100%;
}

.row {
  display: grid;
  grid-template-columns: 16px minmax(180px, 1.5fr) repeat(var(--servers), minmax(110px, 1fr)) 28px;
  align-items: center;
  gap: 0 12px;
  min-height: 29px;
  padding: 2px 6px 2px 12px;
  border-bottom: 1px solid var(--line);
}

.row:not(.list-head):hover {
  background: var(--surface);
}

.row.ticked {
  background: var(--raised);
}

.row input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--ember-deep);
}

.row input:disabled {
  opacity: 0.25;
}

.name,
.cell {
  min-width: 0;
  overflow-wrap: anywhere;
}

.server {
  display: grid;
  min-width: 0;
  line-height: 1.35;
}

.server b {
  color: var(--text);
}

.warn {
  color: var(--warn);
}

.main {
  color: var(--ember);
}

.end {
  display: flex;
  justify-content: flex-end;
}

@media (hover: hover) {
  .end {
    opacity: 0;
  }

  .row:is(:hover, :focus-within) .end {
    opacity: 1;
  }
}

/* The servers of a row below its name, each with its own. */
@media (max-width: 800px) {
  .inner {
    min-width: 0;
  }

  .row:not(.list-head) {
    grid-template-columns: 20px repeat(2, minmax(0, 1fr)) 40px;
    padding: 8px 6px 8px 14px;
  }

  .row:not(.list-head) .name {
    grid-column: 2 / 4;
  }

  .cell {
    grid-column: span 2;
    padding-top: 4px;
  }

  .cell::before {
    display: block;
    color: var(--faint);
    font-size: 12px;
    line-height: 1.3;
    content: attr(data-server);
  }

  .row:not(.list-head) .end {
    grid-area: 1 / 4;
  }

  .server {
    display: none;
  }

  .row input {
    width: 20px;
    height: 20px;
  }
}
</style>
