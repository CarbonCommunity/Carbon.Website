<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { computed, ref } from 'vue'
import type { EntityFlag } from '../../../server/entity-tools'

/** The flags of what is selected, the way the game calls them. What they do is up to each entity. */
const props = defineProps<{ flags: EntityFlag[]; /** Of each that is selected. */ states: number[] }>()
const emit = defineEmits<{ change: [flag: EntityFlag, isOn: boolean] }>()

const showsAll = ref(false)
const RESERVED = /^Reserved/
const isSet = (flag: EntityFlag) => props.states.some((x) => (x & flag.value) !== 0)
const isWhole = (flag: EntityFlag) => props.states.every((x) => (x & flag.value) !== 0)
/** Reserved ones mean something else in every entity, so only those that are on are worth a look. */
const known = computed(() => props.flags.filter((x) => !RESERVED.test(x.name)))
const reserved = computed(() => props.flags.filter((x) => RESERVED.test(x.name)))
const shown = computed(() => [...known.value, ...reserved.value.filter((x) => showsAll.value || isSet(x))])
</script>

<template>
  <section>
    <h3>Flags</h3>
    <div class="flags">
      <label v-for="x in shown" :key="x.value" class="check"><input type="checkbox" :checked="isWhole(x)" :indeterminate="isSet(x) && !isWhole(x)" @change="emit('change', x, ($event.target as HTMLInputElement).checked)" /> <span translate="no" :title="x.name">{{ x.name }}</span></label>
    </div>
    <button v-if="reserved.length" type="button" class="more" :aria-expanded="showsAll" @click="showsAll = !showsAll">{{ showsAll ? 'Fewer flags' : 'All flags' }} <ChevronDown :size="13" /></button>
  </section>
</template>

<style scoped>
.flags {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1px 14px;
}

.flags span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.flags input:indeterminate {
  background: #55584d;
}

.more {
  display: flex;
  align-items: center;
  gap: 5px;
  justify-self: start;
  height: 22px;
  color: var(--muted);
}

.more:hover {
  color: var(--text);
}

.more[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
</style>
