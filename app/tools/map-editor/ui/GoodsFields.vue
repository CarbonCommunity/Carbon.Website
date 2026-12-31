<script setup lang="ts">
import { Copy, Pencil } from '@lucide/vue'
import { computed, inject, onMounted, ref, watch } from 'vue'
import ItemIcon from '../../rust-files/ItemIcon.vue'
import type { Stock } from '../../rust-files/stock'
import { itemById, loadItems } from '../../layout-designer/state/items'
import { editorKey } from '../editor'
import { newLoot, newOrder } from '../model/goods'
import type { LootProfile, Shop } from '../model/logic'
import { readableName } from '../model/prefabs'
import LootItems from './LootItems.vue'
import LootSettings from './LootSettings.vue'
import ShopOrders from './ShopOrders.vue'
import { useProfiles } from './use-profiles'

/** What is in the crate, or on sale at the machine, that is selected. As the game has it until somebody changes it. */
const props = defineProps<{ object: number; path: string; kind: 'loot' | 'shop' }>()
const emit = defineEmits<{ list: [] }>()
const editor = inject(editorKey)!
onMounted(loadItems)

const isShop = computed(() => props.kind === 'shop')
const loot = useProfiles<LootProfile>('loot', newLoot, 'Loot')
const shops = useProfiles<Shop>('shop', () => ({ fixedPrices: true, orders: [newOrder()] }), 'Shop')
const lists = computed(() => (isShop.value ? shops.all.value : loot.all.value))
const options = computed(() => {
  void editor.document.value?.revision.value
  return editor.optionsOf(props.object)
})
const name = computed(() => options.value?.[props.kind])
const own = computed(() => lists.value.find((x) => x.name === name.value) ?? null)
// The lists change the one that is open.
watch(own, (value) => (loot.key.value = shops.key.value = value?.key ?? null), { immediate: true, flush: 'sync' })
const others = computed(() => (isShop.value ? shops : loot).wearers.value.length - 1)

const game = ref<Stock | null>(null)
const isReading = ref(false)
watch(() => props.path, async (path) => {
  game.value = null
  isReading.value = true
  const found = await editor.stockOf(path)
  if (props.path !== path) return
  game.value = found
  isReading.value = false
}, { immediate: true })

const MOST = 8
const isAll = ref(false)
watch(() => props.path, () => (isAll.value = false))
const percent = (weight: number) => (weight < 1 ? '<1%' : `${Math.round(weight)}%`)
const rows = computed(() => {
  const amount = (min: number, max: number) => (max > min ? `${min} to ${max}` : min > 1 ? String(min) : '')
  if (isShop.value) return (game.value?.orders ?? []).map((x) => ({ item: x.item, amount: amount(x.amount, x.amount), blueprint: x.blueprint, currency: x.currency, side: x.price.toLocaleString('en-US') }))
  return (game.value?.loot?.items ?? []).map((x) => ({ item: x.item, amount: amount(x.min, x.max), blueprint: x.blueprint, currency: 0, side: percent(x.weight) }))
})
const shown = computed(() => (isAll.value ? rows.value : rows.value.slice(0, MOST)))
const nameOf = (id: number) => itemById(id)?.DisplayName ?? String(id)

/** The game's own as a list that can be changed. */
function fromGame(): Partial<Shop> | Partial<LootProfile> {
  const { orders, loot: found } = game.value ?? {}
  if (isShop.value) return { fixedPrices: true, orders: orders?.map(({ stock, refill, delay, ...x }) => ({ ...x, stock, refillMinutes: Math.max(1, Math.ceil(((stock / Math.max(1, refill)) * delay) / 60)) })) ?? [newOrder()] }
  return found ? { ...newLoot(), ...found, items: found.items.map((x) => ({ ...x })) } : newLoot()
}

/** A list only for this one, from what it has now. */
function makeOwn() {
  const document = editor.document.value!
  const { value: from } = own
  const wanted = from?.name ?? readableName(props.path)
  const taken = new Set(lists.value.map((x) => x.name))
  let free = wanted
  const [, stem, number] = wanted.match(/^(.*?)(?: (\d+))?$/)!
  for (let i = Number(number ?? 1) + 1; taken.has(free); i++) free = `${stem} ${i}`
  const content = from ? (JSON.parse(JSON.stringify(from)) as typeof from) : fromGame()
  const item = { ...content, key: document.nextKey(), kind: props.kind, name: free } as LootProfile | Shop
  document.edit(isShop.value ? 'Change shop' : 'Change loot', () => document.change('logic', [item, { ...(options.value ?? { key: document.nextKey(), kind: 'options', object: props.object }), [props.kind]: free }]))
}
</script>

<template>
  <div class="goods">
    <label class="named">{{ isShop ? 'Sells' : 'Holds' }}
      <select class="field" :value="name ?? ''" @change="editor.setOptions([object], { [kind]: ($event.target as HTMLSelectElement).value || undefined })">
        <option value="">As the game has it</option>
        <option v-for="x in lists" :key="x.key" :value="x.name">{{ x.name }}</option>
        <option v-if="name && !own" :value="name">{{ name }} (not on this map)</option>
      </select>
    </label>
    <template v-if="own">
      <p v-if="others > 0" class="note">{{ others }} {{ others === 1 ? 'other has' : 'others have' }} the same, and {{ others === 1 ? 'changes' : 'change' }} with it. <button type="button" class="link" @click="makeOwn"><Copy :size="12" /> Only change this one</button></p>
      <template v-if="isShop">
        <label class="check"><input type="checkbox" :checked="(own as Shop).fixedPrices" @change="shops.change('Change shop', { fixedPrices: ($event.target as HTMLInputElement).checked })" /> Fixed prices</label>
        <ShopOrders :shop="own as Shop" @change="shops.change" />
      </template>
      <template v-else>
        <LootSettings :loot="own as LootProfile" @change="loot.change" />
        <LootItems :loot="own as LootProfile" :most="MOST" @change="loot.change" />
      </template>
    </template>
    <template v-else-if="!name">
      <p v-if="isReading" class="note">Reading what the game has in it</p>
      <ul v-else-if="rows.length" class="rows">
        <li v-for="(x, i) in shown" :key="i"><ItemIcon v-if="itemById(x.item)" class="icon" :short-name="itemById(x.item)!.ShortName" /><span class="name" :title="nameOf(x.item)">{{ x.amount }} {{ nameOf(x.item) }}{{ x.blueprint ? ' (blueprint)' : '' }}</span><small :title="x.currency ? nameOf(x.currency) : 'How likely each of them is'">{{ x.side }} <ItemIcon v-if="x.currency && itemById(x.currency)" class="icon" :short-name="itemById(x.currency)!.ShortName" /></small></li>
      </ul>
      <button v-if="shown.length < rows.length" type="button" class="link" @click="isAll = true">Show {{ rows.length - shown.length }} more</button>
      <button v-if="!isReading" type="button" class="button small main" :title="rows.length ? 'Starts with what the game has' : 'Starts with a new list'" @click="makeOwn"><Pencil :size="14" /> {{ isShop ? 'Change what it sells' : 'Change what it holds' }}</button>
    </template>
    <button v-if="lists.length" type="button" class="link all" @click="emit('list')">All {{ isShop ? 'shops' : 'loot' }} on this map</button>
  </div>
</template>

<style scoped>
.goods {
  display: grid;
  gap: 5px;
  min-width: 0;
  padding-bottom: 6px;
}

.rows {
  display: grid;
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.rows li {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 24px;
  padding: 0 6px;
  background: var(--well);
}

.rows .name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rows small {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.icon {
  flex: none;
  width: 18px;
  height: 18px;
  object-fit: contain;
}

.link {
  justify-self: start;
  color: var(--muted);
  text-decoration: underline;
}

.link:hover {
  color: var(--text);
}

.link svg {
  display: inline;
  vertical-align: -1px;
}
</style>
