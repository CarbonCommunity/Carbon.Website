<script setup lang="ts">
import { Check, ChevronRight, Copy, Eye, EyeOff, Image, RotateCcw, Square, Type } from '@lucide/vue'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import type { InterfaceData, InterfaceNode } from '../rust-files/interface'
import { isShownFirst } from '../rust-files/render/interface-view'
import { sizeText } from './interface-size'
import { useCopy } from './use-copy'

/** The objects of an interface, to turn them on and off with everything in them. */
const props = defineProps<{ data: InterfaceData; changes: ReadonlyMap<number, boolean>; selected: number; size: [number, number] | null }>()
const emit = defineEmits<{ change: [changes: ReadonlyMap<number, boolean>]; select: [index: number] }>()

/** With fewer objects than this nobody needs to search. */
const FEW = 30
const MOST_FOUND = 200
/** So many rows are opened from the start. */
const FIRST_ROWS = 9

const { isCopied, copy } = useCopy()
const search = ref('')
const list = useTemplateRef('list')

const children = computed(() => {
  const out: number[][] = props.data.nodes.map(() => [])
  props.data.nodes.forEach(({ parent }, i) => parent >= 0 && out[parent]!.push(i))
  return out
})
const open = ref(openedFirst())

/** From the top down, until there is enough to look at. */
function openedFirst() {
  const out = new Set<number>()
  const { nodes } = props.data
  let rows = 0
  let next = nodes.flatMap((x, i) => (x.parent < 0 ? [i] : []))
  while (next.length && rows < FIRST_ROWS) {
    rows += next.length
    const inside = next.flatMap((i) => children.value[i]!)
    if (rows > 1 && rows + inside.length > FIRST_ROWS * 2) break
    for (const i of next) out.add(i)
    next = inside
  }
  return out
}

const isOn = (i: number) => props.changes.get(i) ?? isShownFirst(props.data.nodes[i]!)
/** Whether each can be seen: nothing in something that is off is. */
const seen = computed(() => {
  const out: boolean[] = []
  props.data.nodes.forEach(({ parent }, i) => out.push(isOn(i) && (parent < 0 || out[parent]!)))
  return out
})

const depths = computed(() => {
  const out: number[] = []
  for (const { parent } of props.data.nodes) out.push(parent < 0 ? 0 : out[parent]! + 1)
  return out
})

const wordOf = ({ name, graphic, scripts }: InterfaceNode) => `${name} ${graphic?.kind === 'text' ? graphic.text : ''} ${scripts.join(' ')}`.toLowerCase()
const found = computed(() => {
  const wanted = search.value.trim().toLowerCase()
  return wanted ? props.data.nodes.flatMap((x, i) => (wordOf(x).includes(wanted) ? [i] : [])) : null
})
const rows = computed(() => {
  if (found.value) return found.value.slice(0, MOST_FOUND)
  const out: number[] = []
  const add = (i: number) => {
    out.push(i)
    if (open.value.has(i)) children.value[i]!.forEach(add)
  }
  props.data.nodes.forEach((x, i) => x.parent < 0 && add(i))
  return out
})

function toggle(i: number) {
  if (!open.value.delete(i)) open.value.add(i)
}

/** Off hides it with all that is in it. On also turns on what it is in, or it still couldn't be seen. */
function turn(i: number, event: MouseEvent) {
  const { nodes } = props.data
  const next = new Map(props.changes)
  const set = (index: number, to: boolean) => (isShownFirst(nodes[index]!) === to ? next.delete(index) : next.set(index, to))
  const to = !seen.value[i]
  set(i, to)
  if (to) for (let at = nodes[i]!.parent; at >= 0; at = nodes[at]!.parent) set(at, true)
  if (event.shiftKey) {
    const all = (index: number) => {
      for (const child of children.value[index]!) {
        set(child, to)
        all(child)
      }
    }
    all(i)
  }
  emit('change', next)
}

/** Something picked in the picture is opened up to. */
watch(
  () => props.selected,
  async (i) => {
    if (i < 0) return
    if (found.value && !rows.value.includes(i)) search.value = ''
    for (let at = props.data.nodes[i]!.parent; at >= 0; at = props.data.nodes[at]!.parent) open.value.add(at)
    await nextTick()
    const box = list.value
    const row = box?.querySelector<HTMLElement>('.current')
    if (!box || !row) return
    // Only the list scrolls, not all of the panel.
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight
  }
)

const iconOf = ({ graphic }: InterfaceNode) => (graphic?.kind === 'text' ? Type : graphic ? Image : Square)
const node = computed(() => props.data.nodes[props.selected])
/** The path of what it shows. */
const picture = computed(() => {
  const graphic = node.value?.graphic
  if (graphic?.kind === 'image') return props.data.sprites[graphic.sprite]?.path ?? ''
  return graphic?.kind === 'picture' ? graphic.path : ''
})
const hex = computed(() => {
  const color = node.value?.graphic?.color
  if (!color) return ''
  const part = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')
  return `#${color.slice(0, color[3] < 0.998 ? 4 : 3).map(part).join('')}`
})
const text = computed(() => (node.value?.graphic?.kind === 'text' ? node.value.graphic.text : ''))
</script>

<template>
  <section class="objects" aria-label="Objects">
    <header>
      <input v-if="data.nodes.length > FEW" v-model="search" type="search" placeholder="Find an object" aria-label="Find an object" />
      <span v-else>Objects</span>
      <button v-if="changes.size" type="button" @click="$emit('change', new Map())"><RotateCcw :size="13" /> Reset</button>
    </header>
    <ul ref="list">
      <li v-for="i in rows" :key="i" :style="{ paddingLeft: `${found ? 4 : 4 + Math.min(depths[i]!, 14) * 12}px` }" :class="{ current: i === selected, off: !seen[i] }">
        <button v-if="children[i]!.length && !found" type="button" class="arrow" :aria-expanded="open.has(i)" :aria-label="`What is in ${data.nodes[i]!.name}`" @click="toggle(i)"><ChevronRight :size="13" /></button>
        <span v-else class="arrow" />
        <button type="button" class="name" :aria-current="i === selected ? 'true' : undefined" :title="data.nodes[i]!.name" @click="$emit('select', i === selected ? -1 : i)" @dblclick="children[i]!.length && !found && toggle(i)">
          <component :is="iconOf(data.nodes[i]!)" :size="12" /> <span>{{ data.nodes[i]!.name }}</span>
        </button>
        <button type="button" class="eye" :aria-pressed="seen[i]" :aria-label="`Show ${data.nodes[i]!.name}`" :title="`${seen[i] ? 'Hide' : 'Show'} it. With Shift, everything in it as well.`" @click="turn(i, $event)"><Eye v-if="seen[i]" :size="14" /><EyeOff v-else :size="14" /></button>
      </li>
      <li v-if="!rows.length" class="none">Nothing has that in its name, text or scripts.</li>
      <li v-else-if="found && found.length > MOST_FOUND" class="none">And {{ (found.length - MOST_FOUND).toLocaleString('en-US') }} more.</li>
    </ul>
    <dl v-if="node">
      <div v-if="size"><dt>Size</dt><dd>{{ sizeText(size) }}</dd></div>
      <div v-if="hex"><dt>Color</dt><dd><i :style="{ background: hex }" />{{ hex }}</dd></div>
      <div v-if="text"><dt>Text</dt><dd class="text">{{ text }}</dd></div>
      <div v-if="picture">
        <dt>Picture</dt>
        <dd><button type="button" :title="picture" @click="copy(picture)">{{ picture.slice(picture.lastIndexOf('/') + 1) }} <Check v-if="isCopied" :size="13" /><Copy v-else :size="13" /></button></dd>
      </div>
      <div v-if="node.scripts.length"><dt>Scripts</dt><dd>{{ node.scripts.join(', ') }}</dd></div>
    </dl>
  </section>
</template>

<style scoped>
.objects {
  border-bottom: 1px solid var(--line);
  background: var(--bg-sunken);
  font-size: 13px;
}

header {
  display: flex;
  gap: 8px;
  align-items: center;
  height: 34px;
  padding: 0 12px;
  border-bottom: 1px solid var(--line);
  color: var(--faint);
}

header input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
}

header input:focus {
  outline: none;
}

header:has(input:focus-visible) {
  box-shadow: inset 0 -1px var(--ember);
}

header input::placeholder {
  color: var(--faint);
}

header button {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  height: 100%;
  margin-left: auto;
  color: var(--muted);
}

header button:hover {
  color: var(--text);
}

ul {
  position: relative;
  max-height: 260px;
  padding: 4px 0;
  overflow-y: auto;
  list-style: none;
  scrollbar-width: thin;
}

li {
  display: flex;
  height: 24px;
  color: var(--muted);
  /* A few of them have thousands. */
  content-visibility: auto;
  contain-intrinsic-height: 24px;
}

li:hover {
  background: var(--surface);
  color: var(--text);
}

.current,
.current:hover {
  background: var(--raised);
  color: var(--text);
}

.off .name {
  opacity: 0.45;
}

.none {
  padding: 3px 12px;
  color: var(--faint);
}

.arrow {
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  color: var(--faint);
}

.arrow svg {
  transition: transform 0.12s;
}

.arrow[aria-expanded='true'] svg {
  transform: rotate(90deg);
}

.name {
  display: flex;
  flex: 1;
  gap: 6px;
  align-items: center;
  min-width: 0;
  text-align: left;
}

.name svg {
  flex: none;
  color: var(--faint);
}

.name span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.eye {
  display: grid;
  flex: none;
  place-items: center;
  width: 34px;
  color: var(--faint);
}

.eye:hover {
  color: var(--text);
}

.off .eye {
  opacity: 0.6;
}

dl {
  padding: 5px 12px 7px;
  border-top: 1px solid var(--line);
  font-size: 12.5px;
}

dl div {
  display: flex;
  gap: 16px;
  justify-content: space-between;
  padding: 2px 0;
}

dt {
  color: var(--faint);
}

dd {
  min-width: 0;
  margin: 0;
  color: var(--muted);
  text-align: right;
  overflow-wrap: anywhere;
}

dd i {
  display: inline-block;
  width: 11px;
  height: 11px;
  margin-right: 6px;
  border: 1px solid var(--line-strong);
  vertical-align: -1px;
}

.text {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

dd button {
  color: var(--muted);
  overflow-wrap: anywhere;
}

dd button:hover {
  color: var(--text);
}

dd button svg {
  display: inline;
  vertical-align: -2px;
}

@media (pointer: coarse) {
  li {
    height: 36px;
    contain-intrinsic-height: 36px;
  }

  .arrow {
    width: 32px;
  }

  .eye {
    width: 44px;
  }
}
</style>
