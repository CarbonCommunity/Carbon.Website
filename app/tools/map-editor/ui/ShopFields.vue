<script setup lang="ts">
import { Copy, Plus, Trash2 } from '@lucide/vue'
import { newOrder } from '../model/goods'
import type { Shop } from '../model/logic'
import ListImport from './ListImport.vue'
import ShopOrders from './ShopOrders.vue'
import { useProfiles } from './use-profiles'

const { all, open, key, add, change, rename, remove, wearers, show } = useProfiles<Shop>('shop', () => ({ fixedPrices: true, orders: [newOrder()] }), 'Shop')
</script>

<template>
  <div class="fields">
    <div class="row">
      <button type="button" class="button small primary" @click="add()"><Plus :size="15" /> New shop</button>
      <button v-if="open" type="button" class="button small" @click="add(open)"><Copy :size="15" /> Copy</button>
      <button v-if="open" type="button" class="button small danger" @click="remove"><Trash2 :size="15" /> Delete</button>
      <ListImport kind="shop" @added="(x) => (key = x)" />
    </div>
    <label v-if="all.length > 1" class="named">Shop
      <select class="field" :value="open?.key" @change="key = Number(($event.target as HTMLSelectElement).value)"><option v-for="x in all" :key="x.key" :value="x.key">{{ x.name }}</option></select>
    </label>
    <section v-if="open">
      <label class="named">Name <input class="field" :value="open.name" maxlength="40" @change="rename(($event.target as HTMLInputElement).value)" /></label>
      <p class="note">{{ wearers.length ? `${wearers.length} on the map ${wearers.length === 1 ? 'has' : 'have'} it.` : 'Select a vending machine, then pick it under Sells.' }} <button v-if="wearers.length" type="button" class="link" @click="show">Select them</button></p>
      <label class="check"><input type="checkbox" :checked="open.fixedPrices" @change="change('Change shop', { fixedPrices: ($event.target as HTMLInputElement).checked })" /> Fixed prices</label>
    </section>
    <section v-if="open">
      <h3>For sale</h3>
      <ShopOrders :shop="open" @change="change" />
    </section>
  </div>
</template>

<style scoped>
.link {
  text-decoration: underline;
}
</style>
