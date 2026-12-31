<script setup lang="ts">
import { Copy, Plus, Trash2 } from '@lucide/vue'
import { newLoot } from '../model/goods'
import type { LootProfile } from '../model/logic'
import ListImport from './ListImport.vue'
import LootItems from './LootItems.vue'
import LootSettings from './LootSettings.vue'
import { useProfiles } from './use-profiles'

const { all, open, key, add, change, rename, remove, wearers, show } = useProfiles<LootProfile>('loot', newLoot, 'Loot')
</script>

<template>
  <div class="fields">
    <div class="row">
      <button type="button" class="button small primary" @click="add()"><Plus :size="15" /> New loot</button>
      <button v-if="open" type="button" class="button small" @click="add(open)"><Copy :size="15" /> Copy</button>
      <button v-if="open" type="button" class="button small danger" @click="remove"><Trash2 :size="15" /> Delete</button>
      <ListImport kind="loot" @added="(x) => (key = x)" />
    </div>
    <label v-if="all.length > 1" class="named">Loot
      <select class="field" :value="open?.key" @change="key = Number(($event.target as HTMLSelectElement).value)"><option v-for="x in all" :key="x.key" :value="x.key">{{ x.name }}</option></select>
    </label>
    <section v-if="open">
      <label class="named">Name <input class="field" :value="open.name" maxlength="40" @change="rename(($event.target as HTMLInputElement).value)" /></label>
      <p class="note">{{ wearers.length ? `${wearers.length} on the map ${wearers.length === 1 ? 'has' : 'have'} it.` : 'Select a crate or barrel, then pick it under Holds.' }} <button v-if="wearers.length" type="button" class="link" @click="show">Select them</button></p>
      <LootSettings :loot="open" @change="change" />
    </section>
    <section v-if="open">
      <h3>What can be in it</h3>
      <LootItems :loot="open" @change="change" />
    </section>
  </div>
</template>

<style scoped>
.link {
  text-decoration: underline;
}
</style>
