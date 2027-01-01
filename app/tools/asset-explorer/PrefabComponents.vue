<script setup lang="ts">
import { Box, Check, ChevronRight } from '@lucide/vue'
import { computed, ref, shallowReactive, shallowRef } from 'vue'
import type { Catalog } from '../rust-files/catalog'
import type { AssetClient } from '../rust-files/client'
import type { Inspected, PrefabObject, PrefabObjects } from '../rust-files/components'
import Inspector from './Inspector.vue'

/** What a prefab is made of: its objects, and the components on the one that is picked. */
const props = defineProps<{ path: string; catalog: Catalog; client: AssetClient }>()

interface Row {
  object: PrefabObject
  depth: number
  /** Only in the row after the last object that is here: how many more there are. */
  left?: number
}

const root = shallowRef<PrefabObject | null>(null)
const current = shallowRef<PrefabObject | null>(null)
const components = shallowRef<Inspected[] | null>(null)
const problem = ref('')
/** What is in the objects that were opened. */
const inside = shallowReactive(new Map<string, PrefabObjects>())
const open = ref(new Set<string>())
const asked = new Set<string>()

const rows = computed(() => {
  const out: Row[] = []
  const add = (object: PrefabObject, depth: number) => {
    out.push({ object, depth })
    const known = open.value.has(object.key) && inside.get(object.key)
    if (!known) return
    for (const x of known.objects) add(x, depth + 1)
    if (known.next !== null) out.push({ object, depth: depth + 1, left: object.count - known.next })
  }
  if (root.value?.count) add(root.value, 0)
  return out
})

/** A server's files have no sounds, and only Ferrite's have everything for both. */
const origin = computed(() => (!props.catalog.hasSpriteMarks ? 'both' : props.catalog.paths.sound.length ? 'player' : 'server'))

async function attempt(read: () => Promise<void>) {
  problem.value = ''
  try {
    await read()
  } catch (ex) {
    problem.value = ex instanceof Error ? ex.message : String(ex)
  }
}

/** The next of the objects in another one. */
async function readMore({ key }: PrefabObject) {
  if (asked.has(key)) return
  asked.add(key)
  await attempt(async () => {
    const known = inside.get(key)
    const { objects, next } = await props.client.objectsIn(key, known?.next ?? 0)
    inside.set(key, { objects: [...(known?.objects ?? []), ...objects], next })
  })
  asked.delete(key)
  if (!inside.has(key)) open.value.delete(key)
}

function toggle(object: PrefabObject) {
  if (open.value.delete(object.key)) return
  open.value.add(object.key)
  if (!inside.has(object.key)) void readMore(object)
}

async function pick(object: PrefabObject) {
  current.value = object
  components.value = null
  await attempt(async () => {
    const found = await props.client.componentsOf(object.key)
    if (current.value === object) components.value = found
  })
}

async function start() {
  await attempt(async () => {
    root.value = await props.client.prefabObject(props.path)
  })
  if (!root.value) return
  if (root.value.count) toggle(root.value)
  await pick(root.value)
}
void start()

async function retry() {
  if (!root.value || !current.value) return start()
  if (root.value.count && !inside.has(root.value.key)) toggle(root.value)
  await pick(current.value)
}
</script>

<template>
  <section v-if="root || problem" class="parts" aria-label="Components">
    <template v-if="rows.length">
      <header>Objects</header>
      <ul class="objects">
        <li v-for="x in rows" :key="x.left === undefined ? x.object.key : `${x.object.key} more`" :style="{ paddingLeft: `${4 + Math.min(x.depth, 14) * 12}px` }" :class="{ current: x.left === undefined && x.object === current, off: !x.object.isActive && x.left === undefined }">
          <button v-if="x.left !== undefined" type="button" class="more" @click="readMore(x.object)">Show more, {{ x.left.toLocaleString('en-US') }} left</button>
          <template v-else>
            <button v-if="x.object.count" type="button" class="arrow" :aria-expanded="open.has(x.object.key)" :aria-label="`What is in ${x.object.name}`" @click="toggle(x.object)"><ChevronRight :size="13" /></button>
            <span v-else class="arrow" />
            <button type="button" class="name" :aria-current="x.object === current ? 'true' : undefined" :title="x.object.isActive ? x.object.name : `${x.object.name}, which is off at first`" @click="pick(x.object)" @dblclick="x.object.count && toggle(x.object)"><Box :size="12" /> <span>{{ x.object.name }}</span></button>
          </template>
        </li>
      </ul>
    </template>

    <div v-if="current" class="object" :class="{ off: !current.isActive }">
      <Box :size="18" />
      <span class="switch" role="img" :aria-label="current.isActive ? 'On' : 'Off'"><Check v-if="current.isActive" :size="11" :stroke-width="3" /></span>
      <span class="name"><span :title="current.name">{{ current.name }}</span></span>
      <small>Layer {{ current.layer }}</small>
    </div>
    <Inspector v-if="components" :items="components" :path="path" :catalog="catalog" :client="client" />
    <p v-if="problem" class="message" role="alert">It couldn’t be read. {{ problem }} <button type="button" @click="retry">Try again</button></p>
    <p v-else-if="!components" class="message" role="status">Reading it</p>
    <p v-else-if="origin === 'player'" class="message">These are a player’s files. What only a server has, like GroundWatch, isn’t in them.</p>
    <p v-else-if="origin === 'server'" class="message">These are a server’s files. What only players need, like most models and sounds, isn’t in them.</p>
  </section>
</template>

<style scoped>
.parts {
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: 13px;
}

header {
  padding: 7px 12px;
  border-bottom: 1px solid var(--line);
  color: var(--faint);
}

ul {
  padding: 4px 0;
  list-style: none;
}

.objects {
  max-height: 220px;
  border-bottom: 1px solid var(--line);
  background: var(--bg-sunken);
  overflow-y: auto;
  scrollbar-width: thin;
}

.objects li {
  display: flex;
  height: 24px;
  color: var(--muted);
  content-visibility: auto;
  contain-intrinsic-height: 24px;
}

.objects li:hover {
  background: var(--surface);
  color: var(--text);
}

.objects .current,
.objects .current:hover {
  background: var(--raised);
  color: var(--text);
}

.off .name {
  opacity: 0.5;
}

.arrow {
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  color: var(--faint);
}

.arrow svg {
  transition: transform 0.12s;
}

[aria-expanded='true'] > svg {
  transform: rotate(90deg);
}

.name {
  display: flex;
  flex: 1;
  gap: 6px;
  align-items: center;
  min-width: 0;
  text-align: left;
}

.name svg {
  flex: none;
  color: var(--faint);
}

.name span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.more {
  padding-left: 20px;
  color: var(--faint);
}

.more:hover {
  color: var(--text);
}

.object {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 38px;
  padding: 4px 12px;
  border-bottom: 1px solid var(--line);
  font-weight: 620;
}

.object > svg {
  flex: none;
  color: var(--info);
}

.object small {
  flex: none;
  color: var(--faint);
  font-size: 12px;
  font-weight: 400;
}

.switch {
  display: grid;
  flex: none;
  place-items: center;
  width: 14px;
  height: 14px;
  border: 1px solid var(--line-strong);
  background: var(--bg-sunken);
}

.message {
  padding: 8px 12px 10px;
  color: var(--faint);
  font-size: 12.5px;
  line-height: 1.5;
}

.message button {
  color: var(--text);
  text-decoration: underline;
}

@media (pointer: coarse) {
  .objects li {
    height: 36px;
    contain-intrinsic-height: 36px;
  }

  .arrow {
    width: 32px;
  }
}
</style>
