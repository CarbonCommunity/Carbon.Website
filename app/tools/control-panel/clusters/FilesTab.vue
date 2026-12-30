<script setup lang="ts">
import { Check, FolderPlus } from '@lucide/vue'
import { computed, ref, shallowRef } from 'vue'
import { nameOf, type ServerEntry } from '../../server/servers'
import { ask } from '../ask'
import { bytes, number, plural } from '../format'
import FileCompare from './FileCompare.vue'
import PathPicker from './PathPicker.vue'
import SyncPage from './SyncPage.vue'
import { serversOf, type Cluster } from './clusters'
import { fileSyncOf, type FileKind, type FileRow } from './file-sync'
import { isWrittenByServer } from './shared-paths'

/** Plugins, configs or picked files of a cluster. */
const { cluster, kind } = defineProps<{ cluster: Cluster; kind: FileKind }>()
const sync = fileSyncOf(cluster, kind)
const { reloads } = sync

const WORDS = {
  plugins: { heading: 'Plugin', title: 'No plugins', text: 'None of these servers has a plugin.' },
  configs: { heading: 'Config', title: 'No configs', text: 'None of these servers has a config of a plugin.' },
  files: { heading: 'File', title: 'No files', text: 'Pick the files and folders that should be the same everywhere.' },
}
const words = WORDS[kind]
const label = (count: number) => {
  if (!count) return 'Sync'
  if (kind === 'plugins') return `Sync ${plural(count, 'plugin')}`
  return kind === 'configs' ? `Sync ${plural(count, 'config')}` : `Sync ${plural(count, 'file')}`
}

const isPicking = ref(false)
const comparing = shallowRef<{ row: FileRow; entry: ServerEntry } | null>(null)

const STATES = { same: 'Same', different: 'Different', missing: 'Missing', extra: 'Extra', none: 'Not there', unreadable: 'Can’t be read' }
const fileOn = (row: FileRow, entry: ServerEntry) => row.on.get(entry.saved.Id)

const notes = computed(() => {
  const about = (servers: Iterable<string>) => [...servers].map((id) => serversOf(cluster).find((x) => x.saved.Id === id)).filter((x) => x !== undefined).map(nameOf).join(', ')
  const lines: string[] = []
  if (sync.cut.size) lines.push(`Too many files to compare all of them: ${about(sync.cut)}.`)
  if (kind === 'files' && sync.skipped.size) lines.push(`Pictures, programs and other files without text aren’t compared: ${about(sync.skipped.keys())}.`)
  return lines
})

async function start(rows: FileRow[]) {
  const main = nameOf(sync.main.value!)
  const targets = new Set(rows.flatMap(sync.targetsOf)).size
  const gone = rows.filter(sync.isExtra)
  const text: string[] = []
  if (gone.length < rows.length) text.push(targets === 1 ? `One server will get the files as they are on ${main}. What it has now is replaced.` : `${number(targets)} servers will get the files as they are on ${main}. What they have now is replaced.`)
  if (gone.length) text.push(`${main} doesn’t have these, so they are deleted from the others: ${gone.map((x) => x.name).join(', ')}.`)
  if (rows.some((x) => isWrittenByServer(x.id))) text.push('Some of these are only read when the server or a plugin starts, and can be written over until then. Restart afterwards.')
  const answer = await ask({ title: `${label(rows.length)}?`, text: text.join(' '), confirm: 'Sync', isDangerous: gone.length > 0 })
  if (answer !== null) await sync.sync(rows)
}
</script>

<template>
  <SyncPage :sync="sync" :heading="words.heading" :label-of="label" :empty-title="words.title" :empty-text="words.text" @sync="start">
    <template #tools>
      <label v-if="kind === 'configs'" class="check" title="A plugin only reads its config when it loads"><input v-model="reloads" type="checkbox" /> Reload their plugins</label>
      <button v-if="kind === 'files'" type="button" class="button small" @click="isPicking = true"><FolderPlus :size="15" /> Pick files</button>
    </template>
    <template v-if="kind === 'files'" #empty><button type="button" class="button primary" @click="isPicking = true">Pick files</button></template>
    <template #name="{ row }"><span v-if="row.folder" class="folder">{{ row.folder }}/</span>{{ row.name }}</template>
    <template #cell="{ row, entry }">
      <span v-if="entry === sync.main.value" class="from">{{ fileOn(row, entry) ? fileOn(row, entry)!.version || bytes(fileOn(row, entry)!.size) : STATES.none }}</span>
      <button v-else-if="sync.stateOf(row, entry) === 'different'" type="button" class="state different" title="Look at the difference" @click="comparing = { row, entry }">{{ STATES.different }}<small v-if="fileOn(row, entry)!.version">{{ fileOn(row, entry)!.version }}</small></button>
      <span v-else class="state" :class="sync.stateOf(row, entry)" :title="fileOn(row, entry)?.problem || undefined"><Check v-if="sync.stateOf(row, entry) === 'same'" :size="13" aria-hidden="true" />{{ STATES[sync.stateOf(row, entry)] }}<small v-if="sync.stateOf(row, entry) === 'extra' && fileOn(row, entry)!.version">{{ fileOn(row, entry)!.version }}</small></span>
    </template>
    <template #notes><p v-for="note in notes" :key="note">{{ note }}</p></template>
  </SyncPage>
  <PathPicker v-if="isPicking" :cluster="cluster" @close="(isPicking = false), sync.compare()" />
  <FileCompare v-if="comparing" :sync="sync" :row="comparing.row" :entry="comparing.entry" @close="comparing = null" />
</template>

<style scoped>
.folder {
  color: var(--faint);
}

.from {
  color: var(--muted);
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

small {
  color: var(--faint);
  font-size: 12px;
}

.same,
.none,
.unreadable {
  color: var(--faint);
}

.different {
  color: var(--warn);
  text-decoration: underline dotted;
  text-underline-offset: 3px;
}

.different:hover {
  color: var(--text);
}

.missing {
  color: var(--bad);
}

.extra {
  color: var(--ember);
}
</style>
