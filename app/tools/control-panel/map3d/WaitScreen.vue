<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue'

/** Covers the map until all of it is loaded, for people who turned that on. */
const props = defineProps<{ /** 0 to 1. */ part: number }>()
defineEmits<{ skip: [] }>()
const percent = computed(() => Math.floor(props.part * 100))
/** The keys would move the camera behind it. */
const skip = useTemplateRef('skip')
onMounted(() => skip.value?.focus({ preventScroll: true }))
</script>

<template>
  <div class="wait-screen">
    <div class="box">
      <h2>Loading the whole map <b>{{ percent }}%</b></h2>
      <span class="bar" role="progressbar" aria-label="Loading the whole map" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent"><i :style="{ transform: `scaleX(${part})` }" /></span>
      <p>Once it’s done, the map stutters less while you fly around. Keep this page in view, or loading pauses.</p>
      <button ref="skip" type="button" class="button small" title="The rest loads as you fly to it" @click="$emit('skip')">Start now</button>
    </div>
  </div>
</template>

<style scoped>
.wait-screen {
  position: absolute;
  z-index: 70;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(14 15 12 / 0.6);
  backdrop-filter: blur(14px);
}

.box {
  display: grid;
  gap: 11px;
  width: min(380px, 100%);
  padding: 16px;
  border: 1px solid var(--line-strong);
  background: var(--menu);
  color: var(--text);
}

h2 {
  display: flex;
  gap: 12px;
  justify-content: space-between;
  font-size: 15px;
  font-weight: 640;
}

b {
  font-variant-numeric: tabular-nums;
}

.bar {
  display: block;
  height: 4px;
  overflow: hidden;
  background: var(--line);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.3s linear;
}

p {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.45;
}

.button {
  justify-self: start;
}
</style>
