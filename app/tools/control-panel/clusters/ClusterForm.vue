<script setup lang="ts">
import { computed, reactive } from 'vue'
import { nameOf, useServers } from '../../server/servers'
import { ask } from '../ask'
import { go, hashOf, place } from '../route'
import Modal from '../ui/Modal.vue'
import { addCluster, removeCluster, serversOf, type Cluster } from './clusters'

/** Makes a cluster, or changes the one it gets. */
const { cluster } = defineProps<{ cluster?: Cluster }>()
const emit = defineEmits<{ close: [] }>()

// The demo server is a new one each time.
const servers = computed(() => useServers().list.filter((x) => !x.isDemo))
const form = reactive({
  name: cluster?.name ?? '',
  servers: (cluster ? serversOf(cluster) : servers.value).map((x) => x.saved.Id),
  main: cluster?.main ?? '',
})
const picked = computed(() => servers.value.filter((x) => form.servers.includes(x.saved.Id)))
const mains = computed(() => picked.value.filter((x) => x.saved.Bridge))
const main = computed({
  get: () => (mains.value.find((x) => x.saved.Id === form.main) ?? mains.value[0])?.saved.Id ?? '',
  set: (id) => (form.main = id),
})
const isReady = computed(() => form.name.trim() !== '' && picked.value.length > 1)

function save() {
  if (!isReady.value) return
  const saved = { name: form.name.trim(), servers: picked.value.map((x) => x.saved.Id), main: main.value }
  if (cluster) Object.assign(cluster, saved)
  else location.hash = hashOf('cluster', addCluster(saved.name, saved.servers, saved.main))
  emit('close')
}

async function remove() {
  if (!cluster) return
  const answer = await ask({ title: `Delete ${cluster.name}?`, text: 'Its servers stay in your list, and nothing changes on them.', confirm: 'Delete', isDangerous: true })
  if (answer === null) return
  emit('close')
  if (place.section === cluster.id) go([])
  removeCluster(cluster)
}
</script>

<template>
  <Modal :title="cluster ? 'Edit cluster' : 'New cluster'" @close="emit('close')">
    <form @submit.prevent="save">
      <p v-if="!cluster" class="small-text">Look after several servers together: their console and chat side by side, and the same plugins, configs, files and permissions on all of them.</p>
      <label class="labeled">Name<input v-model="form.name" class="field" required maxlength="60" placeholder="My servers" autocomplete="off" autofocus /></label>
      <fieldset>
        <legend>Servers</legend>
        <label v-for="entry in servers" :key="entry.key" class="check">
          <input v-model="form.servers" type="checkbox" :value="entry.saved.Id" />
          <span>{{ nameOf(entry) }} <span v-if="!entry.saved.Bridge" class="tag" title="WebRCON has no way to read files and permissions">Dashboard only</span></span>
        </label>
        <p v-if="picked.length < 2" class="small-text">Pick at least two.</p>
      </fieldset>
      <label v-if="mains.length" class="labeled">
        Main server
        <select v-model="main" class="field">
          <option v-for="entry in mains" :key="entry.key" :value="entry.saved.Id">{{ nameOf(entry) }}</option>
        </select>
        <span class="small-text">The others are made like this one when you sync them.</span>
      </label>
      <div class="buttons">
        <button v-if="cluster" type="button" class="button quiet remove" @click="remove">Delete cluster</button>
        <button type="submit" class="button primary" :disabled="!isReady">{{ cluster ? 'Save' : 'Create' }}</button>
      </div>
    </form>
  </Modal>
</template>

<style scoped>
form {
  display: grid;
  gap: 12px;
}

fieldset {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  margin-bottom: 4px;
  font-size: 12.5px;
  font-weight: 540;
}

.labeled .small-text {
  font-weight: 400;
}

.buttons {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.remove {
  margin-right: auto;
}
</style>
