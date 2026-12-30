<script setup lang="ts">
import { computed, type Component } from 'vue'
import type { Container, Item, Slot } from '../../server/calls'
import { number } from '../format'
import ItemPicture from '../ui/ItemPicture.vue'
import { placeOf, type Drag } from './use-drag'
import { describeItem, type InventoryState } from './use-inventory'

/** Slots of one container in a row, or in as many rows as `columns` makes. */
const props = defineProps<{ inventory: InventoryState; drag: Drag; container: Container; label: string; count: number; columns: number; /** The first slot, when the ones before it are elsewhere. */ first?: number; /** Drawn in empty slots. */ icon?: Component; /** Instead of how many of it there are. */ badge?: string }>()
const { data, placing, itemAt, isPicked, isLifted, isOver, canMove, press, lifted } = props.inventory

const slots = computed(() =>
  Array.from({ length: props.count }, (_, i) => {
    const slot: Slot = { container: props.container, position: (props.first ?? 0) + i }
    return { slot, item: itemAt(slot) }
  })
)
const isFixed = computed(() => !canMove(props.container))

const labelOf = (position: number) => (props.count > 1 ? `${props.label} ${position + 1}` : props.label)
/** A weapon says how much is loaded, everything else how many there are. */
function amountOf(item: Item) {
  if (props.badge) return props.badge
  if (item.details?.ammo) return number(item.details.ammo.loaded)
  return item.amount > 1 ? `x${number(item.amount)}` : ''
}
/** One for each place for an attachment, and whether it's taken. */
function pipsOf({ details }: Item) {
  if (!details?.inside?.hasVisibleSlots) return []
  return Array.from({ length: Math.min(6, details.inside.capacity) }, (_, i) => details.contents.some((x) => x.position === i))
}
/** What stays behind while the pointer carries some of it. */
const isEmptied = (slot: Slot) => isLifted(slot) && lifted.value!.amount >= lifted.value!.item.amount
</script>

<template>
  <div class="slots" role="group" :aria-label="label" :style="{ '--columns': columns }" @contextmenu.prevent @dragstart.prevent>
    <!-- Without the last one, the browser drags everything that is selected, names and all. -->
    <div v-for="{ slot, item } in slots" :key="slot.position" class="place">
      <button
        type="button"
        class="slot"
        :class="{ waiting: !data, target: placing && !isPicked(slot) && !isFixed, lifted: isEmptied(slot), over: isOver(slot), active: container === 'belt' && slot.position === data?.activeSlot, fixed: isFixed }"
        :data-place="placeOf(slot)"
        :aria-pressed="isPicked(slot)"
        :aria-label="item ? describeItem(item) : `Empty, ${labelOf(slot.position)}`"
        :title="item ? describeItem(item) : undefined"
        :disabled="!item && (!placing || isFixed)"
        @click="drag.isClick() && press(slot)"
        @pointerdown="drag.grab($event, slot)"
        @mousedown.middle.prevent
      >
        <template v-if="item">
          <ItemPicture v-if="item.details?.blueprint" class="sheet" short-name="blueprintbase" />
          <ItemPicture :class="{ drawn: item.details?.blueprint }" :short-name="item.details?.blueprint || item.shortName" />
          <span v-if="item.hasCondition" class="condition"><i :style="{ height: `${item.conditionLeft * 100}%` }" /></span>
          <span v-if="pipsOf(item).length" class="pips"><i v-for="(isTaken, i) in pipsOf(item)" :key="i" :class="{ taken: isTaken }" /></span>
          <span v-if="amountOf(item)" class="amount numbers">{{ amountOf(item) }}</span>
        </template>
        <component :is="icon" v-else-if="icon" class="icon" aria-hidden="true" />
      </button>
      <span v-if="container === 'belt'" class="key numbers" aria-hidden="true">{{ slot.position + 1 }}</span>
    </div>
  </div>
</template>

<style scoped>
/* Without pictures both are names, one over the other. The item on it matters more. */
.sheet :deep(.name) {
  display: none;
}

.slots {
  display: grid;
  grid-template-columns: repeat(var(--columns), var(--slot));
  gap: var(--gap);
}

.slot {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: var(--slot);
  overflow: hidden;
  background: var(--slot-color, rgb(236 226 210 / 0.075));
  transition: background 0.1s;
}

.slot > :deep(.item-picture) {
  grid-area: 1 / 1;
}

.sheet {
  width: 100%;
  height: 100%;
}

.slot > .drawn {
  width: 66%;
  height: 66%;
}

.slot.lifted > :not(.icon) {
  opacity: 0.25;
}

.slot:disabled {
  opacity: 1;
  cursor: default;
}

.slot:not(:disabled):hover {
  background: rgb(236 226 210 / 0.15);
}

.waiting {
  animation: waiting 0.9s ease-in-out infinite alternate;
}

@keyframes waiting {
  to {
    background: rgb(236 226 210 / 0.03);
  }
}

.icon {
  width: 44%;
  height: 44%;
  color: var(--text);
  opacity: 0.16;
  stroke-width: 1.4;
}

.slot.target {
  box-shadow: inset 0 0 0 1px rgb(127 169 201 / 0.45);
}

.slot.active {
  background: rgb(127 169 201 / 0.3);
}

.slot.active:hover {
  background: rgb(127 169 201 / 0.38);
}

.slot[aria-pressed='true'],
.slot[aria-pressed='true']:hover,
.slot.over,
.slot.over:hover {
  background: var(--picked);
}

.condition {
  position: absolute;
  inset: 0 auto 0 0;
  display: flex;
  align-items: flex-end;
  width: max(3px, calc(var(--slot) * 0.06));
  background: rgb(143 184 59 / 0.2);
}

.condition i {
  width: 100%;
  background: #84a83a;
}

.pips {
  position: absolute;
  top: 5px;
  left: calc(var(--slot) * 0.06 + 5px);
  display: grid;
  gap: 3px;
}

.pips i {
  width: max(4px, calc(var(--slot) * 0.065));
  aspect-ratio: 1;
  background: rgb(236 226 210 / 0.28);
}

.pips .taken {
  background: #ece8e2;
}

.amount {
  position: absolute;
  right: 6px;
  bottom: 2px;
  color: rgb(236 232 226 / 0.78);
  font-size: max(11px, calc(var(--slot) * 0.19));
  font-weight: 700;
  line-height: 1.3;
  text-shadow: 0 0 3px #000, 0 1px 2px #000;
}

.key {
  display: block;
  color: var(--muted);
  font-size: 12px;
  line-height: 18px;
  text-align: center;
}
</style>
