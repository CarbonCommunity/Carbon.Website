<script setup lang="ts">
import { ArrowDownToLine, Crosshair, Layers, MousePointerClick, Move, PackageOpen, Trash2, UserRound, Wrench } from '@lucide/vue'
import { computed, ref, shallowRef, watch } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import { CONTENT_KINDS, searchContent, type Content, type Item, type Slot } from '../../server/calls'
import { number } from '../format'
import { itemInfo, nameOfItem, stackOfItem } from '../items'
import { usePanel } from '../panel'
import ContentPicture from '../ui/ContentPicture.vue'
import ItemPicture from '../ui/ItemPicture.vue'
import { useContentFiles } from '../use-content'
import ItemSlots from './ItemSlots.vue'
import { placeOf, type Drag } from './use-drag'
import { describeItem, type InventoryState } from './use-inventory'

/** The selected item, as the game shows it over the inventory. While something is dragged, the ways out are here. */
const props = defineProps<{ inventory: InventoryState; drag: Drag }>()
const { data, picked, pickedItem: item, placing, isFull, canMove, put, lifted, isOver, unload } = props.inventory
const { session, can, open } = usePanel()

const DROP: Slot = { container: 'drop', position: 0 }
const DELETE: Slot = { container: 'delete', position: 0 }

const details = computed(() => item.value?.details)
const title = computed(() => {
  if (!item.value) return ''
  return details.value?.name || (details.value?.blueprint ? `${nameOfItem(details.value.blueprint)} blueprint` : nameOfItem(item.value.shortName))
})
const description = computed(() => item.value && itemInfo(details.value?.blueprint || item.value.shortName)?.description)
const isMovable = computed(() => !!picked.value && canMove(picked.value.container))

const meters = computed(() => {
  if (!item.value) return []
  const { hasCondition, condition, maxCondition, conditionLeft, amount, shortName } = item.value
  const ammo = details.value?.ammo
  const stack = stackOfItem(shortName)
  return [
    ...(hasCondition ? [{ label: 'Condition', icon: Wrench, part: conditionLeft, text: `${Math.round(condition)} of ${Math.round(maxCondition)}` }] : []),
    ...(ammo ? [{ label: 'Loaded', icon: Crosshair, part: ammo.capacity ? ammo.loaded / ammo.capacity : 0, text: `${ammo.loaded} of ${ammo.capacity}` }] : []),
    ...(amount > 1 || stack > 1 ? [{ label: 'Amount', icon: Layers, part: stack ? amount / stack : 1, text: stack ? `${number(amount)} of ${number(stack)}` : number(amount) }] : []),
  ]
})

const facts = computed(() => {
  const rows: [label: string, value: string][] = []
  if (!item.value || !details.value) return rows
  const { name, text, ammo, contents, inside, ownership } = details.value
  if (name) rows.push(['Item', nameOfItem(item.value.shortName)])
  if (text) rows.push(['Written on it', text])
  if (ammo?.shortName) rows.push(['Ammo', nameOfItem(ammo.shortName)])
  if (contents.length && !inside) rows.push(['In it', contents.map((x) => `${nameOfItem(x.shortName)}${x.amount > 1 ? ` x${number(x.amount)}` : ''}`).join(', ')])
  if (ownership.length) rows.push(['From', ownership.map((x) => `${x.name}${x.reason ? ` (${x.reason})` : ''}`).join(', ')])
  return rows
})

/** How many the piece beside the slider is. Half of it until someone says otherwise. */
const part = ref(1)
const canSplit = computed(() => isFull.value && isMovable.value && (item.value?.amount ?? 0) > 1)
const keyOf = (x: Item | undefined) => x && (x.uid ?? `${x.shortName} ${x.position}`)
watch(
  () => keyOf(item.value),
  () => (part.value = Math.max(1, Math.floor((item.value?.amount ?? 0) / 2))),
  { immediate: true }
)
watch(
  () => item.value?.amount,
  (amount) => (part.value = Math.min(part.value, Math.max(1, (amount ?? 1) - 1)))
)
/** Waits for the slot it goes to, or not anymore. */
const place = (amount: number) => (placing.value = placing.value === amount ? 0 : amount)

const urlOf = useContentFiles()
/** The picture on a photo. The item only knows which one it is, so its file comes from the server. */
const photo = shallowRef<Content | null>(null)
watch(
  () => (can('content_view') ? details.value?.content : undefined),
  async (netId) => {
    photo.value = null
    if (!netId || netId === '0') return
    const found = await searchContent(session.link, CONTENT_KINDS, netId, 0, 10).catch(() => null)
    if (details.value?.content === netId) photo.value = found?.items.find((x) => x.netId === netId) ?? null
  }
)
</script>

<template>
  <section class="item" aria-label="Selected item">
    <template v-if="item">
      <header>
        <h3 class="ellipsis" :title="title">{{ title }}</h3>
        <span v-if="details?.ownership.length" class="owner ellipsis"><UserRound :size="13" aria-hidden="true" /> {{ details.ownership[0].name }}</span>
      </header>
      <div class="about">
        <span class="picture"><ItemPicture :short-name="details?.blueprint || item.shortName" /></span>
        <button v-if="photo" type="button" class="photo" title="Open it in User Generated Content" @click="open('ugc', photo.netId)"><ContentPicture :content="photo" :url-of="urlOf" /></button>
        <p v-else class="description">{{ description }}</p>
      </div>
      <div class="information">
        <h4>Information</h4>
        <div class="body">
          <dl v-if="meters.length" class="meters numbers">
            <div v-for="{ label, icon, part: filled, text } in meters" :key="label">
              <dt><component :is="icon" :size="15" aria-hidden="true" /> {{ label }}</dt>
              <dd>
                <span class="bar"><i :style="{ width: `${Math.min(1, filled) * 100}%` }" /></span>{{ text }}
              </dd>
            </div>
          </dl>
          <div v-if="canSplit" class="split">
            <span class="label">Split</span>
            <input v-model.number="part" type="range" min="1" :max="item.amount - 1" :disabled="item.amount < 3" :aria-valuetext="number(part)" aria-label="How many to take off the stack" />
            <button type="button" class="piece" :aria-pressed="placing === part" :title="`Drag ${number(part)} to another slot, or press and select one`" @click="drag.isClick() && place(part)" @pointerdown="drag.grab($event, picked!, part)" @contextmenu.prevent @dragstart.prevent>
              <ItemPicture :short-name="item.shortName" /><span class="numbers">x{{ number(part) }}</span>
            </button>
          </div>
          <dl class="rows numbers">
            <template v-for="[label, value] in facts" :key="label">
              <dt>{{ label }}</dt>
              <dd>{{ value }}</dd>
            </template>
            <template v-if="details && details.skin !== '0'">
              <dt>Skin</dt>
              <dd>
                <a v-if="details.skin.length > 6" class="link" :href="`https://steamcommunity.com/sharedfiles/filedetails/?id=${details.skin}`" target="_blank" rel="noopener">{{ details.skin }}</a>
                <template v-else>{{ details.skin }}</template>
              </dd>
            </template>
            <dt>Short name</dt>
            <dd class="with-copy">{{ item.shortName }} <CopyButton :text="item.shortName" label="Copy the short name" /></dd>
          </dl>
          <ItemSlots v-if="details?.inside?.capacity && item.uid" class="inside" :style="{ '--count': Math.min(details.inside.capacity, 6) }" :inventory="inventory" :drag="drag" :container="`in:${item.uid}`" label="Inside of it" :count="Math.min(details.inside.capacity, 12)" :columns="Math.min(details.inside.capacity, 6)" />
        </div>
      </div>
      <div class="actions">
        <h4>Actions</h4>
        <div v-if="isMovable" class="buttons">
          <button type="button" :aria-pressed="placing === item.amount" @click="place(item.amount)"><Move :size="16" /> Move</button>
          <button v-if="isFull && details?.ammo?.loaded" type="button" @click="unload(picked!)"><PackageOpen :size="16" /> Unload</button>
          <button type="button" @click="put(DROP)"><ArrowDownToLine :size="16" /> Drop</button>
          <button type="button" class="delete" @click="put(DELETE)"><Trash2 :size="16" /> Delete</button>
        </div>
      </div>
      <p class="sr-only" role="status">{{ describeItem(item) }}. {{ placing ? 'Select the slot it goes to.' : '' }}</p>
    </template>
    <div v-else v-show="!lifted" class="hint" role="status">
      <MousePointerClick :size="24" :stroke-width="1.3" aria-hidden="true" />
      <p v-if="!data">Loading the inventory</p>
      <template v-else>
        <p>Select an item to see more about it.</p>
        <p v-if="isFull" class="mouse">Drag it to move it. The middle mouse button takes half, the right one a single piece. A right click sends it to the other side.</p>
        <p v-else class="mouse">Drag it to move it. A right click sends it to the other side.</p>
      </template>
    </div>
    <div v-if="lifted" class="ways-out">
      <div :data-place="placeOf(DROP)" :class="{ over: isOver(DROP) }"><ArrowDownToLine :size="22" /> Drop</div>
      <div :data-place="placeOf(DELETE)" class="delete" :class="{ over: isOver(DELETE) }"><Trash2 :size="22" /> Delete</div>
    </div>
  </section>
</template>

<style scoped>
.item {
  --actions: clamp(128px, 32%, 186px);

  position: relative;
  display: grid;
  grid-template: auto auto minmax(0, 1fr) / minmax(0, 1fr) var(--actions);
  gap: var(--gap);
  min-height: 0;
}

header {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.owner {
  flex: none;
  max-width: 45%;
  padding: 1px 8px;
  background: #4f6b22;
  color: #d9ecb0;
  font-size: 12.5px;
  font-weight: 700;
}

.owner svg {
  vertical-align: -2px;
}

.about,
.information,
.actions {
  background: var(--pane);
}

.about {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  gap: 14px;
  min-height: 0;
  padding: 8px 14px;
}

.picture {
  position: relative;
  display: grid;
  place-items: center;
  flex: none;
  width: 60px;
  height: 60px;
}

.description {
  display: -webkit-box;
  overflow: hidden;
  font-size: 14.5px;
  line-height: 1.35;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.photo {
  flex: 1;
  min-width: 0;
}

.photo > * {
  height: 96px;
}

.information,
.actions {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

h4 {
  flex: none;
  padding: 3px 10px;
  background: rgb(236 226 210 / 0.1);
  color: var(--muted);
  font-size: 14px;
  font-weight: 700;
  text-transform: uppercase;
}

.body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  padding: 10px;
  overflow-y: auto;
  scrollbar-width: thin;
  container-type: inline-size;
}

.meters {
  display: grid;
  gap: 4px;
}

.meters > div {
  display: grid;
  grid-template-columns: minmax(max-content, 0.8fr) minmax(0, 1.2fr);
  align-items: center;
  gap: 10px;
}

.meters dt {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 700;
  text-transform: uppercase;
}

.meters dt svg {
  flex: none;
  color: var(--muted);
}

.meters dd {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
}

.bar {
  height: 5px;
  background: rgb(236 226 210 / 0.12);
}

.bar i {
  display: block;
  height: 100%;
  background: rgb(236 226 210 / 0.58);
  transition: width 0.2s;
}

.split {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
}

.split .label {
  font-size: 13.5px;
  font-weight: 700;
  text-transform: uppercase;
}

.split input {
  width: 100%;
  accent-color: #c9c1b4;
}

.piece {
  position: relative;
  display: grid;
  place-items: center;
  width: 54px;
  height: 46px;
  background: rgb(236 226 210 / 0.1);
  cursor: grab;
}

.piece:hover {
  background: rgb(236 226 210 / 0.18);
}

.piece[aria-pressed='true'] {
  background: var(--picked);
}

.piece > :first-child {
  width: 34px;
  height: 34px;
}

.piece .numbers {
  position: absolute;
  right: 3px;
  bottom: 0;
  font-size: 11.5px;
  font-weight: 700;
  text-shadow: 0 0 3px #000, 0 1px 2px #000;
}

.rows {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 2px 16px;
  font-size: 13.5px;
}

.rows dt {
  color: var(--muted);
}

.rows dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.with-copy {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 20px;
}

.inside {
  --slot: min(50px, calc((100cqw - (var(--count) - 1) * var(--gap)) / var(--count)));

  flex: none;
  margin-top: auto;
}

.buttons {
  display: grid;
  /* All four still fit on a small laptop. */
  grid-auto-rows: minmax(23px, 34px);
  gap: clamp(3px, 0.5dvh, var(--gap));
  min-height: 0;
  margin-top: auto;
  padding: clamp(4px, 0.6dvh, 6px);
  overflow-y: auto;
}

.buttons button {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 12px;
  background: rgb(236 226 210 / 0.13);
  font-size: 14px;
  font-weight: 700;
  text-align: left;
  text-transform: uppercase;
  transition: background 0.12s;
}

.buttons button:hover {
  background: rgb(236 226 210 / 0.22);
}

.buttons [aria-pressed='true'] {
  background: var(--picked);
}

.buttons svg {
  flex: none;
  color: var(--muted);
}

.delete,
.delete svg {
  color: var(--bad);
}

.hint {
  display: grid;
  grid-area: 1 / 1 / -1 / -1;
  place-self: center;
  justify-items: center;
  gap: 8px;
  max-width: 330px;
  color: var(--faint);
  font-size: 14px;
  line-height: 1.4;
  text-align: center;
  text-wrap: balance;
}

@media (pointer: coarse) {
  .mouse {
    display: none;
  }
}

/* Over everything here, so both are easy to hit. */
.ways-out {
  position: absolute;
  inset: 0 0 0 auto;
  z-index: 1;
  display: grid;
  gap: var(--gap);
  width: var(--actions);
}

.ways-out > div {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  border: 1px dashed rgb(236 226 210 / 0.3);
  background: #262421;
  font-size: 14px;
  font-weight: 700;
  text-transform: uppercase;
}

.ways-out > .over {
  border-style: solid;
  background: var(--picked);
}

.ways-out > .delete.over {
  background: #8d2f28;
  color: #fff;
}

.ways-out > .over svg {
  color: inherit;
}
</style>
