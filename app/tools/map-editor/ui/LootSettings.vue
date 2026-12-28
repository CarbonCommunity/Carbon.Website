<script setup lang="ts">
import type { LootProfile } from '../model/logic'
import { MOST_MINUTES } from '../model/ranges'
import RangeField from './RangeField.vue'

/** How much there is in a crate, and when it is full again. */
defineProps<{ loot: LootProfile }>()
const emit = defineEmits<{ change: [name: string, by: Partial<LootProfile>, series?: string] }>()
</script>

<template>
  <RangeField :model-value="loot.min" label="Items at least" :min="0" :max="30" :most="1000" is-whole @update:model-value="(x) => emit('change', 'Change loot', { min: x, max: Math.max(x, loot.max) }, 'min')" />
  <RangeField :model-value="loot.max" label="Items at most" :min="1" :max="30" :most="1000" is-whole @update:model-value="(x) => emit('change', 'Change loot', { max: x, min: Math.min(x, loot.min) }, 'max')" />
  <RangeField :model-value="loot.refreshMinutes" label="New loot after" :min="1" :max="180" :most="MOST_MINUTES" unit="min" @update:model-value="(x) => emit('change', 'Change loot', { refreshMinutes: x }, 'refresh')" />
  <label class="check"><input type="checkbox" :checked="loot.stays" @change="emit('change', 'Change loot', { stays: ($event.target as HTMLInputElement).checked })" /> Stays when empty</label>
</template>
