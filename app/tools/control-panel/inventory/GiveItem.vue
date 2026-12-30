<script setup lang="ts">
import { Box, Search, X } from '@lucide/vue'
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import ItemIcon from '../../rust-files/ItemIcon.vue'
import { number } from '../format'
import { isListMissing, itemList, loadItems, nameOfItem, stackOfItem, type ItemCategory } from '../items'
import { recentItems, remember } from './recent-items'
import type { InventoryState } from './use-inventory'

/** Every item of the game to give one of, laid out like the game's own selectors. */
const props = defineProps<{ inventory: InventoryState; name: string }>()
const emit = defineEmits<{ close: [] }>()

type Group = ItemCategory | 'recent' | 'all'
const GROUPS: [id: Group, label: string][] = [
  ['recent', 'Recent'],
  ['all', 'All'],
  ['weapons', 'Weapons'],
  ['ammo', 'Ammo'],
  ['clothing', 'Clothing'],
  ['tools', 'Tools'],
  ['medical', 'Medical'],
  ['food', 'Food'],
  ['resources', 'Resources'],
  ['components', 'Components'],
  ['building', 'Building'],
  ['electrical', 'Electrical'],
  ['traps', 'Traps'],
  ['items', 'Items'],
  ['fun', 'Fun'],
  ['other', 'Other'],
]

const dialog = useTemplateRef('dialog')
const field = useTemplateRef('field')
onMounted(() => {
  void loadItems()
  dialog.value?.showModal()
  field.value?.focus()
})

const query = ref('')
const group = ref<Group>(recentItems.value.length ? 'recent' : 'all')
const groups = computed(() => GROUPS.filter(([id]) => id !== 'recent' || recentItems.value.length))

const shown = computed(() => {
  const text = query.value.trim().toLowerCase()
  if (text) {
    const rank = (name: string) => (name.startsWith(text) ? 0 : name.includes(` ${text}`) ? 1 : 2)
    const found = itemList.value.filter((x) => x.name.toLowerCase().includes(text) || x.shortName.includes(text))
    return found.sort((a, b) => rank(a.name.toLowerCase()) - rank(b.name.toLowerCase()))
  }
  if (group.value === 'recent') return recentItems.value.flatMap((shortName) => itemList.value.find((x) => x.shortName === shortName) ?? [])
  return group.value === 'all' ? itemList.value : itemList.value.filter((x) => x.category === group.value)
})

const picked = ref('')
/** Without a match, what is typed may still be a short name that only this server has. */
const wanted = computed(() => picked.value || (shown.value.length ? '' : query.value.trim()))
const amount = ref(1)
const stack = computed(() => stackOfItem(wanted.value) || 1)
const amounts = computed(() => [...new Set([1, 10, 100, 1000, stack.value])].sort((a, b) => a - b))
watch(query, () => (picked.value = ''))

const list = useTemplateRef('list')
watch([query, group], () => list.value?.scrollTo({ top: 0 }))

/** The first press of Enter selects the best match, the next one gives it. */
function choose(event: KeyboardEvent) {
  if (wanted.value || !shown.value.length) return
  event.preventDefault()
  picked.value = shown.value[0].shortName
}

const isBusy = ref(false)
async function give() {
  const shortName = wanted.value
  if (!shortName || isBusy.value || !(amount.value >= 1)) return
  isBusy.value = true
  if (await props.inventory.give(shortName, Math.floor(amount.value))) remember(shortName)
  isBusy.value = false
}
</script>

<template>
  <dialog ref="dialog" class="give" aria-labelledby="give-title" @close="emit('close')" @cancel.stop.prevent="emit('close')" @keydown.esc.stop @mousedown.self="emit('close')">
    <form class="selector" @submit.prevent="give">
      <h2 id="give-title">Give an item</h2>
      <p class="subtitle">Select what {{ name }} gets</p>
      <div class="pane">
        <div class="top">
          <label class="search">
            <input ref="field" v-model="query" type="search" placeholder="Search" aria-label="Find an item by name or short name" autocomplete="off" spellcheck="false" @keydown.enter="choose" />
            <Search :size="18" aria-hidden="true" />
          </label>
          <button type="button" class="close" aria-label="Close" @click="emit('close')"><X :size="20" /></button>
        </div>
        <div class="groups" role="group" aria-label="Kind of item">
          <button v-for="[id, label] in groups" :key="id" type="button" :aria-pressed="!query.trim() && group === id" @click="((group = id), (query = ''))">{{ label }}</button>
        </div>
        <div ref="list" class="list">
          <div v-if="shown.length" class="items">
            <button v-for="item in shown" :key="item.shortName" type="button" class="tile" :aria-pressed="picked === item.shortName" :title="item.shortName" @click="picked = item.shortName" @dblclick="give">
              <ItemIcon class="tile-picture" :short-name="item.shortName"><template #missing><Box :size="30" :stroke-width="1" aria-hidden="true" /></template></ItemIcon>
              <span>{{ item.name }}</span>
            </button>
          </div>
          <p v-else-if="isListMissing">The list of items didn’t load. Type a short name like rifle.ak instead.</p>
          <p v-else-if="!itemList.length" role="status">Loading the items</p>
          <p v-else>No item is called that. If only this server has it, type its short name and give it anyway.</p>
        </div>
        <div class="bottom">
          <strong class="ellipsis">{{ wanted ? nameOfItem(wanted) : 'Nothing selected' }}</strong>
          <div class="amounts" role="group" aria-label="Common amounts">
            <button v-for="x in amounts" :key="x" type="button" :aria-pressed="amount === x" :title="x === stack && x > 1 ? 'A full stack' : undefined" @click="amount = x">{{ number(x) }}</button>
          </div>
          <input v-model.number="amount" class="amount numbers" type="number" min="1" max="100000" required aria-label="Amount" />
          <button type="submit" class="go" :disabled="!wanted || isBusy">Give</button>
        </div>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(1180px, calc(100vw - 24px));
  max-width: none;
  height: min(860px, calc(100dvh - 24px));
  max-height: none;
  margin: auto;
  padding: 0;
  overflow: hidden;
  border: 0;
  background: none;
  color: var(--text);
  font-family: 'Roboto Condensed', 'Archivo Variable', system-ui, sans-serif;
}

dialog::backdrop {
  background: rgb(9 9 8 / 0.8);
  backdrop-filter: blur(12px);
}

.selector {
  display: flex;
  flex-direction: column;
  height: 100%;
}

h2 {
  font-size: 30px;
  font-weight: 700;
  line-height: 1.1;
  text-transform: uppercase;
}

.subtitle {
  margin-bottom: 14px;
  overflow: hidden;
  color: var(--faint);
  font-size: 15px;
  letter-spacing: 0.04em;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
}

.pane {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  background: #2f2d29;
}

.top {
  display: flex;
  gap: 8px;
  padding: 14px 18px;
  background: #282623;
}

.search {
  position: relative;
  flex: 1;
}

.search input {
  width: 100%;
  height: 40px;
  padding: 0 40px 0 14px;
  border: 0;
  background: #1f1d1b;
  color: var(--text);
  font: inherit;
  font-size: 16px;
}

.search svg {
  position: absolute;
  top: 11px;
  right: 12px;
  color: var(--muted);
  pointer-events: none;
}

.search input::-webkit-search-cancel-button {
  display: none;
}

.close {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  background: #35322e;
}

.close:hover {
  background: #47433e;
}

.groups {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 12px 18px 0;
}

.groups button,
.amounts button {
  min-height: 30px;
  padding: 0 11px;
  background: rgb(236 226 210 / 0.07);
  color: var(--muted);
  font-size: 13.5px;
  font-weight: 700;
  text-transform: uppercase;
}

.groups button:hover,
.amounts button:hover {
  background: rgb(236 226 210 / 0.15);
  color: var(--text);
}

.groups [aria-pressed='true'],
.amounts [aria-pressed='true'] {
  background: #1f6596;
  color: #fff;
}

.list {
  flex: 1;
  min-height: 0;
  margin: 12px 0;
  padding: 0 18px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.list > p {
  max-width: 420px;
  margin: 12vh auto;
  color: var(--muted);
  font-size: 15px;
  text-align: center;
  text-wrap: balance;
}

.items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
  gap: 10px;
}

.tile {
  display: grid;
  grid-template-rows: 84px auto;
  align-items: center;
  justify-items: center;
  gap: 4px;
  height: 128px;
  padding: 8px 6px 6px;
  background: rgb(236 226 210 / 0.07);
  content-visibility: auto;
  contain-intrinsic-size: auto 128px;
}

.tile:hover {
  background: rgb(236 226 210 / 0.15);
}

.tile[aria-pressed='true'] {
  background: #1f6596;
}

.tile-picture {
  width: 78px;
  height: 78px;
}

.tile-picture.missing {
  color: var(--faint);
}

.tile > span:last-child {
  display: -webkit-box;
  overflow: hidden;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
  line-height: 1.15;
  text-align: center;
  text-transform: uppercase;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.bottom {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 12px 18px;
  background: #282623;
}

.bottom strong {
  flex: 1 1 160px;
  min-width: 0;
  font-size: 17px;
  text-transform: uppercase;
}

.amounts {
  display: flex;
  gap: 4px;
}

.amounts button {
  min-height: 38px;
}

.amount {
  width: 92px;
  height: 38px;
  padding: 0 10px;
  border: 0;
  background: #1f1d1b;
  color: var(--text);
  font: inherit;
  font-size: 16px;
}

.go {
  height: 38px;
  padding: 0 26px;
  background: #5f7d2a;
  color: #eef7d8;
  font-size: 15px;
  font-weight: 700;
  text-transform: uppercase;
}

.go:hover:not(:disabled) {
  background: #718f34;
}

.go:disabled {
  background: rgb(236 226 210 / 0.08);
  color: var(--faint);
}

@media (max-width: 760px) {
  .items {
    grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
    gap: 6px;
  }

  .top,
  .bottom {
    padding: 10px 12px;
  }

  .groups {
    flex-wrap: nowrap;
    padding: 10px 12px 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .groups button {
    flex: none;
    min-height: 40px;
  }

  .list {
    margin: 10px 0;
    padding: 0 12px;
  }

  .amounts button,
  .amount,
  .go {
    min-height: 44px;
  }

  .go {
    flex: 1;
  }
}
</style>
