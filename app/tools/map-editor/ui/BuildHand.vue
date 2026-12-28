<script setup lang="ts">
import { inject } from 'vue'
import { editorKey } from '../editor'
import GameIcon from './GameIcon.vue'

/** What the Build tool has in its hand, over the lower edge of the map: as the panel may be shut, and isn't there on foot. */
const { build } = inject(editorKey)!
const { state, block, look, problem } = build
</script>

<template>
  <div v-if="block && look" class="build-hand">
    <GameIcon class="picture" :path="state.mode === 'hammer' ? look.icon || block.icon : block.icon" />
    <div>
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

.build-hand div {
  display: grid;
  min-width: 132px;
  line-height: 16px;
}

strong {
  font-size: 13px;
  font-weight: 650;
}

div > span {
  color: var(--muted);
}

div > .problem {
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
