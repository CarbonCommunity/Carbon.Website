<script setup lang="ts">
import type { PaintColor } from '../../rust-files/building/colors'

/** The colors something can be painted in. The game counts them from 1. */
defineProps<{ colors: PaintColor[] }>()
const value = defineModel<number | undefined>({ required: true })
const nameOf = ({ name }: PaintColor) => name.replace(/^.*\./, '').replace(/_/g, ' ')
const css = ({ shown: [r, g, b] }: PaintColor) => `rgb(${[r, g, b].map((x) => Math.round(x * 255)).join(' ')})`
</script>

<template>
  <div class="paints" role="group" aria-label="Color">
    <button v-for="(x, i) in colors" :key="i" type="button" :aria-pressed="value === i + 1" :aria-label="nameOf(x)" :title="nameOf(x)" :style="{ background: css(x) }" @click="value = i + 1" />
  </div>
</template>

<style scoped>
.paints {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
}

.paints button {
  width: 22px;
  height: 22px;
}

.paints button[aria-pressed='true'] {
  outline: 2px solid var(--text);
  outline-offset: -1px;
}
</style>
