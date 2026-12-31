<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Vec3 } from '../../../map-editor/format/world-file'
import VectorField from '../../../map-editor/ui/VectorField.vue'
import type { EntityValue } from '../../../server/entity-tools'

/** One thing about an entity. What somebody types stays there while the server tells what it is by now. What is in the slot goes next to where they type. */
const props = defineProps<{ value: EntityValue; label: string; about?: string; /** The label is a name out of the game's code. */ isCode?: boolean; /** What the server said is wrong with what was typed. */ problem?: string }>()
const emit = defineEmits<{ change: [value: string] }>()

const typed = ref<string | null>(null)
/** Numbers of the game have more places than anybody wants to read. */
const shown = computed(() => (props.value.kind === 'number' ? String(Math.round(Number(props.value.value) * 1000) / 1000) : props.value.value))
const vector = computed(() => props.value.value.split(' ').map(Number) as Vec3)

function commit() {
  const text = typed.value?.trim().replace(props.value.kind === 'number' ? ',' : '', props.value.kind === 'number' ? '.' : '')
  typed.value = null
  if (text !== undefined && text !== shown.value) emit('change', text)
}

/** The keys are for the map again after it, such as the one that undoes this. */
function pick({ target }: Event) {
  const list = target as HTMLSelectElement
  emit('change', list.value)
  list.blur()
}

function undo(event: KeyboardEvent) {
  if (typed.value === null) return
  event.stopPropagation()
  typed.value = null
}
</script>

<template>
  <div class="value">
    <label v-if="value.kind === 'toggle'" class="check" :title="about"><input type="checkbox" :checked="value.value === '1'" @change="emit('change', ($event.target as HTMLInputElement).checked ? '1' : '0')" /> <span :translate="isCode ? 'no' : undefined">{{ label }}</span></label>
    <VectorField v-else-if="value.kind === 'vector'" :label="label" :value="vector" is-slow :title="about" :translate="isCode ? 'no' : undefined" @change="(axis, x) => emit('change', vector.map((y, i) => (i === axis ? x : y)).join(' '))" />
    <label v-else class="named" :title="about">
      <span class="name" :translate="isCode ? 'no' : undefined">{{ label }}</span>
      <select v-if="value.kind === 'choice'" class="field" :value="value.value" :translate="isCode ? 'no' : undefined" @change="pick">
        <option v-if="!value.choices.includes(value.value)" :value="value.value">{{ value.value }}</option>
        <option v-for="x in value.choices" :key="x" :value="x">{{ x }}</option>
      </select>
      <span v-else class="typed"><input class="field" type="text" autocomplete="off" spellcheck="false" :inputmode="value.kind === 'text' ? undefined : value.kind === 'number' ? 'decimal' : 'numeric'" :value="typed ?? shown" @input="typed = ($event.target as HTMLInputElement).value" @change="commit" @blur="typed = null" @keydown.enter="($event.target as HTMLInputElement).blur()" @keydown.esc="undo" /><slot /></span>
    </label>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </div>
</template>

<style scoped>
.value {
  min-width: 0;
}

.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.typed {
  display: flex;
  gap: 4px;
  min-width: 0;
}

.typed .field {
  flex: 1;
  min-width: 0;
}

.check span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.problem {
  padding: 3px 0 4px;
  color: #ef7b6c;
  font-size: 12.5px;
  line-height: 1.35;
}
</style>
