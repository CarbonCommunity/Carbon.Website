<script setup lang="ts">
import { Clock, Search, Star } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { Thumbnails } from '../../../asset-explorer/thumbnails'
import { favourites, recent, toggleFavourite } from '../../../map-editor/model/favourites'
import { isUseful, KINDS, keepKind, keptKind } from '../../../map-editor/model/kinds'
import { itemNames, searchNamed } from '../../../map-editor/model/prefabs'
import { dragCard } from '../../../map-editor/ui/drag-card'
import PrefabGrid from '../../../map-editor/ui/PrefabGrid.vue'
import type { AssetClient } from '../../../rust-files/client'
import type { EntityEditor } from './entity-editor'

/** Everything the server can spawn, with the pictures and the marked ones of the Map Editor. */
const props = defineProps<{ editor: EntityEditor; /** Null until Rust's folder is open: then there are pictures. */ client: AssetClient | null }>()
const { inHand, prefabs } = props.editor

const tab = ref<'all' | 'favourites' | 'recent'>('all')
const query = ref('')
const useful = computed(() => (prefabs.value ?? []).filter(isUseful))
/** Those that a server can't spawn anything of aren't there. */
const kinds = computed(() => KINDS.map((x, i) => ({ ...x, i })).filter((x) => useful.value.some(x.has)))
const kind = ref(keptKind())
/** Until somebody picks a kind, a search goes through all of them. */
let isOwnKind = false
const known = computed(() => new Set(prefabs.value))
const listed = computed(() => {
  if (tab.value === 'favourites') return favourites.value.filter((x) => known.value.has(x))
  if (tab.value === 'recent') return recent.value.filter((x) => known.value.has(x))
  const all = useful.value.filter((kinds.value.find((x) => x.i === kind.value) ?? KINDS[0]).has)
  // What players know by its name comes first.
  return [...all.filter((x) => itemNames.value[x]), ...all.filter((x) => !itemNames.value[x])]
})
const found = computed(() => searchNamed(listed.value, query.value))
const chosen = computed(() => new Set(inHand.value ? [inHand.value] : []))
const marked = computed(() => new Set(favourites.value))
watch(query, (value, before) => value && !before && !isOwnKind && (kind.value = 0))

function pickKind(index: number) {
  tab.value = 'all'
  kind.value = index
  isOwnKind = true
  keepKind(index)
}

function choose(path: string) {
  inHand.value = inHand.value === path ? '' : path
}

/** Dragged onto the map it is spawned once, and then selected. */
function grab(path: string, event: PointerEvent) {
  const { editor } = props
  const before = inHand.value
  dragCard(event, {
    onStart: () => (inHand.value = path),
    onOver: (to) => editor.dragOver(to),
    onEnd: (at) => {
      if (at) editor.drop(at)
      editor.dragOver(null)
      inHand.value = at ? '' : before
    },
  })
}

const thumbnails = shallowRef<Thumbnails | null>(null)
watch(() => props.client, (client) => {
  thumbnails.value?.dispose()
  thumbnails.value = client && new Thumbnails(client)
}, { immediate: true })
onBeforeUnmount(() => thumbnails.value?.dispose())
</script>

<template>
  <div class="spawn">
    <div class="bar">
      <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search entities" aria-label="Search entities" /></div>
      <nav aria-label="Kinds of entities">
        <button v-for="x in kinds" :key="x.id" type="button" class="kind" :aria-pressed="tab === 'all' && kind === x.i" @click="pickKind(x.i)">{{ x.name }}</button>
        <select class="field kinds" :class="{ on: tab === 'all' }" aria-label="Kind" :value="tab === 'all' ? kind : -1" @change="pickKind(Number(($event.target as HTMLSelectElement).value))"><option v-if="tab !== 'all'" :value="-1" disabled>Pick a kind</option><option v-for="x in kinds" :key="x.id" :value="x.i">{{ x.name }}</option></select>
        <span class="line" />
        <button type="button" :aria-pressed="tab === 'favourites'" title="Point at an entity and click its star to keep it here" @click="tab = 'favourites'"><Star :size="13" /><span>Favourites</span></button>
        <button type="button" :aria-pressed="tab === 'recent'" title="What you spawned last" @click="tab = 'recent'"><Clock class="small" :size="13" /><span>Used last</span></button>
      </nav>
      <small v-if="prefabs" class="count">{{ found.length.toLocaleString('en-US') }}</small>
    </div>
    <div v-if="!prefabs" class="empty"><p>Asking the server what it can spawn</p></div>
    <PrefabGrid v-else-if="found.length" :paths="found" :chosen="chosen" :marked="marked" :thumbnails="thumbnails" @choose="choose" @mark="toggleFavourite" @grab="grab" />
    <div v-else-if="tab !== 'all' && !query" class="empty"><p>{{ tab === 'recent' ? 'What you spawn shows up here.' : 'Point at an entity and click its star. Those you mark are kept here, for every server.' }}</p></div>
    <div v-else class="empty"><p>No entity here has that in its name or path.</p><button type="button" class="button small" @click="(query = tab === 'all' ? '' : query), pickKind(0)">{{ tab === 'all' ? 'Show all' : 'Search all entities' }}</button></div>
  </div>
</template>

<style scoped>
.spawn {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  container-type: inline-size;
}

.bar {
  display: flex;
  flex: none;
  align-items: center;
  height: 36px;
  /* Room for the buttons of the drawer. */
  padding: 0 var(--dots, 5px) 0 6px;
}

.search {
  position: relative;
  flex: none;
  width: 210px;
  margin-right: 8px;
}

.search svg {
  position: absolute;
  top: 6px;
  left: 8px;
  color: var(--faint);
}

.search input.field.field.field,
.kinds.field.field.field {
  height: 26px;
  min-height: 26px;
}

.search input.field.field.field {
  padding-left: 28px;
}

nav {
  display: flex;
  align-items: center;
  gap: 1px;
  min-width: 0;
}

nav button {
  display: flex;
  flex: none;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  color: var(--muted);
  font-weight: 540;
  white-space: nowrap;
}

nav button:hover {
  background: var(--hover);
  color: var(--text);
}

nav button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.line {
  flex: none;
  width: 1px;
  height: 16px;
  margin: 0 6px;
  background: var(--line-strong);
}

nav .small,
.kinds.field.field.field {
  display: none;
}

.count {
  min-width: 48px;
  margin-left: auto;
  padding: 0 8px;
  color: var(--faint);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

/* The kinds that don't fit next to each other become a list to pick from. */
@container (max-width: 1240px) {
  .kind {
    display: none;
  }

  .kinds.field.field.field {
    display: block;
    width: 150px;
    font-weight: 540;
  }

  .kinds.on.field.field.field {
    background-color: var(--picked);
    color: #fff;
  }
}

/* As a panel at the side it needs a second row. */
@container (max-width: 600px) {
  .bar {
    flex-wrap: wrap;
    height: auto;
    padding-bottom: 5px;
  }

  .search {
    flex: 1;
    width: auto;
    min-width: 90px;
    margin: 5px 4px 4px 0;
  }

  nav {
    order: 1;
    width: 100%;
  }

  .kinds.field.field.field {
    flex: 1;
    width: 0;
  }
}

.empty {
  display: grid;
  gap: 9px;
  justify-items: center;
  max-width: 330px;
  margin: auto;
  padding: 12px;
  color: var(--muted);
  text-align: center;
}
</style>
