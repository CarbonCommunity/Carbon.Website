<script setup lang="ts">
import { inject, onBeforeUnmount, shallowRef, watch } from 'vue'
import ItemIcon from '../../rust-files/ItemIcon.vue'
import { editorKey } from '../editor'
import type { Upkeep } from '../model/upkeep'

/** What the base that is selected, or was built on last, costs to keep. */
const editor = inject(editorKey)!
/** Building goes on meanwhile, so it waits until nothing changed for this long (ms). */
const PAUSE = 150
/** From the cheapest, as the hammer has them. */
const ORDER = ['wood', 'stones', 'metal.fragments', 'metal.refined']
const upkeep = shallowRef<Upkeep | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let asked = 0

watch(
  [editor.selected, editor.stage, () => editor.document.value?.revision.value, editor.blocks.catalog],
  () => {
    clearTimeout(timer)
    timer = setTimeout(async () => {
      const number = ++asked
      const found = await editor.bases.upkeep().catch(() => null)
      if (number === asked) upkeep.value = found && { ...found, items: found.items.sort((a, b) => ORDER.indexOf(a.item) - ORDER.indexOf(b.item)) }
    }, PAUSE)
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  asked = -1
})

const NAMES: Record<string, string> = { wood: 'Wood', stones: 'Stones', 'metal.fragments': 'Metal Fragments', 'metal.refined': 'High Quality Metal' }
const whole = (amount: number) => Math.ceil(amount - 1e-6).toLocaleString('en-US')
</script>

<template>
  <section v-if="upkeep?.items.length" class="upkeep">
    <h3 title="What its tool cupboard needs for 24 hours, with up to four players. Servers can change the rules">Upkeep per day</h3>
    <ul>
      <li v-for="x in upkeep.items" :key="x.item" :title="NAMES[x.item] ?? x.item"><ItemIcon class="icon" :short-name="x.item"><template #missing>{{ NAMES[x.item] ?? x.item }}</template></ItemIcon><b>{{ whole(x.amount) }}</b></li>
    </ul>
    <p>{{ upkeep.blocks.toLocaleString('en-US') }} {{ upkeep.blocks === 1 ? 'block' : 'blocks' }}, {{ (upkeep.share * 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) }}% of what they cost</p>
  </section>
</template>

<style scoped>
h3 {
  font-size: 12px;
  font-weight: 650;
}

ul {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(56px, 1fr));
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  display: grid;
  justify-items: center;
  gap: 3px;
  padding: 6px 4px 5px;
  background: var(--well);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.icon {
  min-width: 30px;
  height: 30px;
  color: var(--muted);
  font-size: 11px;
  text-align: center;
}

.icon:not(.missing) {
  width: 30px;
}

p {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
}
</style>
