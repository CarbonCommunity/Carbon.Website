<script setup lang="ts">
import { ExternalLink } from '@lucide/vue'
import { computed, watch } from 'vue'
import type { Looting } from '../../server/calls'
import { titleOf } from '../entities/kinds'
import { number } from '../format'
import { loadItems, nameOfItem } from '../items'
import { usePanel } from '../panel'
import ItemSlots from './ItemSlots.vue'
import type { Drag } from './use-drag'
import type { InventoryState } from './use-inventory'

/** What the player has open: a box, a corpse, another player. As in the game, on the right. */
const props = defineProps<{ inventory: InventoryState; drag: Drag; looting: Looting }>()
const { isFull } = props.inventory
const { can, open } = usePanel()

const isPlayer = computed(() => props.looting.shortName === 'player')
const isOfSomeone = computed(() => props.looting.steamId !== '0' && !!props.looting.title)
/** Older servers only say which window of the game it opens, and most things share one. */
const kind = computed(() => (/^(generic|$)/.test(props.looting.shortName) ? 'Container' : titleOf(props.looting.shortName)))
const title = computed(() => {
  const { item, title } = props.looting
  if (isOfSomeone.value) return title
  return item ? nameOfItem(item) : kind.value
})
const note = computed(() => (isPlayer.value ? 'Another player' : isOfSomeone.value ? kind.value : ''))
watch(() => props.looting.item, (item) => item && loadItems(), { immediate: true })

const NAMES = { main: 'Inventory', wear: 'Clothing', belt: 'Belt' }
const containers = computed(() =>
  props.looting.containers.map((x, i) => {
    const columns = x.kind === 'wear' ? Math.max(6, Math.min(8, x.capacity)) : 6
    return { ...x, name: `loot${i}` as const, columns, rows: Math.ceil(x.capacity / columns) }
  })
)
const isMany = computed(() => containers.value.length > 1)
const used = computed(() => containers.value.reduce((sum, x) => sum + x.items.length, 0))
const slots = computed(() => containers.value.reduce((sum, x) => sum + x.capacity, 0))

const canOpen = computed(() => props.looting.netId !== '0' && can(isPlayer.value ? 'players_view' : 'entities_view'))
const show = () => (isPlayer.value ? open('players', props.looting.steamId) : open('entities', props.looting.netId))
</script>

<template>
  <section class="loot" aria-label="What they have open" :style="{ '--rows': containers.reduce((sum, x) => sum + x.rows, 0), '--labels': isMany ? containers.length : 0, '--note': isFull ? '0px' : '48px' }">
    <h3 class="ellipsis" :title="title">{{ title }}</h3>
    <div class="line">
      <span v-if="note" class="ellipsis">{{ note }}</span>
      <span class="numbers used">{{ number(used) }} of {{ number(slots) }} slots</span>
      <button v-if="canOpen" type="button" @click="show"><ExternalLink :size="14" /> {{ isPlayer ? 'Open player' : 'Open in Entities' }}</button>
    </div>
    <p v-if="!isFull" class="note">You can look at it, but moving things in and out of it needs a newer Carbon on the server.</p>
    <div class="containers">
      <template v-for="{ name, kind, capacity, columns } in containers" :key="name">
        <h4 v-if="kind && isMany">{{ NAMES[kind] }}</h4>
        <ItemSlots :class="{ narrow: columns > 6 }" :style="{ '--count': columns }" :inventory="inventory" :drag="drag" :container="name" :label="`${title} slot`" :count="capacity" :columns="columns" />
      </template>
    </div>
  </section>
</template>

<style scoped>
.loot {
  /* As large as the other slots, or small enough that all of it fits above the bars. */
  --most: calc(var(--slot) * 0.97);
  --wide: clamp(38px, calc((100dvh - 330px - var(--note) - var(--labels) * 28px) / var(--rows) - var(--gap)), var(--most));

  display: flex;
  flex-direction: column;
  width: calc(6 * var(--most) + 5 * var(--gap));
  max-width: 100%;
  min-height: 0;
}

.line {
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
  width: calc(6 * var(--wide) + 5 * var(--gap));
  max-width: 100%;
  margin: 4px 0;
  padding: 0 0 0 10px;
  min-height: 32px;
  background: rgb(236 226 210 / 0.1);
  color: var(--muted);
  font-size: 14px;
}

.used {
  flex: none;
}

.line button {
  display: flex;
  flex: none;
  align-items: center;
  gap: 7px;
  height: 32px;
  margin-left: auto;
  padding: 0 10px;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 700;
}

.line button:hover {
  background: rgb(236 226 210 / 0.12);
}

.containers {
  --slot: var(--wide);

  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}

/* A row of clothes has more slots, and is as wide as the others. */
.narrow {
  --slot: calc((6 * var(--wide) + 5 * var(--gap) - (var(--count) - 1) * var(--gap)) / var(--count));
}

h4 {
  margin: 8px 0 4px;
  color: var(--muted);
  font-size: 13.5px;
  font-weight: 700;
  line-height: 16px;
  text-transform: uppercase;
}

/* The parts of a thing have no names. */
.slots + .slots {
  margin-top: 14px;
}

.note {
  flex: none;
  max-width: 340px;
  margin: 4px 0 8px;
  color: var(--muted);
  font-size: 14px;
  line-height: 18px;
}
</style>
