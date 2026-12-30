<script setup lang="ts">
import { computed } from 'vue'
import { nameOf } from '../../server/servers'
import { mainOf, serversOf, type Cluster } from './clusters'

/** The server the others are made like. */
const { cluster } = defineProps<{ cluster: Cluster }>()
const able = computed(() => serversOf(cluster).filter((x) => x.saved.Bridge))
const main = computed({ get: () => mainOf(cluster)?.saved.Id ?? '', set: (id) => (cluster.main = id) })
</script>

<template>
  <label>
    Copy from
    <select v-model="main" class="field">
      <option v-for="entry in able" :key="entry.key" :value="entry.saved.Id">{{ nameOf(entry) }}</option>
    </select>
  </label>
</template>

<style scoped>
label {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  white-space: nowrap;
}

.field.field {
  flex: 0 1 auto;
  width: auto;
  min-width: 0;
  max-width: 220px;
}

@media (max-width: 800px) {
  label {
    flex: 1 1 100%;
  }

  .field.field {
    flex: 1;
    max-width: none;
  }
}
</style>
