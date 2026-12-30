<script setup lang="ts">
import { computed } from 'vue'
import ClipPlayer from '../ui/ClipPlayer.vue'
import { readLesson } from './lessons'
import type { Tutorial } from './tutorials'

/** One tutorial to read: its clip, and beside that the lesson or what else there is to know. The slot is for what starts it, and is always at the top. */
const { tutorial } = defineProps<{ tutorial: Tutorial }>()
const steps = computed(() => tutorial.lesson && readLesson(tutorial.lesson))
</script>

<template>
  <div class="tutorial">
    <div class="parts" :class="{ alone: !tutorial.clip }">
      <div v-if="tutorial.clip" class="shown">
        <ClipPlayer :key="tutorial.clip" class="clip" :name="tutorial.clip" can-pause />
        <slot />
      </div>
      <div class="text">
        <p class="about">{{ tutorial.about }}</p>
        <slot v-if="!tutorial.clip" />
        <ol v-if="steps" class="steps">
          <li v-for="x in steps" :key="x.title"><strong>{{ x.title }}</strong><span>{{ x.text }}</span></li>
        </ol>
        <ul v-else>
          <li v-for="x in tutorial.more" :key="x">{{ x }}</li>
        </ul>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tutorial {
  container-type: inline-size;
}

.parts {
  display: grid;
  gap: 20px;
}

.shown {
  display: grid;
  gap: 12px;
  align-content: start;
  justify-items: start;
}

.clip {
  width: 100%;
  border: 1px solid var(--line-strong);
  background: var(--panel);
}

.tutorial .text > * {
  margin-top: 0;
}

.tutorial .text > * + * {
  margin-top: 14px;
}

.tutorial .about {
  color: var(--muted);
}

.tutorial :is(ol, ul) {
  display: grid;
  gap: 10px;
  margin-bottom: 0;
  padding-left: 1.5em;
  line-height: 1.5;
}

.tutorial ul {
  gap: 6px;
  list-style: disc;
}

.tutorial li {
  margin: 0;
}

.tutorial li::marker {
  color: var(--ember);
  font-weight: 640;
}

.tutorial strong {
  display: block;
  color: var(--text);
  font-weight: 640;
}

.tutorial li span {
  color: var(--muted);
}

@container (min-width: 700px) {
  .parts:not(.alone) {
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
    gap: 26px;
  }

  .alone .steps {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px 40px;
  }
}
</style>
