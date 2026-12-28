<script setup lang="ts">
import { inject } from 'vue'
import { editorKey } from '../editor'
import ItemIcon from '../../rust-files/ItemIcon.vue'
import GameIcon from './GameIcon.vue'

/** What the Build tool has in its hand, over the lower edge of the map: as the panel may be shut, and isn't there on foot. */
defineProps<{ isOnFoot: boolean }>()
const { build } = inject(editorKey)!
const { state, block, look, problem } = build
</script>

<template>
  <div v-if="block && look" class="build-hand">
    <div v-if="isOnFoot" class="belt" role="group" aria-label="What to hold">
      <button type="button" :aria-pressed="state.mode === 'plan'" aria-label="Building plan" title="Building plan (1, or the wheel)" @click="state.mode = 'plan'"><ItemIcon class="item" short-name="building.planner" /><kbd>1</kbd></button>
      <button type="button" :aria-pressed="state.mode === 'hammer'" aria-label="Hammer" title="Hammer (2, or the wheel)" @click="state.mode = 'hammer'"><ItemIcon class="item" short-name="hammer" /><kbd>2</kbd></button>
    </div>
    <GameIcon class="picture" :path="state.mode === 'hammer' ? look.icon || block.icon : block.icon" />
    <div class="held">
      <strong>{{ state.mode === 'hammer' ? 'Hammer' : block.name }}</strong>
      <span v-if="problem" class="problem">{{ problem }}</span>
      <span v-else-if="state.mode === 'plan'">{{ look.cost.map((x) => `${x.amount} x ${x.item}`).join(', ') }}</span>
      <span v-else>Click a block to make it this</span>
    </div>
    <button type="button" title="The skin before (Q)" @click="build.nextSkin(-1)"><kbd>Q</kbd></button>
    <span class="look">{{ look.name }}</span>
    <button type="button" title="The next skin (E)" @click="build.nextSkin(1)"><kbd>E</kbd></button>
  </div>
</template>

<style scoped>
.build-hand {
  position: absolute;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  background: var(--glass);
  backdrop-filter: var(--frost);
  font-size: 12px;
  white-space: nowrap;
  translate: -50% -100%;
}

.picture {
  width: 30px;
  height: 30px;
  margin-right: 3px;
  color: #cd412b;
}

.belt {
  display: flex;
  gap: 2px;
  margin-right: 4px;
}

.belt button {
  position: relative;
  width: 40px;
  height: 40px;
  padding: 4px;
  background: rgb(255 255 255 / 0.05);
}

.belt button[aria-pressed='true'] {
  background: rgb(255 255 255 / 0.16);
  box-shadow: inset 0 -2px #cd412b;
}

.item {
  width: 100%;
  height: 100%;
}

.belt kbd {
  position: absolute;
  top: 1px;
  left: 1px;
}

.held {
  display: grid;
  min-width: 132px;
  line-height: 16px;
}

strong {
  font-size: 13px;
  font-weight: 650;
}

.held > span {
  color: var(--muted);
}

.held > .problem {
  color: var(--bad);
}

.look {
  min-width: 108px;
  font-weight: 600;
  text-align: center;
}

button {
  padding: 4px;
  background: none;
}
</style>
