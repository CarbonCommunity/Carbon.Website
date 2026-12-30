<script setup lang="ts">
import { Check, GraduationCap, X } from '@lucide/vue'
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import TutorialView from './TutorialView.vue'
import { TUTORIALS } from './tutorials'

/** Every tutorial, to look through at any time. Those with a lesson can also be done on the map, step by step. */
const { finished } = defineProps<{ /** Lessons that were gone through to the end. */ finished: string[]; hasMap: boolean }>()
const emit = defineEmits<{ start: [lesson: string]; close: [] }>()

const window = useTemplateRef('window')
const page = useTemplateRef('page')
const id = ref(TUTORIALS[0].id)
const shown = computed(() => TUTORIALS.find((x) => x.id === id.value)!)
onMounted(() => window.value?.showModal())

function show(next: string) {
  id.value = next
  page.value?.scrollTo(0, 0)
}
</script>

<template>
  <dialog ref="window" class="tutorials" aria-labelledby="tutorials-title" @close="emit('close')" @click.self="window?.close()">
    <header><h2 id="tutorials-title">Tutorials</h2><button type="button" class="icon" title="Close (Esc)" aria-label="Close" @click="window?.close()"><X :size="14" /></button></header>
    <div class="both">
      <nav aria-label="Tutorials">
        <button v-for="x in TUTORIALS" :key="x.id" type="button" :aria-current="x.id === id ? 'true' : undefined" @click="show(x.id)"><component :is="x.icon" :size="16" aria-hidden="true" /><span>{{ x.name }}</span><Check v-if="x.lesson && finished.includes(x.lesson.id)" class="done" :size="14" aria-label="Done" /></button>
      </nav>
      <section ref="page" aria-labelledby="tutorial-name">
        <h3 id="tutorial-name">{{ shown.name }}</h3>
        <TutorialView :tutorial="shown">
          <button v-if="shown.lesson" type="button" class="button primary" @click="emit('start', shown.lesson.id)"><GraduationCap :size="16" /> {{ hasMap ? 'Show me on my map' : 'Show me on a map' }}</button>
        </TutorialView>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.tutorials {
  display: flex;
  flex-direction: column;
  width: min(1080px, calc(100vw - 24px));
  height: min(640px, calc(100dvh - 48px));
  margin: auto;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: 0;
  background: var(--menu);
  backdrop-filter: var(--frost);
  color: var(--text);
  font-size: 13.5px;
}

.tutorials::backdrop {
  background: rgb(0 0 0 / 0.45);
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 7px 7px 12px;
  border-bottom: 1px solid var(--line);
}

h2 {
  font-size: 14px;
  font-weight: 640;
}

.both {
  display: grid;
  flex: 1;
  grid-template-columns: 216px minmax(0, 1fr);
  min-height: 0;
}

nav {
  padding: 6px 0;
  overflow-y: auto;
  border-right: 1px solid var(--line);
  background: rgb(0 0 0 / 0.2);
  scrollbar-width: thin;
}

nav button {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 34px;
  padding: 5px 12px;
  color: var(--muted);
  font-weight: 560;
  line-height: 1.3;
  text-align: left;
}

nav button:hover {
  background: var(--hover);
  color: var(--text);
}

nav button:focus-visible {
  outline: 1px solid var(--ember);
  outline-offset: -1px;
}

nav [aria-current] {
  background: var(--picked) var(--gloss);
  color: #fff;
}

nav svg {
  flex: none;
}

nav .done {
  margin-left: auto;
  color: var(--ember);
}

nav [aria-current] .done {
  color: inherit;
}

section {
  padding: 16px 18px 18px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.tutorials h3 {
  margin: 0 0 10px;
  color: var(--text);
  font-size: 19px;
  font-weight: 660;
  line-height: 1.3;
  letter-spacing: 0;
}

.button {
  min-height: 32px;
  padding: 0 13px;
  font-size: 13.5px;
}

.button.primary:hover:not(:disabled) {
  background-color: #6b8b3b;
}

/* The names in one line to swipe through, above the one that is picked. */
@media (max-width: 719px) {
  .both {
    grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
  }

  nav {
    display: flex;
    padding: 0;
    overflow: auto hidden;
    border-right: 0;
    border-bottom: 1px solid var(--line);
    scrollbar-width: none;
  }

  nav button {
    flex: none;
    width: auto;
    min-height: 42px;
  }
}
</style>
