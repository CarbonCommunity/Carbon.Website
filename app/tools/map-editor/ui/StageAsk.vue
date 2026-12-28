<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'
import type { Answer } from './use-stage'

/** What to do with changes of a prefab that aren't saved, before it closes. */
defineProps<{ name: string }>()
const emit = defineEmits<{ answer: [answer: Answer] }>()
const root = useTemplateRef('root')
onMounted(() => root.value?.showModal())
</script>

<template>
  <dialog ref="root" class="ask" aria-labelledby="ask-title" @close="emit('answer', 'stay')" @click.self="root?.close()" @keydown.stop>
    <h2 id="ask-title">Save the changes to {{ name }}?</h2>
    <div>
      <button type="button" class="button small primary" autofocus @click="emit('answer', 'save')">Save</button>
      <button type="button" class="button small" @click="emit('answer', 'drop')">Don’t save</button>
      <button type="button" class="button small" @click="emit('answer', 'stay')">Keep editing</button>
    </div>
  </dialog>
</template>

<style scoped>
.ask {
  width: min(330px, calc(100vw - 24px));
  margin: auto;
  padding: 12px;
  border: 1px solid var(--line-strong);
  background: var(--menu);
  backdrop-filter: var(--frost);
  color: var(--text);
}

.ask::backdrop {
  background: rgb(0 0 0 / 0.45);
}

h2 {
  overflow-wrap: anywhere;
  font-size: 14px;
  font-weight: 640;
}

div {
  display: flex;
  gap: 5px;
  margin-top: 11px;
}

.button {
  flex: 1;
}
</style>
