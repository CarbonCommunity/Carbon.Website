<script setup lang="ts">
import { Users } from '@lucide/vue'
import { computed } from 'vue'
import { serversOf, type Cluster } from '../clusters'
import SendToAll from './SendToAll.vue'
import ServerTile from './ServerTile.vue'
import { view, type FeedKind } from './feed'

/** Every server of the cluster side by side: who is on it, and its console and chat as they happen. */
const { cluster } = defineProps<{ cluster: Cluster }>()

const KINDS: { id: FeedKind; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'console', label: 'Console' },
  { id: 'chat', label: 'Chat' },
]
const servers = computed(() => serversOf(cluster))
</script>

<template>
  <div class="dashboard">
    <SendToAll :servers="servers" />
    <div class="toolbar">
      <div class="segments" role="group" aria-label="What to show">
        <button v-for="{ id, label } in KINDS" :key="id" type="button" :aria-pressed="view.kind === id" @click="view.kind = id">{{ label }}</button>
      </div>
      <input v-model="view.search" type="search" class="field" placeholder="Find on all servers" aria-label="Find on all servers" />
      <button type="button" class="button small quiet end" aria-label="Players" :aria-pressed="view.hasPlayers" @click="view.hasPlayers = !view.hasPlayers"><Users :size="15" /><span class="extra-words">Players</span></button>
    </div>
    <div class="tiles">
      <ServerTile v-for="entry in servers" :key="entry.key" :entry="entry" />
    </div>
  </div>
</template>

<style scoped>
.dashboard {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr);
  height: 100%;
}

.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(400px, 100%), 1fr));
  grid-auto-rows: minmax(280px, 1fr);
  gap: 8px;
  padding: 8px;
  overflow-y: auto;
}

[aria-pressed='true'].quiet {
  color: var(--text);
}

[aria-pressed='true'].quiet svg {
  color: var(--ember);
}
</style>
