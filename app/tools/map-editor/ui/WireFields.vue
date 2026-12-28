<script setup lang="ts">
import { Trash2 } from '@lucide/vue'
import { computed, inject, ref, watch } from 'vue'
import type { PrefabFacts } from '../../rust-files/catalog'
import { editorKey } from '../editor'
import { type Connection, WIRE_COLORS, type WireColor } from '../model/logic'
import { readableName } from '../model/prefabs'

/** The sockets of something on the map and what they are connected to, to connect them to others. */
const props = defineProps<{ object: number }>()
const emit = defineEmits<{ /** Somebody wants to see what is on the other end. */ look: [key: number] }>()
const editor = inject(editorKey)!
const { logic, prefabs } = editor

const wires = computed(() => {
  const document = editor.document.value
  void document?.revision.value
  return [...(document?.logic.values() ?? [])].filter((x): x is Connection => x.kind === 'wire' && (x.from === props.object || x.to === props.object))
})
const objectOf = (key: number) => {
  void editor.document.value?.revision.value
  return editor.document.value?.objects.get(key) ?? null
}
const facts = ref<PrefabFacts | null>(null)
const isReading = ref(false)
watch(() => objectOf(props.object)?.prefab, async (id) => {
  facts.value = null
  const path = id === undefined ? undefined : prefabs.pathOf(id)
  if (!path) return
  isReading.value = true
  const found = await editor.factsOf(path)
  if (objectOf(props.object)?.prefab !== id) return
  facts.value = found
  isReading.value = false
}, { immediate: true })
const hasSockets = computed(() => !!facts.value?.inputs?.length || !!facts.value?.outputs?.length)

const nameOf = (key: number) => {
  const found = objectOf(key)
  const path = found && prefabs.pathOf(found.prefab)
  return path ? readableName(path) : 'Unknown object'
}
const usedBy = (side: 'from' | 'to', index: number) => wires.value.find((x) => x[side] === props.object && (side === 'from' ? x.output : x.input) === index)
/** Electricity doesn't go into a hose. The third kind goes with all. */
const ANY = 3
const canTake = (type: number) => !!logic.from && logic.from.object !== props.object && (type === logic.from.type || type === ANY || logic.from.type === ANY)

function start(output: number, type: number) {
  const isSame = logic.from?.object === props.object && logic.from?.output === output
  logic.from = isSame ? null : { object: props.object, output, type }
}

function connect(input: number) {
  const document = editor.document.value!
  const { from } = logic
  if (!from) return
  // One wire to each end, like in the game.
  const old = [...document.logic.values()].filter((x) => x.kind === 'wire' && ((x.from === from.object && x.output === from.output) || (x.to === props.object && x.input === input))).map((x) => x.key)
  document.edit('Connect', () => document.change('logic', [{ key: document.nextKey(), kind: 'wire', from: from.object, output: from.output, to: props.object, input, color: logic.color, points: [] }], old))
  logic.from = null
}

function cut(key: number) {
  const document = editor.document.value!
  document.edit('Delete wire', () => document.change('logic', [], [key]))
}

const sides = computed(() => [
  { side: 'to' as const, name: 'Inputs', one: 'Input', sockets: facts.value?.inputs ?? [] },
  { side: 'from' as const, name: 'Outputs', one: 'Output', sockets: facts.value?.outputs ?? [] },
].filter((x) => x.sockets.length))
const COLOR_NAMES: Record<WireColor, string> = { Gray: 'Gray', Red: 'Red', Green: 'Green', Blue: 'Blue', Yellow: 'Yellow', Pink: 'Pink', Purple: 'Purple', Orange: 'Orange', White: 'White', LightBlue: 'Light blue', Invisible: 'Can’t be seen' }
const isPicked = (index: number) => logic.from?.object === props.object && logic.from.output === index
</script>

<template>
  <div class="wires">
    <p v-if="isReading" class="note">Reading its sockets</p>
    <p v-else-if="!hasSockets" class="note">This has nothing to connect.</p>
    <template v-else>
      <p v-if="logic.from" class="busy">From {{ nameOf(logic.from.object) }}. {{ logic.from.object === object ? 'Click what it goes to on the map.' : 'Pick the input it goes to.' }} <button type="button" class="link" @click="logic.from = null">Cancel</button></p>
      <div v-for="{ side, name, one, sockets } in sides" :key="side" class="sockets">
        <h4>{{ name }}</h4>
        <div v-for="(x, i) in sockets" :key="i" class="socket">
          <button v-if="side === 'to'" type="button" class="main" :disabled="!canTake(x.type)" :title="logic.from ? 'Connect it here' : 'Pick an output first'" @click="connect(i)">{{ x.name || `${one} ${i + 1}` }}</button>
          <button v-else type="button" class="main" title="Start a wire here" :aria-pressed="isPicked(i)" @click="start(i, x.type)">{{ x.name || `${one} ${i + 1}` }}</button>
          <template v-if="usedBy(side, i)">
            <button type="button" class="other" title="Look at it" @click="emit('look', usedBy(side, i)![side === 'to' ? 'from' : 'to'])">{{ nameOf(usedBy(side, i)![side === 'to' ? 'from' : 'to']) }}</button>
            <button type="button" class="icon" aria-label="Delete this wire" title="Delete this wire" @click="cut(usedBy(side, i)!.key)"><Trash2 :size="13" /></button>
          </template>
          <small v-else>free</small>
        </div>
      </div>
      <label class="named" title="Of the wires you connect from now on">Color
        <select v-model="logic.color" class="field"><option v-for="x in WIRE_COLORS" :key="x" :value="x">{{ COLOR_NAMES[x] }}</option></select>
      </label>
    </template>
  </div>
</template>

<style scoped>
.wires {
  display: grid;
  gap: 5px;
  min-width: 0;
}

h4 {
  margin: 3px 0 0;
  color: var(--faint);
  font-size: 12.5px;
  font-weight: 560;
}

.sockets {
  display: grid;
  gap: 2px;
}

.socket {
  display: flex;
  align-items: center;
  min-height: 24px;
  background: var(--well);
}

.main {
  flex: 1;
  min-width: 0;
  min-height: 24px;
  padding: 2px 6px;
  text-align: left;
}

.main:not(:disabled):hover {
  background: var(--hover);
}

.main[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.other {
  max-width: 55%;
  overflow: hidden;
  padding: 2px 4px;
  color: var(--good);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.other:hover {
  text-decoration: underline;
}

.socket small {
  padding: 0 6px;
  color: var(--faint);
}

.icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 22px;
  height: 22px;
  color: var(--faint);
}

.icon:hover {
  color: var(--text);
}

.busy {
  color: var(--warn);
}

.link {
  text-decoration: underline;
}
</style>
