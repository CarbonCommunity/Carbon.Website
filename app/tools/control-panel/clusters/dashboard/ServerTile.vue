<script setup lang="ts">
import { computed } from 'vue'
import { isSlow, nameOf, stateOf, useServers, type ServerEntry } from '../../../server/servers'
import { number } from '../../format'
import { hashOf, slugOf } from '../../route'
import { sessionOf } from '../../session'
import { factsOf } from '../../server-text'
import TileBody from './TileBody.vue'

/** One server on the dashboard. */
const { entry } = defineProps<{ entry: ServerEntry }>()
const { list, connect, disconnect } = useServers()

const state = computed(() => stateOf(entry))
const session = computed(() => sessionOf(entry))
const info = computed(() => (session.value?.isBooting ? null : session.value?.data.info))
/** Known lines stay on screen while the connection comes back. */
const isShown = computed(() => ['online', 'reconnecting'].includes(state.value.status) && !!session.value?.data.permissions)
const slug = computed(() => slugOf(entry, list))

const status = computed(() => {
  if (isSlow(entry)) return { text: 'Slow connectivity', kind: 'warn' }
  switch (state.value.status) {
    case 'online':
      return session.value?.isBooting ? { text: 'Starting', kind: 'warn' } : { text: 'Online', kind: 'good' }
    case 'connecting':
      return { text: 'Connecting', kind: 'warn' }
    case 'reconnecting':
      return { text: 'Reconnecting', kind: 'warn' }
    case 'signin':
      return { text: 'Not signed in', kind: 'warn' }
    case 'failed':
      return { text: 'Couldn’t connect', kind: 'bad' }
    default:
      return { text: 'Not connected', kind: '' }
  }
})
</script>

<template>
  <section :class="status.kind" :aria-label="nameOf(entry)">
    <header>
      <a class="ellipsis" :href="hashOf(slug)" target="_self" :title="nameOf(entry)">{{ nameOf(entry) }}</a>
      <p v-if="isShown && info" class="numbers">
        <span><b>{{ number(info.players) }}</b> / {{ number(info.maxPlayers) }}</span>
        <span><b>{{ Math.round(info.framerate) }}</b> FPS</span>
      </p>
      <span class="tag" :class="status.kind">{{ status.text }}</span>
    </header>
    <TileBody v-if="isShown && session" :entry="entry" :session="session" />
    <div v-else class="off">
      <p>{{ state.status === 'failed' ? state.reason : session?.data.problem || factsOf(entry) }}</p>
      <a v-if="state.status === 'signin'" class="button small" :href="hashOf(slug)" target="_self">Sign in</a>
      <button v-else-if="state.status === 'connecting'" type="button" class="button small quiet" @click="disconnect(entry)">Cancel</button>
      <button v-else-if="state.status === 'online' && session?.data.problem" type="button" class="button small" @click="session.start()">Try again</button>
      <button v-else-if="state.status !== 'online'" type="button" class="button small" @click="connect(entry)">{{ state.status === 'failed' ? 'Try again' : 'Connect' }}</button>
    </div>
  </section>
</template>

<style scoped>
section {
  --status: var(--line-strong);

  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: inset 0 2px var(--status);
}

section.good {
  --status: var(--good);
}

section.warn {
  --status: var(--warn);
}

section.bad {
  --status: var(--bad);
}

header {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 34px;
  padding: 4px 8px 3px 10px;
  border-bottom: 1px solid var(--line);
  background: var(--sheen);
}

a:not(.button) {
  flex: 1;
  min-width: 0;
  font-weight: 620;
}

a:not(.button):hover {
  text-decoration: underline;
  text-decoration-color: var(--ember);
  text-underline-offset: 3px;
}

.numbers {
  display: flex;
  gap: 10px;
  color: var(--muted);
  font-size: 12.5px;
  white-space: nowrap;
}

b {
  color: var(--text);
}

.tag {
  flex: none;
}

.off {
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 10px;
  padding: 16px;
  color: var(--muted);
  text-align: center;
  overflow-wrap: anywhere;
  text-wrap: pretty;
}
</style>
