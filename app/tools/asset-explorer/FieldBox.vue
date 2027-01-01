<script setup lang="ts">
import { ArrowUpRight, Check } from '@lucide/vue'
import { computed } from 'vue'
import type { Catalog } from '../rust-files/catalog'
import type { Field } from '../rust-files/components'
import { visitAsset } from './address'
import { curveOf, gradientOf, swatchOf } from './field-looks'
import { axesOf, gistOf, groupOf, isColor, numberText, readable } from './field-text'
import { sectionOf } from './kinds'
import { iconOf } from './type-icons'

/** A value the way Unity's inspector shows it. `path` is the asset it is in. The value comes inside of its field, as Vue makes an empty text in a prop that can be a boolean true. */
const props = defineProps<{ field: Field; path: string; catalog: Catalog }>()

const value = computed(() => props.field.value)

const axes = computed(() => axesOf(props.field.name, value.value))
const swatch = computed(() => (isColor(value.value) ? swatchOf(value.value) : null))
const gradient = computed(() => gradientOf(value.value))
const curve = computed(() => curveOf(value.value))
/** A group only shows what it is best known by. The rest is in the lines under it. */
const shown = computed(() => {
  const group = groupOf(value.value)
  return group ? gistOf(group) : value.value
})
const special = computed(() => (shown.value !== null && typeof shown.value === 'object' ? shown.value : null))
const items = computed(() => (special.value?.kind === 'items' ? special.value : null))
const link = computed(() => (special.value?.kind === 'link' ? special.value : null))
const none = computed(() => (special.value?.kind === 'none' ? special.value : null))
const isElsewhere = computed(() => !!link.value?.path && link.value.path !== props.path)
const icon = computed(() => iconOf(link.value?.type || (link.value?.path.endsWith('.prefab') ? 'Prefab' : '')))
const text = computed(() => (special.value?.kind === 'text' ? special.value.text : typeof shown.value === 'number' ? numberText(shown.value) : String(shown.value ?? '')))
</script>

<template>
  <span v-if="typeof value === 'boolean'" class="check" role="img" :aria-label="value ? 'On' : 'Off'"><Check v-if="value" :size="12" :stroke-width="3" /></span>

  <span v-else-if="axes" class="axes">
    <span v-for="x in axes" :key="x.axis" class="axis"><i>{{ x.axis }}</i><span class="box" :title="x.text">{{ x.text }}</span></span>
  </span>

  <span v-else-if="swatch" class="color" :title="swatch.text">
    <span class="sample"><i :style="{ background: swatch.css }" /><i class="alpha" :style="{ '--alpha': swatch.alpha }" /></span>
    <span class="hex">{{ swatch.css }}</span>
  </span>

  <span v-else-if="gradient" class="gradient"><i :style="{ background: gradient }" /></span>
  <svg v-else-if="curve" class="curve" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"><path :d="curve" vector-effect="non-scaling-stroke" /></svg>

  <span v-else-if="items" class="count">
    <template v-if="!items.count">Empty</template>
    <template v-else-if="items.count > items.items.length">{{ items.count.toLocaleString('en-US') }} items, the first {{ items.items.length }} are here</template>
    <template v-else>{{ items.count }} {{ items.count === 1 ? 'item' : 'items' }}</template>
  </span>

  <button v-else-if="link && isElsewhere" type="button" class="box link" :title="link.path" @click="visitAsset(sectionOf(catalog, link.path), link.path)">
    <component :is="icon" :size="12" /> <span>{{ link.name }} <small v-if="link.type">({{ readable(link.type) }})</small></span> <ArrowUpRight :size="13" class="go" />
  </button>
  <span v-else-if="link?.name" class="box link"><component :is="icon" :size="12" /> <span>{{ link.name }} <small v-if="link.type">({{ readable(link.type) }})</small></span></span>
  <span v-else-if="link" class="box none">Not in these files</span>
  <span v-else-if="none" class="box none">{{ none.type ? `None (${readable(none.type)})` : 'None' }}</span>

  <span v-else-if="special?.kind === 'text'" class="cut">
    <span class="box text">{{ text }}</span>
    <small>{{ special.count.toLocaleString('en-US') }} characters, the first {{ special.text.length.toLocaleString('en-US') }} are here</small>
  </span>
  <span v-else-if="groupOf(value) ? text : value !== null" class="box text">{{ text }}</span>
  <span v-else-if="value === null" class="box none">None</span>
</template>

<style scoped>
.box {
  display: block;
  flex: 1;
  min-width: 0;
  min-height: 20px;
  padding: 1px 6px;
  border: 1px solid var(--line);
  background: var(--bg-sunken);
  color: var(--text);
  line-height: 16px;
  text-align: left;
}

.text {
  max-height: 24em;
  overflow-y: auto;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  scrollbar-width: thin;
}

.none {
  color: var(--faint);
}

.count {
  color: var(--faint);
  line-height: 20px;
  text-align: right;
}

.check {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  margin: 2px 0;
  border: 1px solid var(--line-strong);
  background: var(--bg-sunken);
  color: var(--text);
}

.axes {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 6px;
}

.axis {
  display: flex;
  flex: 1 1 52px;
  gap: 4px;
  min-width: 0;
}

.axis i {
  color: var(--faint);
  font-style: normal;
  line-height: 20px;
}

.axis .box {
  padding: 1px 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.color {
  display: flex;
  gap: 8px;
  align-items: center;
}

.sample,
.gradient {
  display: grid;
  flex: 1;
  grid-template-rows: 1fr auto;
  height: 18px;
  border: 1px solid var(--line-strong);
}

.alpha {
  height: 3px;
  background: linear-gradient(90deg, #fff calc(var(--alpha) * 100%), #000 0);
}

.gradient {
  background: repeating-conic-gradient(#555 0 25%, #333 0 50%) 0 0 / 8px 8px;
}

.gradient i {
  grid-row: 1 / -1;
}

.hex {
  color: var(--muted);
  font-family: var(--mono);
  font-size: 11px;
}

.curve {
  width: 100%;
  height: 22px;
  border: 1px solid var(--line);
  background: var(--bg-sunken);
}

.curve path {
  fill: none;
  stroke: var(--good);
}

.link {
  display: flex;
  gap: 6px;
  align-items: flex-start;
}

.link svg {
  flex: none;
  margin-top: 2px;
  color: var(--faint);
}

.link span {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

button.link:hover {
  border-color: var(--line-strong);
}

button.link:hover .go {
  color: var(--ember);
}

small {
  color: var(--faint);
  font-size: inherit;
}

.cut {
  display: grid;
  gap: 4px;
}

@media (pointer: coarse) {
  button.link {
    min-height: 34px;
    padding-block: 8px;
  }
}
</style>
