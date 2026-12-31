<script setup lang="ts">
import { Plus, X } from '@lucide/vue'
import { computed } from 'vue'
import ItemPicker from '../../layout-designer/ui/inspector/ItemPicker.vue'
import { HAS_NEXT_CARBON } from '../model/awaited'
import { MOST_ORDERS, newOrder } from '../model/goods'
import type { Shop, ShopOrder } from '../model/logic'

/** What a shop sells, to change it. */
const props = defineProps<{ shop: Shop }>()
const emit = defineEmits<{ change: [name: string, by: Partial<Shop>] }>()

function set(index: number, by: Partial<ShopOrder>) {
  emit('change', 'Change shop', { orders: props.shop.orders.map((x, i) => (i === index ? { ...x, ...by } : x)) })
}
function digits(event: Event) {
  const field = event.target as HTMLInputElement
  return (field.value = field.value.replace(/\D/g, '')) || undefined
}
const hasSkins = computed(() => props.shop.orders.some((x) => x.skin || x.currencySkin))
const typed = (event: Event) => Math.max(1, Math.round(Number((event.target as HTMLInputElement).value) || 0))
</script>

<template>
  <div class="orders">
    <div class="entries">
      <div v-for="(x, i) in shop.orders" :key="i" class="entry">
        <div class="line">
          <input class="field" type="number" min="1" aria-label="Amount" :value="x.amount" @change="set(i, { amount: typed($event) })" />
          <ItemPicker :value="x.item" label="Item for sale" @change="(item) => set(i, { item })" />
          <button type="button" class="icon" aria-label="Take it out" @click="emit('change', 'Change shop', { orders: shop.orders.filter((_, at) => at !== i) })"><X :size="14" /></button>
        </div>
        <div class="line">
          for <input class="field" type="number" min="1" aria-label="Price" :value="x.price" @change="set(i, { price: typed($event) })" />
          <ItemPicker :value="x.currency" label="Paid with" @change="(currency) => set(i, { currency })" />
        </div>
        <div class="line skins">
          <label :title="x.blueprint ? 'Blueprints have no skins' : 'The ID of the skin it is sold with'">Skin <input class="field" inputmode="numeric" maxlength="20" placeholder="None" aria-label="Skin ID of the item for sale" :disabled="x.blueprint" :value="x.skin ?? ''" @change="set(i, { skin: digits($event) })" /></label>
          <label title="With an ID here, only items with that skin are taken as payment">for skin <input class="field" inputmode="numeric" maxlength="20" placeholder="Any" aria-label="Skin ID of the price" :value="x.currencySkin ?? ''" @change="set(i, { currencySkin: digits($event) })" /></label>
        </div>
        <div class="line">
          <input class="field" type="number" min="1" aria-label="Sales until it is sold out" :value="x.stock" @change="set(i, { stock: typed($event) })" /> in stock, full again after
          <input class="field" type="number" min="1" aria-label="Minutes until it is full again" :value="x.refillMinutes" @change="set(i, { refillMinutes: typed($event) })" /> min
        </div>
        <label class="check"><input type="checkbox" :checked="x.blueprint" @change="set(i, { blueprint: ($event.target as HTMLInputElement).checked })" /> Its blueprint</label>
      </div>
    </div>
    <p v-if="hasSkins && !HAS_NEXT_CARBON" class="note">Skins in shops need the next version of Carbon. Until then, servers sell the plain items and take any skin.</p>
    <button v-if="shop.orders.length < MOST_ORDERS" type="button" class="button small" @click="emit('change', 'Add an item', { orders: [...shop.orders, newOrder()] })"><Plus :size="15" /> Add an item</button>
    <p v-else class="note">Vending machines have room for {{ MOST_ORDERS }}.</p>
  </div>
</template>

<style scoped>
.orders {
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

.skins label {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 4px;
  min-width: 0;
  white-space: nowrap;
}

.line.skins .field {
  flex: 1 1 60px;
  width: 60px;
}

.skins .field:disabled {
  opacity: 0.45;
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

.line > .field:first-child,
.line > .field:first-of-type {
  flex: 0 0 42px;
}
</style>
