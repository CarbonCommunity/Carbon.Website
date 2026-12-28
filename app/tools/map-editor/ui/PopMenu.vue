<script setup lang="ts">
import { Check } from '@lucide/vue'
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import type { MenuItem } from './menus'

/** A small list of things to do, above everything else. A panel would cut it off at its edges. */
export interface PopItem extends MenuItem {
  about?: string
}
const props = defineProps<{ items: PopItem[]; label: string; /** Where it opens: a corner of what was clicked, or the pointer. */ at: { x: number; y: number }; /** What opened it closes it too. */ opener?: HTMLElement | null }>()
const emit = defineEmits<{ close: [] }>()
const root = useTemplateRef('root')
const place = ref({ left: `${props.at.x}px`, top: `${props.at.y}px`, visibility: 'hidden' as 'hidden' | 'visible' })

function close() {
  emit('close')
  props.opener?.focus({ preventScroll: true })
}

function run(item: PopItem) {
  close()
  item.run?.()
}

function step(by: number) {
  const all = [...root.value!.querySelectorAll<HTMLElement>('button:not(:disabled)')]
  const at = all.indexOf(document.activeElement as HTMLElement)
  all.at(at < 0 ? (by > 0 ? 0 : -1) : (at + by) % all.length)?.focus()
}

const away = (event: Event) => !root.value?.contains(event.target as Node) && !props.opener?.contains(event.target as Node) && emit('close')
const leave = () => emit('close')
onMounted(async () => {
  addEventListener('pointerdown', away, true)
  addEventListener('blur', leave)
  await nextTick()
  const box = root.value?.getBoundingClientRect()
  if (!box) return
  // Without room below it opens to the top, from the other edge of what was clicked.
  const edge = props.opener?.getBoundingClientRect().top ?? props.at.y
  const top = props.at.y + box.height > innerHeight - 6 ? edge - box.height : props.at.y
  place.value = { left: `${Math.max(6, Math.min(props.at.x, innerWidth - box.width - 6))}px`, top: `${Math.max(6, top)}px`, visibility: 'visible' }
  await nextTick()
  root.value?.focus({ preventScroll: true })
})
onBeforeUnmount(() => {
  removeEventListener('pointerdown', away, true)
  removeEventListener('blur', leave)
})
</script>

<template>
  <Teleport to=".map-editor">
    <div ref="root" class="pop-menu" role="menu" tabindex="-1" :aria-label="label" :style="place" @contextmenu.prevent @keydown.esc.stop="close" @keydown.down.prevent.stop="step(1)" @keydown.up.prevent.stop="step(-1)">
      <template v-for="(item, i) in items" :key="i">
        <hr v-if="item.starts && i" />
        <button type="button" role="menuitem" :disabled="item.isOff" @click="run(item)">
          <component :is="item.icon" v-if="item.icon" :size="14" /><Check v-else-if="item.isOn" :size="14" /><i v-else />
          <span>{{ item.name }}<small v-if="item.about">{{ item.about }}</small></span><kbd v-if="item.key">{{ item.key }}</kbd>
        </button>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.pop-menu {
  position: fixed;
  z-index: 80;
  display: grid;
  min-width: 190px;
  max-width: 330px;
  max-height: min(460px, calc(100vh - 12px));
  padding: 4px;
  overflow-y: auto;
  border: 1px solid var(--line-strong);
  outline: none;
  background: var(--menu);
  backdrop-filter: var(--frost);
  box-shadow: 0 12px 34px rgb(0 0 0 / 0.55);
  scrollbar-width: thin;
}

hr {
  height: 1px;
  margin: 4px 3px;
  border: 0;
  background: var(--line);
}

button {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 25px;
  padding: 2px 8px;
  text-align: left;
}

button:hover:not(:disabled),
button:focus-visible {
  outline: none;
  background: var(--ember-deep);
  color: #fff;
}

button:disabled {
  color: var(--faint);
  opacity: 0.6;
}

svg,
i {
  flex: none;
  width: 14px;
  color: var(--muted);
}

button:is(:hover, :focus-visible):not(:disabled) :is(svg, small, kbd) {
  color: inherit;
}

span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
}

small {
  display: block;
  color: var(--faint);
  font-size: 12px;
  line-height: 1.3;
}

kbd {
  color: var(--faint);
  font: inherit;
  font-size: 11.5px;
}
</style>
