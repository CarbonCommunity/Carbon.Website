<script setup lang="ts">
import { Backpack, Ban, Crown, Droplet, ExternalLink, Eye, EyeOff, HeartPulse, KeyRound, LogOut, Plus, Utensils, X } from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import { lazy } from '../../../lib/lazy'
import '../../layout-designer/fonts/fonts.css'
import { entityDetails, type Entity, type Player } from '../../server/calls'
import { ask } from '../ask'
import { duration, quote } from '../format'
import GiveItem from '../inventory/GiveItem.vue'
import ItemPanel from '../inventory/ItemPanel.vue'
import ItemSlots from '../inventory/ItemSlots.vue'
import LootPanel from '../inventory/LootPanel.vue'
import { useDrag } from '../inventory/use-drag'
import { BACKPACK_SLOT, useInventory } from '../inventory/use-inventory'
import { usePanel, usePoll } from '../panel'
import { change } from '../toasts'
import ItemPicture from '../ui/ItemPicture.vue'

/** A player the way they see themselves in the game's inventory, with what an admin needs around it. */
const PlayerFigure = lazy(() => import('../player3d/PlayerFigure.vue'))

const props = defineProps<{ player: Player; everyone: Player[] }>()
const emit = defineEmits<{ close: [] }>()
const { session, can, open, pick } = usePanel()

const dialog = useTemplateRef('dialog')
let opener: Element | null = null
onMounted(() => {
  opener = document.activeElement
  dialog.value?.showModal()
  // Or the first button in it looks as if it was selected.
  dialog.value?.focus()
})
onUnmounted(
  () =>
    void nextTick(() => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    })
)

const isOnline = computed(() => props.player.ping >= 0)
const inventory = useInventory(props.player.steamId, () => isOnline.value)
const { data, problem, picked, placing, lifted, isAllowed } = inventory
const drag = useDrag(inventory)
const { pointer } = drag
/** Without the right to see it, or when it fails, the figure is still worth showing. */
const clothing = computed(() => data.value?.wear.map((x) => x.shortName) ?? (isAllowed && !problem.value ? null : []))
const looting = computed(() => data.value?.looting)
const isGiving = ref(false)

const backpack = computed(() => (inventory.itemAt({ container: 'wear', position: BACKPACK_SLOT }) ? data.value?.backpack : null))
const isBackpackOpen = ref(false)
const isBackpack = (slot: typeof picked.value) => slot?.container === 'wear' && slot.position === BACKPACK_SLOT
/** Selecting the backpack opens it and it stays open for the things in it, until it is let go of. */
watch(picked, (now, before) => {
  if (isBackpack(now)) isBackpackOpen.value = true
  else if (!now && isBackpack(before)) isBackpackOpen.value = false
})
watch(backpack, (now) => {
  if (now === null) isBackpackOpen.value = false
})
/** What was selected can be taken or used up in the meantime. */
watch(inventory.pickedItem, (now) => {
  if (!now && picked.value && data.value) inventory.pick(null)
})

/** Esc takes back the last thing first: what the pointer carries, moving, then what is selected, the backpack and the window. */
function back() {
  if (drag.cancel()) return
  if (placing.value) placing.value = 0
  else if (picked.value) inventory.pick(null)
  else if (isBackpackOpen.value) isBackpackOpen.value = false
  else emit('close')
}

const name = computed(() => props.player.name || props.player.steamId)
/** Empty for accounts that may not see it. */
const ip = computed(() => (props.player.address === 'hidden' ? '' : props.player.address.replace(/:\d+$/, '')))
/** Only on request, as others may see this screen in a stream or a screenshot. */
const isIpShown = ref(false)
const address = computed(() => (isIpShown.value ? ip.value : '••••••••••••••'))
const hasBorrowed = computed(() => props.player.ownerSteamId !== '0' && props.player.ownerSteamId !== props.player.steamId)
const team = computed(() => props.player.team?.members.map((steamId) => ({ steamId, player: props.everyone.find((x) => x.steamId === steamId) })) ?? [])

const entity = shallowRef<Entity | null>(null)
usePoll(async () => {
  if (can('entities_view')) entity.value = await entityDetails(session.link, props.player.entityId)
}, 2500)

const vitals = computed(() => {
  const { combat, player } = entity.value ?? {}
  return [
    { label: 'Health', kind: 'health', icon: HeartPulse, value: combat?.health ?? props.player.health, max: combat?.maxHealth || 100 },
    ...(player
      ? [
          { label: 'Water', kind: 'water', icon: Droplet, value: player.thirst, max: player.maxThirst },
          { label: 'Food', kind: 'food', icon: Utensils, value: player.hunger, max: player.maxHunger },
        ]
      : []),
  ]
})

const isGone = async () => !(await session.refreshPlayers()).online.some((x) => x.steamId === props.player.steamId)

async function kick() {
  const reason = await ask({ title: `Kick ${name.value}?`, text: 'They’re disconnected and can join again right away. Everyone sees it in the chat.', confirm: 'Kick', isDangerous: true, input: { label: 'Reason, shown to the player', value: '' } })
  if (reason === null) return
  const target = name.value
  await change({ write: () => session.run(`kick ${props.player.steamId} ${quote(reason || 'No reason given')}`), check: isGone, done: `${target} was kicked`, failed: `${target} is still online. The console shows what the server said.` })
}

async function ban() {
  const reason = await ask({ title: `Ban ${name.value}?`, text: 'They can’t join this server again until you run unban with their Steam ID.', confirm: 'Ban', isDangerous: true, input: { label: 'Reason, shown to the player', value: '' } })
  if (reason === null) return
  const { steamId } = props.player
  const target = name.value
  let isBanned = false
  const stop = session.link.on('ConsoleLog', (r) => {
    const line = r.string()
    if (line.includes(steamId) && /banned/i.test(line)) isBanned = true
  })
  await change({ write: () => session.run(`banid ${steamId} ${quote(target)} ${quote(reason || 'No reason given')}`), check: async () => isBanned && (await isGone()), done: `${target} is banned`, failed: `The server didn’t confirm the ban of ${target}. Look in the console.` })
  stop()
}
</script>

<template>
  <dialog ref="dialog" tabindex="-1" class="player-window" :class="{ dragging: lifted }" :aria-label="name" @cancel.prevent="back" @keydown.esc.prevent.stop="back" @mousedown.self="emit('close')">
    <div class="window" :class="{ looting }" @mousedown.self="emit('close')">
      <header>
        <div class="who">
          <h2 :title="name">{{ name }}</h2>
          <ul class="status numbers">
            <li><i :class="{ online: isOnline }" />{{ isOnline ? `Online for ${duration(player.connectedSeconds)}, ${player.ping} ms` : 'Sleeping' }}</li>
            <li>Steam ID <b>{{ player.steamId }}</b><CopyButton :text="player.steamId" label="Copy the Steam ID" /></li>
            <li v-if="ip" class="ip">
              <span>IP <b :aria-hidden="!isIpShown">{{ address }}</b></span>
              <button type="button" class="eye" :aria-pressed="isIpShown" aria-label="Show the IP address" :title="isIpShown ? 'Hide the IP address' : 'Show the IP address'" @click="isIpShown = !isIpShown"><EyeOff v-if="isIpShown" :size="16" /><Eye v-else :size="16" /></button>
              <CopyButton :text="ip" label="Copy the IP address" />
            </li>
            <li v-if="hasBorrowed">Game owned by <a class="link" :href="`https://steamcommunity.com/profiles/${player.ownerSteamId}`" target="_blank" rel="noopener" title="Borrowed through family sharing">{{ player.ownerSteamId }}</a></li>
            <li v-if="player.violationLevel > 0" title="Rust’s own cheat checks add to this">Violations <b>{{ player.violationLevel.toFixed(1) }}</b></li>
          </ul>
        </div>
        <nav aria-label="What to do with the player">
          <a :href="`https://steamcommunity.com/profiles/${player.steamId}`" target="_blank" rel="noopener"><ExternalLink :size="16" /> Steam profile</a>
          <button v-if="can('permissions_view')" type="button" @click="open('permissions', `user:${player.steamId}`)"><KeyRound :size="16" /> Permissions</button>
          <button v-if="can('entities_view')" type="button" title="Health, food and position" @click="open('entities', player.entityId)"><HeartPulse :size="16" /> Entity</button>
          <template v-if="can('console_input')">
            <button v-if="isOnline" type="button" class="danger" @click="kick"><LogOut :size="16" /> Kick</button>
            <button type="button" class="danger" @click="ban"><Ban :size="16" /> Ban</button>
          </template>
          <button type="button" class="close" @click="emit('close')">Close <X :size="17" /></button>
        </nav>
      </header>

      <section class="look" :class="{ open: isBackpackOpen }" aria-label="Clothing">
        <PlayerFigure class="body" :steam-id="player.steamId" :name="name" :clothing="clothing" :is-turned="isBackpackOpen" />
        <div v-if="team.length" v-show="!isBackpackOpen" class="team">
          <h3 class="label">Team</h3>
          <ul>
            <li v-for="member in team" :key="member.steamId">
              <i :class="{ online: member.player && member.player.ping >= 0 }" />
              <b v-if="member.steamId === player.steamId" class="ellipsis">{{ name }}</b>
              <button v-else-if="member.player" type="button" class="ellipsis" :title="member.player.ping < 0 ? 'Sleeping' : 'Online'" @click="pick(member.steamId)">{{ member.player.name }}</button>
              <span v-else class="numbers ellipsis">{{ member.steamId }}</span>
              <Crown v-if="member.steamId === player.team!.leader" :size="13" aria-label="Leader" />
            </li>
          </ul>
        </div>
        <template v-if="isAllowed && !problem">
          <div v-if="isBackpackOpen" class="contents">
            <h3>Backpack</h3>
            <ItemSlots v-if="backpack" :inventory="inventory" :drag="drag" container="backpack" label="Backpack slot" :count="backpack.capacity" :columns="4" />
            <p v-else class="note">This server’s Carbon doesn’t send what’s in a backpack yet.</p>
          </div>
          <ItemSlots class="backpack" :inventory="inventory" :drag="drag" container="wear" label="Backpack" :first="BACKPACK_SLOT" :count="1" :columns="1" :icon="Backpack" :badge="backpack ? `${backpack.items.length}/${backpack.capacity}` : undefined" />
          <ItemSlots :inventory="inventory" :drag="drag" container="wear" label="Clothing" :count="7" :columns="7" />
        </template>
        <p v-else-if="!isAllowed" class="note">Your account needs players_inventory to see what they wear and carry.</p>
      </section>

      <section v-if="isAllowed" class="carried" aria-label="Inventory">
        <p v-if="problem" class="note">{{ problem }}</p>
        <template v-else>
          <ItemPanel class="selected" :inventory="inventory" :drag="drag" />
          <div class="heading">
            <h3>Inventory</h3>
            <button v-if="data && can('console_input')" type="button" @click="isGiving = true"><Plus :size="16" /> Give an item</button>
          </div>
          <ItemSlots :inventory="inventory" :drag="drag" container="main" label="Inventory" :count="24" :columns="6" />
          <ItemSlots class="belt" :inventory="inventory" :drag="drag" container="belt" label="Belt" :count="6" :columns="6" />
        </template>
      </section>

      <div class="side">
        <LootPanel v-if="looting" :inventory="inventory" :drag="drag" :looting="looting" />
        <p v-else-if="data && isOnline" class="nothing">Boxes, corpses and everything else {{ name }} opens show up here.</p>
        <dl class="vitals numbers">
          <div v-for="vital in vitals" :key="vital.kind" :class="vital.kind">
            <dt><component :is="vital.icon" :size="18" aria-hidden="true" /><span class="sr-only">{{ vital.label }}</span></dt>
            <dd :title="`${vital.label} ${vital.value.toFixed(0)} of ${vital.max.toFixed(0)}`"><i :style="{ width: `${Math.min(100, (vital.value / vital.max) * 100)}%` }" /><span>{{ vital.value.toFixed(0) }}</span></dd>
          </div>
        </dl>
      </div>
    </div>

    <div v-if="lifted" class="carrying" :style="{ translate: `${pointer.x}px ${pointer.y}px` }" aria-hidden="true">
      <ItemPicture :short-name="lifted.item.details?.blueprint || lifted.item.shortName" />
    </div>
    <GiveItem v-if="isGiving" :inventory="inventory" :name="name" @close="isGiving = false" />
  </dialog>
</template>

<style>
/* The page behind stays where it is. */
html:has(.player-window[open]) {
  overflow: hidden;
}
</style>

<style scoped>
.player-window {
  /* What Rust's own interface is written in. */
  --font: 'Roboto Condensed', 'Archivo Variable', system-ui, sans-serif;
  --gap: 5px;
  --slot: clamp(44px, min(4.55vw, 8.1dvh), 90px);
  --pane: rgb(236 226 210 / 0.065);
  --picked: #1f6596;

  width: 100vw;
  max-width: none;
  height: 100dvh;
  max-height: none;
  padding: 0;
  overflow-y: auto;
  border: 0;
  background: none;
  color: var(--text);
  font-family: var(--font);
}

.player-window::backdrop {
  background: radial-gradient(80% 90% at 30% 45%, rgb(44 41 36 / 0.9), rgb(19 18 16 / 0.96));
  backdrop-filter: blur(20px) saturate(0.5);
}

.player-window:focus-visible {
  outline: none;
}

.dragging,
.dragging :deep(*) {
  cursor: grabbing !important;
  user-select: none;
}

.window {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-columns: auto auto auto;
  gap: 18px clamp(18px, 1.9vw, 38px);
  align-content: center;
  justify-content: center;
  height: 100%;
  min-height: 580px;
  max-height: 1080px;
  margin: auto;
  padding: 20px clamp(14px, 1.6vw, 32px) 22px;
}

/* Taller screens keep it together in the middle. */
@media (min-height: 1080px) {
  .window {
    margin-top: calc((100dvh - 1080px) / 2);
  }
}

header {
  display: flex;
  grid-column: 1 / -1;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px 28px;
}

.who {
  min-width: 0;
}

h2 {
  overflow: hidden;
  font-size: 32px;
  line-height: 1.1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* As large as the game writes them. */
h3,
.window :deep(h3) {
  font-size: clamp(19px, calc(var(--slot) * 0.32), 28px);
  font-weight: 700;
  line-height: 1.15;
  text-transform: uppercase;
}

.status {
  display: flex;
  flex-wrap: wrap;
  gap: 0 20px;
  margin: 4px 0 0;
  padding: 0;
  color: var(--muted);
  font-size: 14.5px;
  list-style: none;
}

.status li {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 22px;
}

.status .ip {
  gap: 0;
}

.status b {
  color: var(--text);
  font-weight: 400;
}

/* About as wide as most, so that the button stays under the pointer. */
.ip b {
  display: inline-block;
  min-width: 12ch;
  margin-left: 3px;
}

.eye {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  color: var(--faint);
}

.eye:hover {
  background: var(--raised);
  color: var(--text);
}

.status i,
.team i {
  flex: none;
  width: 8px;
  height: 8px;
  margin-right: 2px;
  border-radius: 50%;
  background: var(--faint);
}

.status .online,
.team .online {
  background: var(--good);
}

/* Like the tabs over the game's inventory. */
nav {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--gap);
}

nav > *,
.heading button {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 38px;
  padding: 0 14px;
  background: rgb(236 226 210 / 0.085);
  color: var(--text);
  font-size: 14.5px;
  font-weight: 700;
  text-transform: uppercase;
  transition: background 0.12s;
}

nav > :hover,
.heading button:hover {
  background: rgb(236 226 210 / 0.18);
}

nav svg,
.heading svg {
  flex: none;
  color: var(--muted);
}

nav .danger,
nav .danger svg {
  color: var(--bad);
}

nav .close {
  margin-left: 10px;
  background: rgb(236 226 210 / 0.17);
}

nav .close:hover {
  background: rgb(236 226 210 / 0.27);
}

.note {
  max-width: 320px;
  color: var(--muted);
  font-size: 14px;
}

.look {
  --full: var(--slot);
  --small: calc(var(--slot) * 0.82);

  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--gap);
  width: calc(7 * var(--small) + 6 * var(--gap));
  min-height: 0;
}

.look > .slots,
.contents {
  --slot: var(--small);
}

.body {
  flex: 1;
  width: 100%;
  background: radial-gradient(48% 46% at 50% 50%, rgb(236 226 208 / 0.1), transparent);
}

/* Where the game has it while playing. */
.team {
  position: absolute;
  top: 0;
  left: 0;
  max-width: 34%;
}

.team .label {
  color: var(--muted);
  font-size: 13.5px;
}

.team ul {
  display: grid;
  gap: 1px;
  margin: 4px 0 0;
  padding: 0;
  font-size: 14.5px;
  list-style: none;
}

.team li {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 22px;
}

.team li svg {
  flex: none;
  color: #d8b352;
}

.team button:hover {
  color: var(--ember-hover);
}

/* Left of the figure, which makes room and turns its back. */
.contents {
  position: absolute;
  top: 0;
  bottom: calc(2 * var(--small) + 3 * var(--gap));
  left: 0;
  width: calc(4 * var(--fit) + 3 * var(--gap));
  overflow-y: auto;
  scrollbar-width: none;
}

.look {
  /* All seven rows of a large backpack fit over the clothes. */
  --fit: min(var(--small), calc((100dvh - 250px - 2 * var(--small)) / 7));
}

.contents .slots {
  --slot: var(--fit);
}

.contents h3 {
  margin-bottom: 6px;
}

.open .body {
  align-self: flex-end;
  width: calc(100% - 4 * var(--fit) - 3 * var(--gap));
}

/* Beside the feet, so the figure gets the whole height. */
.backpack {
  position: absolute;
  bottom: calc(var(--small) + 2 * var(--gap));
  left: 0;
}

.carried {
  display: flex;
  flex-direction: column;
  width: calc(6 * var(--slot) + 5 * var(--gap));
  min-height: 0;
}

/* Always there, so the slots stay in place when something is picked. */
.selected {
  flex: 1;
}

.heading {
  display: flex;
  flex: none;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin: 12px 0 6px;
}

.heading button {
  min-height: 30px;
  padding: 0 11px;
  font-size: 13.5px;
}

.belt {
  flex: none;
  margin-top: 12px;
  margin-bottom: -6px;
}

.side {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 14px;
  width: calc(6 * var(--slot) * 0.97 + 5 * var(--gap));
  min-width: 0;
  min-height: 0;
}

.side > .loot {
  flex: 1;
}

.nothing {
  max-width: 250px;
  margin: auto;
  color: var(--faint);
  font-size: 14px;
  line-height: 1.4;
  text-align: center;
  text-wrap: balance;
}

.vitals {
  display: grid;
  flex: none;
  gap: 4px;
  width: min(100%, 330px);
  margin-left: auto;
}

.vitals > div {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  height: 35px;
  background: rgb(236 226 210 / 0.075);
}

.vitals dt {
  display: grid;
  place-items: center;
  color: var(--muted);
}

.vitals dd {
  position: relative;
  margin: 4px 4px 4px 0;
}

.vitals i {
  position: absolute;
  inset: 0 auto 0 0;
  transition: width 0.3s;
}

.vitals dd span {
  position: relative;
  padding-left: 10px;
  color: #fff;
  font-size: 17px;
  font-weight: 700;
  line-height: 27px;
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.6);
}

.health i {
  background: #7a9c33;
}

.water i {
  background: #3a86bd;
}

.food i {
  background: #b0602e;
}

/* What the pointer carries, with its middle there. */
.carrying {
  position: fixed;
  top: calc(var(--slot) / -2);
  left: calc(var(--slot) / -2);
  z-index: 5;
  display: grid;
  place-items: center;
  width: var(--slot);
  height: var(--slot);
  pointer-events: none;
}

@media (max-width: 1240px) {
  nav > * {
    gap: 7px;
    padding: 0 10px;
    font-size: 13.5px;
  }
}

@media (max-width: 1000px) {
  .player-window {
    --slot: clamp(44px, min(6.1vw, 8.1dvh), 80px);
  }

  .window {
    grid-template-columns: auto auto;
    grid-template-rows: auto minmax(520px, calc(100dvh - 160px)) auto;
    align-content: start;
    height: auto;
    max-height: none;
    margin-top: 0;
  }

  header {
    flex-direction: column;
  }

  nav {
    justify-content: flex-start;
  }

  .window:not(.looting) > .side {
    flex-direction: row;
    grid-column: 1 / -1;
    justify-content: space-between;
    width: 100%;
  }

  .window:not(.looting) .vitals {
    align-self: flex-end;
  }

  /* What they have open stays next to what they carry, for dragging from one to the other. The figure goes below. */
  .looting {
    grid-template-rows: auto minmax(520px, calc(100dvh - 160px)) 70dvh;
  }

  .looting > .look {
    grid-column: 1 / -1;
    order: 1;
    margin: 0 auto;
  }

  .nothing {
    margin: auto auto auto 0;
    text-align: left;
  }

  /* It scrolls to the rest, and the way out stays in sight. */
  nav .close {
    position: fixed;
    top: 16px;
    right: 16px;
    z-index: 2;
    background: var(--raised);
  }
}

@media (max-width: 760px) {
  .player-window {
    --slot: calc((100vw - 28px - 5 * var(--gap)) / 6);
  }

  .window,
  .looting {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: none;
    padding: 14px 14px 32px;
  }

  h2 {
    padding-right: 110px;
  }

  nav {
    display: grid;
    grid-template-columns: 1fr 1fr;
    width: 100%;
  }

  nav > * {
    min-height: 44px;
  }

  .look {
    --small: calc((100vw - 28px - 6 * var(--gap)) / 7);
  }

  .look,
  .carried,
  .side {
    width: 100%;
  }

  .looting > .look {
    order: 0;
  }

  .window > .side {
    flex-direction: column;
    order: -1;
  }

  header {
    order: -2;
  }

  .vitals {
    order: -1;
    width: 100%;
  }

  .body {
    flex: none;
    height: 58dvh;
  }

  /* Too narrow for both: the backpack goes under the clothes. */
  .open .body {
    width: 100%;
  }

  .contents {
    position: static;
    order: 1;
    width: 100%;
  }

  .contents .slots {
    --slot: calc((100vw - 28px - 3 * var(--gap)) / 4 * 0.8);
  }

  /* From the top, as what is in it can come below. */
  .backpack {
    top: calc(58dvh - var(--small));
    bottom: auto;
  }

  .heading {
    margin-top: 0;
  }

  /* Under the slots, near where the thumb is. */
  .selected {
    flex: none;
    order: 1;
    min-height: 120px;
    margin-top: 18px;
  }
}

/* Phones have no game to take the figure from. */
@media (max-width: 760px) and (pointer: coarse) {
  .body.without-files {
    display: none;
  }

  .without-files ~ .team,
  .without-files ~ .backpack {
    position: static;
    align-self: flex-start;
  }
}
</style>
