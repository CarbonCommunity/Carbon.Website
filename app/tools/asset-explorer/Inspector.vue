<script setup lang="ts">
import { Check, ChevronRight } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import type { Catalog } from '../rust-files/catalog'
import type { AssetClient } from '../rust-files/client'
import type { Inspected } from '../rust-files/components'
import ComponentFields from './ComponentFields.vue'
import { readable } from './field-text'
import { iconOf } from './type-icons'

/** Components or the objects of an asset, one under the other like in Unity. Each is read once it is opened. */
const props = defineProps<{ items: Inspected[]; path: string; catalog: Catalog; client: AssetClient; opensFirst?: boolean }>()

const opened = ref(new Set<string>())
watch(
  () => props.items,
  (items) => (opened.value = new Set(props.opensFirst && items.length ? [items[0].key] : [])),
  { immediate: true }
)

function toggle(key: string) {
  if (!opened.value.delete(key)) opened.value.add(key)
}

const hasValues = computed(() => props.items.some((x) => opened.value.has(x.key) && x.type !== 'TextAsset'))
</script>

<template>
  <section v-for="x in items" :key="x.key" class="item">
    <button type="button" class="title" :class="{ off: x.isOn === false }" :aria-expanded="opened.has(x.key)" @click="toggle(x.key)">
      <ChevronRight :size="14" class="arrow" />
      <component :is="iconOf(x.type, x.isScript)" :size="15" class="icon" />
      <span v-if="x.isOn !== null" class="switch" role="img" :aria-label="x.isOn ? 'On' : 'Off'"><Check v-if="x.isOn" :size="11" :stroke-width="3" /></span>
      <span class="name">
        <template v-if="x.name">{{ x.name }} <small>({{ x.type ? readable(x.type) : 'Unknown' }})</small></template>
        <template v-else>{{ x.type ? readable(x.type) : 'Unknown' }} <small v-if="x.isScript">(Script)</small></template>
      </span>
    </button>
    <ComponentFields v-if="opened.has(x.key)" :item="x" :path="path" :catalog="catalog" :client="client" />
  </section>
  <div v-if="hasValues" class="notes">
    <p v-if="catalog.hasSpriteMarks">Enums show as their number.</p>
    <p v-else>Enums show as their number, and on and off as 1 and 0.</p>
    <p>Point at a name to see what it is called in code.</p>
  </div>
</template>

<style scoped>
.item {
  border-bottom: 1px solid var(--line);
}

.title {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  gap: 7px;
  align-items: center;
  width: 100%;
  min-height: 30px;
  padding: 4px 10px 4px 5px;
  background: var(--raised);
  color: var(--text);
  font-size: 13px;
  text-align: left;
}

.title:hover {
  background: color-mix(in srgb, var(--raised), white 5%);
}

.title[aria-expanded='true'] {
  border-bottom: 1px solid var(--line);
}

.arrow {
  flex: none;
  color: var(--faint);
  transition: transform 0.12s;
}

[aria-expanded='true'] > .arrow {
  transform: rotate(90deg);
}

.icon {
  flex: none;
  color: var(--info);
}

.switch {
  display: grid;
  flex: none;
  place-items: center;
  width: 14px;
  height: 14px;
  border: 1px solid var(--line-strong);
  background: var(--bg-sunken);
}

.name {
  min-width: 0;
  font-weight: 620;
  overflow-wrap: anywhere;
}

small {
  color: var(--muted);
  font-size: inherit;
  font-weight: 400;
}

.off .name,
.off .icon {
  opacity: 0.55;
}

.notes {
  padding: 8px 12px 10px;
  color: var(--faint);
  font-size: 12.5px;
  line-height: 1.5;
}

@media (pointer: coarse) {
  .title {
    min-height: 42px;
  }
}
</style>
