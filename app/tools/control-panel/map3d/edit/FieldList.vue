<script setup lang="ts">
import { Search } from '@lucide/vue'
import { computed, ref } from 'vue'
import type { EntityValue } from '../../../server/entity-tools'
import ValueField from './ValueField.vue'

/** Everything the game's code has about an entity, by the class it belongs to. There are hundreds. */
const props = defineProps<{ values: EntityValue[]; problems: ReadonlyMap<string, string> }>()
const emit = defineEmits<{ change: [value: EntityValue, text: string] }>()

const PARTS = [
  { id: 'field', name: 'Settings', about: 'What the prefab comes with' },
  { id: 'state', name: 'State', about: 'What the game keeps track of. It changes a lot of this by itself' },
] as const
const part = ref<'field' | 'state'>('field')
const query = ref('')
const groups = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  const all = new Map<string, EntityValue[]>()
  for (const x of props.values) {
    if (x.part !== part.value || !words.every((word) => `${x.owner} ${x.key}`.toLowerCase().includes(word))) continue
    const group = all.get(x.owner)
    if (group) group.push(x)
    else all.set(x.owner, [x])
  }
  return [...all]
})
</script>

<template>
  <div class="unfolded">
    <p class="note">Straight from the game’s code. Changing the wrong one can break the entity.</p>
    <div class="segments">
      <button v-for="x in PARTS" :key="x.id" type="button" :title="x.about" :aria-pressed="part === x.id" @click="part = x.id">{{ x.name }}</button>
    </div>
    <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search fields" aria-label="Search fields" /></div>
    <div v-for="[owner, values] in groups" :key="owner" class="group-of" role="group" :aria-label="owner">
      <h4 translate="no">{{ owner }}</h4>
      <ValueField v-for="x in values" :key="x.key" :value="x" :label="x.key" :about="x.key" is-code :problem="problems.get(x.key)" @change="(text) => emit('change', x, text)" />
    </div>
    <p v-if="!groups.length" class="note">{{ query ? 'No field is called that.' : 'It has none.' }}</p>
  </div>
</template>

<style scoped>
.search {
  position: relative;
  margin: 3px 0 2px;
}

.search svg {
  position: absolute;
  top: 6px;
  left: 8px;
  color: var(--faint);
}

.search input.field.field.field.field {
  height: 26px;
  min-height: 26px;
  padding-left: 28px;
}

/* Names out of code are long, and what is in them mostly short. */
.group-of {
  --columns: minmax(0, 1.25fr) minmax(0, 1fr);
  display: grid;
  gap: 3px;
}

.group-of :deep(.vector) {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.group-of :deep(.vector .what) {
  grid-column: 1 / -1;
}

h4 {
  margin: 8px 0 1px;
  color: var(--faint);
  font-size: 12px;
  font-weight: 600;
}
</style>
