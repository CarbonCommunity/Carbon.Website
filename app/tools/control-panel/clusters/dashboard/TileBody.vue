<script setup lang="ts">
import { computed } from 'vue'
import { useServers, type ServerEntry } from '../../../server/servers'
import { providePanel, usePoll } from '../../panel'
import { hashOf, slugOf } from '../../route'
import type { Session } from '../../session'
import TileFeed from './TileFeed.vue'
import TileInput from './TileInput.vue'
import { view } from './feed'

/** What is in the tile of a server that is connected. */
const { entry, session } = defineProps<{ entry: ServerEntry; session: Session }>()

providePanel(entry, session, computed(() => ''))

const { list } = useServers()
const canSeePlayers = computed(() => session.can('players_view'))
const players = computed(() => session.data.players?.online ?? [])

usePoll(async () => {
  if (session.link.state.value.status !== 'online') return
  await session.refreshInfo()
  if (canSeePlayers.value && !session.isBooting) await session.refreshPlayers()
}, 10_000)
</script>

<template>
  <div class="body" :class="{ wide: !view.hasPlayers || !canSeePlayers }">
    <ul v-if="view.hasPlayers && canSeePlayers" aria-label="Players">
      <li v-for="player in players" :key="player.steamId"><a class="ellipsis" :href="hashOf(slugOf(entry, list), 'players', player.steamId)" target="_self" :title="player.name">{{ player.name }}</a></li>
      <li v-if="session.data.players && !players.length" class="nobody">Nobody online</li>
    </ul>
    <TileFeed />
    <TileInput />
  </div>
</template>

<style scoped>
.body {
  display: grid;
  grid-template: minmax(0, 1fr) auto / clamp(90px, 26%, 150px) minmax(0, 1fr);
  min-height: 0;
}

.body.wide {
  grid-template-columns: minmax(0, 1fr);
}

ul {
  margin: 0;
  padding: 5px 0;
  overflow-y: auto;
  border-right: 1px solid var(--line);
  list-style: none;
}

a {
  display: block;
  padding: 1px 6px 1px 10px;
  color: var(--muted);
  font-size: 12.5px;
}

a:hover {
  background: var(--raised);
  color: var(--text);
}

a:focus-visible {
  outline-offset: -2px;
}

.nobody {
  padding: 1px 10px;
  color: var(--faint);
  font-size: 12.5px;
}
</style>
