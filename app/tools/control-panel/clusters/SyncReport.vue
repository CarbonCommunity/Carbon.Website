<script setup lang="ts">
import { Undo2, X } from '@lucide/vue'
import { computed } from 'vue'
import { nameOf } from '../../server/servers'
import { plural } from '../format'
import type { SyncReport } from './report'

/** What came out of the last sync. */
const { report } = defineProps<{ report: SyncReport }>()
const emit = defineEmits<{ close: [] }>()

const summary = computed(() => {
  const [changes, servers] = [plural(report.done, 'change'), plural(report.servers, 'server')]
  if (!report.done) return report.isUndo ? 'Nothing was undone.' : 'Nothing was changed.'
  return report.isUndo ? `Undid ${changes} on ${servers}.` : `Made ${changes} on ${servers}.`
})
const lines = computed(() => [...report.problems.map((x) => ({ ...x, isProblem: true })), ...report.notes.map((x) => ({ ...x, isProblem: false }))])
</script>

<template>
  <div class="report" role="status">
    <p class="summary">
      <b :class="{ bad: report.problems.length }">{{ summary }}</b>
      <span v-if="report.problems.length">{{ report.problems.length === 1 ? 'One didn’t work.' : `${report.problems.length} didn’t work.` }}</span>
      <button v-if="report.undo" type="button" class="button small" @click="report.undo()"><Undo2 :size="14" /> Undo</button>
      <button type="button" class="close" aria-label="Close" @click="emit('close')"><X :size="16" /></button>
    </p>
    <ul v-if="lines.length">
      <li v-for="(line, i) in lines" :key="i" :class="{ bad: line.isProblem }">
        <b>{{ nameOf(line.server) }}</b><span v-if="line.name" class="name">{{ line.name }}</span><span class="text">{{ line.text }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.report {
  border-bottom: 1px solid var(--line);
  background: var(--sheen), var(--surface);
}

.summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  min-height: 36px;
  padding: 4px 6px 4px 12px;
}

.summary b {
  color: var(--good);
}

.summary .bad {
  color: var(--warn);
}

.close {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin-left: auto;
  color: var(--faint);
}

.close:hover {
  color: var(--text);
}

ul {
  max-height: 160px;
  margin: 0;
  padding: 0 12px 8px;
  overflow-y: auto;
  list-style: none;
}

li {
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
  padding: 1px 0;
  color: var(--muted);
  overflow-wrap: anywhere;
}

li b {
  color: var(--text);
  font-weight: 580;
}

li.bad .text {
  color: var(--bad);
}
</style>
