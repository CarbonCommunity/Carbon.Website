<script setup lang="ts">
import { inject } from 'vue'
import { DISTANCE, type Look } from '../model/showcase'
import { showcaseKey } from '../model/showcase-host'
import RangeField from './RangeField.vue'

/** What a real camera adds: for all shots and scenes, or for one of them. */
defineProps<{ look: Look; hasMotion: boolean }>()
/** Changes of the same series are one step to undo. */
const emit = defineEmits<{ change: [change: Partial<Look>, series: string] }>()
const { showcase } = inject(showcaseKey)!
</script>

<template>
  <div class="fields">
    <RangeField :model-value="look.vignette" label="Vignette" title="Darker corners" :min="0" :max="1" :step="0.05" :scale="100" unit="%" @update:model-value="(value) => emit('change', { vignette: value }, 'vignette')" />
    <RangeField v-if="hasMotion" :model-value="look.motion" label="Motion blur" title="Smears what goes by fast, only in the video. 50% is what film cameras do. Play a scene to see it" :min="0" :max="1" :step="0.05" :scale="100" unit="%" @update:model-value="(value) => emit('change', { motion: value }, 'motion')" />
    <RangeField :model-value="look.near" label="Near blur" title="For what is closer than the sharp part" :min="0" :max="1" :step="0.05" :scale="100" unit="%" @update:model-value="(value) => emit('change', { near: value }, 'near')" />
    <RangeField :model-value="look.far" label="Far blur" title="For what is behind the sharp part" :min="0" :max="1" :step="0.05" :scale="100" unit="%" @update:model-value="(value) => emit('change', { far: value }, 'far')" />
    <template v-if="look.near || look.far">
      <div class="named"><span>Sharp</span><div class="segments" role="group" aria-label="What is sharp"><button type="button" title="What is in the middle of the frame. In a video it follows softly" :aria-pressed="look.focus === 'middle'" @click="emit('change', { focus: 'middle' }, 'focus')">The middle</button><button type="button" title="Always the same distance from the camera" :aria-pressed="look.focus === 'distance'" @click="emit('change', { focus: 'distance' }, 'focus')">A distance</button></div></div>
      <RangeField v-if="look.focus === 'distance'" :model-value="look.distance" label="Distance" :min="DISTANCE.least" :max="DISTANCE.most" v-bind="DISTANCE.typed" unit="m" @update:model-value="(value) => emit('change', { distance: value }, 'distance')" />
    </template>
    <label class="check"><input v-model="showcase.showsFocus" type="checkbox" /> Show what is sharp</label>
    <p v-if="showcase.showsFocus" class="note legend"><i class="sharp" />Sharpest <i class="near" />Too close <i class="far" />Too far</p>
    <p v-if="showcase.showsFocus" class="note">Only in the view, never in pictures and videos. The blur shows most around things close to the camera. Wide views stay sharp, or the map would look like a miniature.</p>
  </div>
</template>

<style scoped>
.legend {
  display: flex;
  align-items: center;
  gap: 5px;
}

.legend i {
  width: 9px;
  height: 9px;
  background: #8cff33;
}

.legend i:not(:first-child) {
  margin-left: 8px;
}

.legend .near {
  background: #1a73ff;
}

.legend .far {
  background: #ff6b14;
}
</style>
