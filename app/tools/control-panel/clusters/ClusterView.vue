<script setup lang="ts">
import { ChevronLeft, FolderTree, KeyRound, LayoutDashboard, Package, Pencil, SlidersHorizontal } from '@lucide/vue'
import { computed, ref, type Component } from 'vue'
import { lazy } from '../../../lib/lazy'
import { isOnline, stateOf, useServers } from '../../server/servers'
import { isPhone } from '../phone'
import { hashOf, place } from '../route'
import Notice from '../ui/Notice.vue'
import ClusterForm from './ClusterForm.vue'
import { serversOf, type Cluster } from './clusters'
import type { FileKind } from './file-sync'

/** Several servers on one page: what happens on them, and keeping them the same. */
const { cluster } = defineProps<{ cluster: Cluster }>()
const { connect } = useServers()

const TABS: { id: string; label: string; icon: Component; view: Component; props?: { kind: FileKind } }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, view: lazy(() => import('./dashboard/ClusterDashboard.vue')) },
  { id: 'plugins', label: 'Plugins', icon: Package, view: lazy(() => import('./FilesTab.vue')), props: { kind: 'plugins' } },
  { id: 'configs', label: 'Configs', icon: SlidersHorizontal, view: lazy(() => import('./FilesTab.vue')), props: { kind: 'configs' } },
  { id: 'files', label: 'Files', icon: FolderTree, view: lazy(() => import('./FilesTab.vue')), props: { kind: 'files' } },
  { id: 'permissions', label: 'Permissions', icon: KeyRound, view: lazy(() => import('./PermissionsTab.vue')) },
]

const isEditing = ref(false)
const tab = computed(() => TABS.find((x) => x.id === place.detail) ?? TABS[0])
const servers = computed(() => serversOf(cluster))
const online = computed(() => servers.value.filter(isOnline))
const waiting = computed(() => servers.value.filter((x) => ['idle', 'failed'].includes(stateOf(x).status)))
</script>

<template>
  <div class="cluster">
    <header>
      <a class="back" :href="hashOf()" target="_self" aria-label="Servers"><ChevronLeft :size="isPhone ? 24 : 16" /><template v-if="!isPhone"> Servers</template></a>
      <h1 class="ellipsis" :title="cluster.name">{{ cluster.name }}</h1>
      <span class="tag" :class="{ good: servers.length > 0 && online.length === servers.length }">{{ online.length }} of {{ servers.length }} online</span>
      <button v-if="waiting.length" type="button" class="button small" @click="waiting.forEach(connect)">{{ waiting.length === servers.length ? 'Connect' : 'Connect the rest' }}</button>
      <button type="button" class="button small quiet edit" @click="isEditing = true"><Pencil :size="14" /> Edit</button>
    </header>
    <nav aria-label="Cluster">
      <a v-for="x in TABS" :key="x.id" :href="hashOf('cluster', cluster.id, x.id)" target="_self" :aria-current="x === tab ? 'page' : undefined"><component :is="x.icon" :size="isPhone ? 20 : 17" />{{ x.label }}</a>
    </nav>
    <main>
      <Notice v-if="servers.length === 0" title="Its servers aren’t in the list anymore" text="Add others to this cluster, or delete it.">
        <button type="button" class="button" @click="isEditing = true">Edit cluster</button>
      </Notice>
      <component :is="tab.view" v-else :key="tab.id" :cluster="cluster" v-bind="tab.props" />
    </main>
    <ClusterForm v-if="isEditing" :cluster="cluster" @close="isEditing = false" />
  </div>
</template>

<style scoped>
.cluster {
  display: grid;
  grid-template: auto minmax(0, 1fr) / 158px minmax(0, 1fr);
  height: 100%;
}

header {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 6px 8px 6px 12px;
  border-bottom: 1px solid var(--line);
}

.back {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-right: 4px;
  color: var(--muted);
}

.back:hover {
  color: var(--text);
}

h1 {
  font-size: 14.5px;
}

.tag {
  flex: none;
}

.edit {
  margin-left: auto;
}

header .button {
  flex: none;
}

nav {
  padding: 8px 6px;
  overflow-y: auto;
  border-right: 1px solid var(--line);
}

nav a {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  padding: 4px 8px;
  color: var(--muted);
  font-weight: 520;
  line-height: 1.3;
}

nav svg {
  flex: none;
}

nav a:hover {
  color: var(--text);
}

nav a[aria-current] {
  background: var(--raised);
  color: var(--text);
}

nav a[aria-current] svg {
  color: var(--ember);
}

main {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* The pages in a bar at the bottom, like those of a server. */
@media (max-width: 800px) {
  .cluster {
    grid-template: auto minmax(0, 1fr) auto / minmax(0, 1fr);
  }

  header {
    padding: 0 4px 0 0;
  }

  .back {
    justify-content: center;
    width: 44px;
    height: 44px;
    margin: 0;
  }

  nav {
    grid-row: 3;
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    padding: 0 0 env(safe-area-inset-bottom);
    border-top: 1px solid var(--line);
    border-right: 0;
  }

  nav a {
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    height: 56px;
    padding: 0;
    font-size: 12px;
  }

  nav a[aria-current] {
    background: none;
    box-shadow: inset 0 2px var(--ember);
  }
}

/* The keyboard leaves no room for it. */
:global(.panel.typing > .cluster > nav) {
  display: none;
}
</style>
