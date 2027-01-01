<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import type { Catalog } from '../rust-files/catalog'
import type { AssetClient } from '../rust-files/client'
import type { Inspected } from '../rust-files/components'
import Inspector from './Inspector.vue'

/** The values in an asset that isn't a prefab. Ferrite has none for what it turned into something else, like pictures and sounds. */
const props = defineProps<{ path: string; catalog: Catalog; client: AssetClient; opensFirst: boolean }>()

const items = shallowRef<Inspected[] | null>(null)
const problem = ref('')

async function read() {
  problem.value = ''
  try {
    items.value = await props.client.objectsAt(props.path)
  } catch (ex) {
    problem.value = ex instanceof Error ? ex.message : String(ex)
  }
}
void read()
</script>

<template>
  <section v-if="problem || items?.length || (opensFirst && !items)" class="values" aria-label="Values">
    <p v-if="problem" role="alert">It couldn’t be read. {{ problem }} <button type="button" @click="read">Try again</button></p>
    <p v-else-if="!items" role="status">Reading it</p>
    <Inspector v-else :items="items" :path="path" :catalog="catalog" :client="client" :opens-first="opensFirst" />
  </section>
</template>

<style scoped>
.values {
  border: 1px solid var(--line);
  border-bottom: 0;
  background: var(--surface);
}

p {
  padding: 8px 12px 10px;
  border-bottom: 1px solid var(--line);
  color: var(--faint);
  font-size: 12.5px;
}

p button {
  color: var(--text);
  text-decoration: underline;
}
</style>
