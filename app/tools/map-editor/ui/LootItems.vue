<script setup lang="ts">
import { Plus, X } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import ItemPicker from '../../layout-designer/ui/inspector/ItemPicker.vue'
import type { LootEntry, LootProfile } from '../model/logic'

/** What can be in a crate, to change it. */
const props = withDefaults(defineProps<{ loot: LootProfile; /** How many show at first. Lists that come from the game can have more than a hundred. */ most?: number }>(), { most: 30 })
const emit = defineEmits<{ change: [name: string, by: Partial<LootProfile>] }>()

const isAll = ref(false)
watch(() => props.loot.key, () => (isAll.value = false))
const shown = computed(() => (isAll.value ? props.loot.items : props.loot.items.slice(0, props.most)))

const total = computed(() => props.loot.items.reduce((sum, x) => sum + (x.item ? x.weight : 0), 0))
const share = (x: LootEntry) => (x.item && total.value ? x.weight / total.value : 0)
const percent = (x: LootEntry) => {
  const value = share(x) * 100
  return value > 0 && value < 1 ? '<1%' : `${Math.round(value)}%`
}

function set(index: number, by: Partial<LootEntry>) {
  emit('change', 'Change loot', { items: props.loot.items.map((x, i) => (i === index ? { ...x, ...by } : x)) })
}
function add() {
  emit('change', 'Add an item', { items: [...props.loot.items, { item: 0, min: 1, max: 1, weight: 10, blueprint: false }] })
  isAll.value = true
}
const typed = (event: Event, least = 1) => Math.max(least, Math.round(Number((event.target as HTMLInputElement).value) || 0))
const weighed = (event: Event) => Math.max(0.01, Math.round((Number((event.target as HTMLInputElement).value) || 0) * 100) / 100)
</script>

<template>
  <div class="contents">
    <div class="entries">
      <div v-for="(x, i) in shown" :key="i" class="entry" :style="{ '--share': share(x) }">
        <div class="line">
          <ItemPicker :value="x.item" label="Item" @change="(item) => set(i, { item })" />
          <button type="button" class="icon" aria-label="Take it out" @click="emit('change', 'Change loot', { items: loot.items.filter((_, at) => at !== i) })"><X :size="14" /></button>
        </div>
        <div class="line">
          <input class="field" type="number" min="1" aria-label="Amount at least" :value="x.min" @change="set(i, { min: typed($event), max: Math.max(typed($event), x.max) })" /> to
          <input class="field" type="number" min="1" aria-label="Amount at most" :value="x.max" @change="set(i, { max: typed($event), min: Math.min(typed($event), x.min) })" />
          <span class="gap">chance</span>
          <input class="field" type="number" min="0" step="any" title="Compared to the other items" aria-label="Chance compared to the others" :value="x.weight" @change="set(i, { weight: weighed($event) })" />
          <output>{{ percent(x) }}</output>
        </div>
        <label class="check"><input type="checkbox" :checked="x.blueprint" @change="set(i, { blueprint: ($event.target as HTMLInputElement).checked })" /> Its blueprint</label>
      </div>
    </div>
    <button v-if="shown.length < loot.items.length" type="button" class="button small" @click="isAll = true">Show {{ loot.items.length - shown.length }} more</button>
    <button type="button" class="button small" @click="add"><Plus :size="15" /> Add an item</button>
  </div>
</template>

<style scoped>
.contents {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.entries {
  display: grid;
  gap: 6px;
}

.entry {
  position: relative;
  display: grid;
  gap: 4px;
  padding: 5px 0 7px;
  border-bottom: 1px solid var(--line);
}

.line {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
}

.line .field {
  flex: 1 1 34px;
  width: 34px;
  min-width: 0;
  padding: 2px 5px;
  appearance: textfield;
}

.line .field::-webkit-inner-spin-button {
  display: none;
}

.line :deep(.picker input) {
  height: 25px;
  border-color: var(--line-strong);
  background: var(--well);
}

.icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  color: var(--faint);
}

.icon:hover {
  color: var(--text);
}

.gap {
  margin-left: 6px;
}

output {
  width: 34px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

/* How much of the whole it is, on the line below it. */
.entry::after {
  position: absolute;
  bottom: -1px;
  left: 0;
  width: 100%;
  height: 1px;
  background: var(--ember);
  content: '';
  transform: scaleX(var(--share));
  transform-origin: left;
  transition: transform 0.2s;
}
</style>
