<script setup lang="ts">
import { computed, inject } from 'vue'
import { editorKey } from '../editor'
import { HAS_NEXT_CARBON } from '../model/awaited'
import BuildBases from './BuildBases.vue'
import BuildColors from './BuildColors.vue'
import BuildUpkeep from './BuildUpkeep.vue'
import GameIcon from './GameIcon.vue'
import RangeField from './RangeField.vue'

/** The Build tool: which block, out of what, and how it goes down. */
const editor = inject(editorKey)!
const { build, blocks, client } = editor
const { state, menu, block, look } = build
const colors = computed(() => blocks.paintOf(look.value?.path))
</script>

<template>
  <div class="panel-body build-panel">
    <p v-if="!client" class="note">Building needs the game’s own files. Open Rust’s folder with the button on the map first.</p>
    <p v-else-if="!menu.length" class="note">Reading the building blocks…</p>
    <template v-else-if="block && look">
      <div class="segments wide" role="group" aria-label="What to hold" data-guide="build-hold">
        <button type="button" :aria-pressed="state.mode === 'plan'" title="Puts blocks down. The right button opens its menu" @click="state.mode = 'plan'">Building plan</button>
        <button type="button" :aria-pressed="state.mode === 'hammer'" title="Changes blocks that are there. The right button opens its menu on one of them" @click="state.mode = 'hammer'">Hammer</button>
      </div>
      <ul v-if="state.mode === 'plan'" class="blocks" aria-label="Blocks">
        <li v-for="x in menu" :key="x.path"><button type="button" :aria-pressed="x === block" :aria-label="x.name" :title="x.name" @click="build.take(x.path)"><GameIcon :path="x.icon" /></button></li>
      </ul>
      <section>
        <h3>Material <small><kbd>Q</kbd> <kbd>E</kbd></small></h3>
        <div class="looks" role="group" aria-label="Material">
          <button v-for="x in block.looks" :key="`${x.grade}-${x.skin}`" type="button" :aria-pressed="x === look" :class="`grade-${x.grade}`" @click="build.setLook(x)">{{ x.name }}</button>
        </div>
        <BuildColors v-if="colors" v-model="state.color" :colors="colors" />
      </section>
      <section v-if="state.mode === 'plan'">
        <RangeField v-model="state.lift" label="Raised by" :min="-1.5" :max="1.5" :least="-50" :most="50" :step="0.1" unit="m" title="How much higher or lower the first foundation stands (Shift and the wheel)" />
        <label class="check" title="Also where the game would not let you: in other blocks, in rocks, or without anything below"><input v-model="state.isFree" type="checkbox" /> Build anywhere</label>
      </section>
      <BuildUpkeep />
      <BuildBases />
      <p class="note">{{ HAS_NEXT_CARBON ? 'Servers need Carbon to show materials. Without it every block of a map is twigs.' : 'Until the next version of Carbon, every block of a map is twigs on a server. What is saved for CopyPaste keeps its materials.' }}</p>
    </template>
  </div>
</template>

<style scoped>
.blocks {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(42px, 1fr));
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.blocks button {
  display: grid;
  place-items: center;
  width: 100%;
  height: 42px;
  background: #f7ebe1;
  color: #cd412b;
}

.blocks button:hover {
  background: #fff;
}

.blocks button[aria-pressed='true'] {
  background: #cd412b;
  color: #f7ebe1;
}

.blocks .game-icon {
  width: 30px;
  height: 30px;
}

h3 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 650;
}

.looks {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 2px;
}

.looks button {
  height: 24px;
  padding: 0 7px;
  border-left: 3px solid var(--grade);
  background: var(--well);
  color: var(--muted);
  font-size: 12px;
  text-align: left;
}

.looks button:hover {
  color: var(--text);
}

.looks button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.grade-0 {
  --grade: #b39a66;
}

.grade-1 {
  --grade: #9a6a3f;
}

.grade-2 {
  --grade: #9b9b94;
}

.grade-3 {
  --grade: #a4603f;
}

.grade-4 {
  --grade: #5f6b72;
}
</style>
