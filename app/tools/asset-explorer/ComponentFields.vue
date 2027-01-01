<script setup lang="ts">
import { ChevronRight, FileCode } from '@lucide/vue'
import { computed, ref, shallowRef } from 'vue'
import type { Catalog } from '../rust-files/catalog'
import type { AssetClient } from '../rust-files/client'
import type { Field, FieldValue, Inspected } from '../rust-files/components'
import { rowsOf } from './field-text'
import FieldBox from './FieldBox.vue'

/** The values of a component or asset. `path` is the file it is in. */
const props = defineProps<{ item: Inspected; path: string; catalog: Catalog; client: AssetClient }>()

/** From this length on a text is under its name, not next to it. */
const LONG = 60

const fields = shallowRef<Field[] | null>(null)
const problem = ref('')
const open = ref(new Set<string>())
const rows = computed(() => rowsOf(fields.value ?? [], props.item.type, open.value))

async function read() {
  problem.value = ''
  try {
    fields.value = (await props.client.fieldsOf(props.item.key)) ?? []
  } catch (ex) {
    problem.value = ex instanceof Error ? ex.message : String(ex)
  }
}
void read()

function toggle(id: string) {
  if (!open.value.delete(id)) open.value.add(id)
}

const isLong = (value: FieldValue) => (typeof value === 'string' ? value.length > LONG || value.includes('\n') : value !== null && typeof value === 'object' && value.kind === 'text')
</script>

<template>
  <p v-if="problem" class="message" role="alert">It couldn’t be read. {{ problem }} <button type="button" @click="read">Try again</button></p>
  <p v-else-if="!fields" class="message" role="status">Reading it</p>
  <p v-else-if="!fields.length && !item.isScript" class="message">It has no values.</p>
  <ul v-else>
    <li v-if="item.isScript && item.type">
      <span class="name">Script</span>
      <span class="script"><FileCode :size="12" /> <code>{{ item.type }}</code></span>
    </li>
    <li v-for="x in rows" :key="x.id" :class="{ long: isLong(x.value) }" :style="{ '--depth': Math.min(x.depth, 10) }">
      <button v-if="x.hasMore" type="button" class="name" :title="x.code" :aria-expanded="open.has(x.id)" @click="toggle(x.id)"><ChevronRight :size="13" /><span>{{ x.label }}</span></button>
      <span v-else class="name" :title="x.code">{{ x.label }}</span>
      <FieldBox :field="x" :path="path" :catalog="catalog" />
    </li>
  </ul>
</template>

<style scoped>
ul {
  padding: 5px 0 8px;
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: minmax(0, 42%) minmax(0, 1fr);
  gap: 8px;
  align-items: start;
  padding: 1px 10px 1px 0;
  font-size: 12px;
}

li:hover {
  background: rgb(255 255 255 / 0.03);
}

.long {
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
  padding-bottom: 4px;
}

.long > :last-child {
  margin-left: calc(20px + var(--depth) * 12px);
}

.name {
  position: relative;
  padding: 2px 0 2px calc(20px + var(--depth, 0) * 12px);
  color: var(--muted);
  line-height: 16px;
  text-align: left;
  overflow-wrap: anywhere;
}

.name > svg {
  position: absolute;
  top: 3px;
  left: calc(5px + var(--depth) * 12px);
  color: var(--faint);
  transition: transform 0.12s;
}

.name[aria-expanded='true'] > svg {
  transform: rotate(90deg);
}

button.name:hover,
li:hover .name {
  color: var(--text);
}

.script {
  display: flex;
  gap: 6px;
  align-items: center;
  min-height: 20px;
  padding: 1px 6px;
  border: 1px solid var(--line);
  color: var(--muted);
}

.script svg {
  flex: none;
  color: var(--faint);
}

.script code {
  min-width: 0;
  font-size: 11.5px;
  overflow-wrap: anywhere;
  user-select: all;
}

.message {
  padding: 8px 12px 10px 20px;
  color: var(--faint);
  font-size: 12.5px;
}

.message button {
  color: var(--text);
  text-decoration: underline;
}

@media (pointer: coarse) {
  button.name {
    padding-block: 9px;
  }

  button.name > svg {
    top: 10px;
  }
}
</style>
