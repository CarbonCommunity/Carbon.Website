<script setup lang="ts">
import { ChevronRight, CornerLeftUp, Folder, Plus, X } from '@lucide/vue'
import { computed, ref, shallowRef, watch } from 'vue'
import { listFiles, type FileEntry } from '../../server/files'
import { nameOf } from '../../server/servers'
import { lookOf } from '../files/icons'
import { folderOfPath } from '../files/store'
import { sessionOf } from '../session'
import { messageOf } from '../toasts'
import Modal from '../ui/Modal.vue'
import Notice from '../ui/Notice.vue'
import { mainOf, type Cluster } from './clusters'
import { isReady } from './readiness'
import { placesOf, toReal, toShared, type Places } from './shared-paths'

/** Which files and folders the cluster keeps the same, picked from its main server. */
const { cluster } = defineProps<{ cluster: Cluster }>()
const emit = defineEmits<{ close: [] }>()

const main = computed(() => mainOf(cluster))
const canLook = computed(() => !!main.value && isReady(main.value, ['files_view']))
const places = shallowRef<Places | null>(null)
const folder = ref('')
const entries = shallowRef<FileEntry[] | null>(null)
const problem = ref('')

const paths = computed(() => cluster.paths.map((shared) => ({ shared, name: (places.value && toReal(places.value, shared)) ?? shared })))
/** It or a folder around it is picked. */
const isPicked = (path: string) => paths.value.some((x) => path === x.name || path.startsWith(`${x.name}/`))

function add(path: string) {
  // Folders that are in it come along anyway.
  const inside = paths.value.filter((x) => x.name.startsWith(`${path}/`)).map((x) => x.shared)
  cluster.paths = [...cluster.paths.filter((x) => !inside.includes(x)), toShared(places.value!, path)]
}
const remove = (shared: string) => (cluster.paths = cluster.paths.filter((x) => x !== shared))

watch(
  [folder, canLook],
  async ([path, isAble]) => {
    entries.value = null
    problem.value = ''
    if (!isAble) return
    try {
      places.value = await placesOf(main.value!)
      const { entries: found } = await listFiles(sessionOf(main.value!)!.link, path)
      if (path !== folder.value) return
      entries.value = found.filter((x) => x.kind === 'folder' || x.kind === 'text').sort((a, b) => Number(b.kind === 'folder') - Number(a.kind === 'folder') || a.name.localeCompare(b.name))
    } catch (error) {
      problem.value = messageOf(error)
    }
  },
  { immediate: true }
)
</script>

<template>
  <Modal title="Files to keep the same" @close="emit('close')">
    <ul v-if="paths.length" class="picked" aria-label="Picked">
      <li v-for="path in paths" :key="path.shared"><span>{{ path.name }}</span><button type="button" :aria-label="`Remove ${path.name}`" @click="remove(path.shared)"><X :size="15" /></button></li>
    </ul>
    <p v-else class="small-text">Nothing is picked yet.</p>

    <Notice v-if="!canLook" title="Connect the main server" text="Files are picked from it." />
    <template v-else>
      <div class="where">
        <button type="button" class="button small quiet" :disabled="!folder" aria-label="Up" @click="folder = folderOfPath(folder)"><CornerLeftUp :size="15" /></button>
        <span class="ellipsis">{{ folder || nameOf(main!) }}</span>
        <button v-if="folder && places" type="button" class="button small" :disabled="isPicked(folder)" @click="add(folder)"><Plus :size="14" /> This folder</button>
      </div>
      <div class="files">
        <Notice v-if="problem" title="This folder can’t be shown" :text="problem" />
        <Notice v-else-if="!entries" title="Loading" is-loading />
        <p v-else-if="!entries.length" class="nothing small-text">Nothing in here can be copied.</p>
        <div v-for="file in entries ?? []" :key="file.path" class="file">
          <button v-if="file.kind === 'folder'" type="button" class="open" @click="folder = file.path"><Folder :size="16" />{{ file.name }}<ChevronRight :size="14" /></button>
          <span v-else class="open"><component :is="lookOf(file).icon" :size="16" :color="lookOf(file).color" />{{ file.name }}</span>
          <button type="button" class="button small quiet" :disabled="isPicked(file.path)" :aria-label="`Add ${file.name}`" @click="add(file.path)">{{ isPicked(file.path) ? 'Added' : 'Add' }}</button>
        </div>
      </div>
    </template>
    <button type="button" class="button primary done" @click="emit('close')">Done</button>
  </Modal>
</template>

<style scoped>
.picked {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.picked li {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 2px 2px 8px;
  border: 1px solid var(--line-strong);
  background: var(--raised) var(--gloss);
  overflow-wrap: anywhere;
}

.picked button {
  display: grid;
  place-items: center;
  width: 24px;
  height: 22px;
  color: var(--faint);
}

.picked button:hover {
  color: var(--text);
}

.where {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  margin-top: 10px;
}

.where span {
  flex: 1;
  font-weight: 580;
}

.files {
  height: min(340px, 45dvh);
  overflow-y: auto;
  border: 1px solid var(--line);
  background: var(--bg-sunken);
}

.file {
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--line);
}

.file:hover {
  background: var(--surface);
}

.open {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 30px;
  padding: 2px 10px;
  text-align: left;
  overflow-wrap: anywhere;
}

.open svg {
  flex: none;
}

button.open svg:first-child {
  color: var(--ember);
}

button.open svg:last-child {
  color: var(--faint);
}

.nothing {
  padding: 12px;
}

.done {
  display: flex;
  margin: 12px 0 0 auto;
}

@media (pointer: coarse) {
  .open {
    min-height: 44px;
  }

  .picked button {
    width: 36px;
    height: 34px;
  }
}
</style>
