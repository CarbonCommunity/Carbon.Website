<script setup lang="ts">
import { AlignStartVertical, ArrowDownToLine, Boxes, ChevronDown, Copy, CopyPlus, Crosshair, Group, Mountain, Pencil, Replace, Save, Shuffle, Trash2, Ungroup, Unlink } from '@lucide/vue'
import { computed, inject, ref, shallowRef, watch } from 'vue'
import { editorKey } from '../editor'
import type { Vec3 } from '../format/world-file'
import type { PrefabFacts } from '../../rust-files/catalog'
import { isBlockPath } from '../model/blocks'
import { hasSwitch } from '../model/entity-kinds'
import type { NpcProfile } from '../model/logic'
import { readableName } from '../model/prefabs'
import { WHOLE_MAP } from '../model/ranges'
import { fitsLand, onlyParts } from '../terrain/monument-land'
import { MONUMENT, type MonumentSeat, seatOf } from '../terrain/monument-seat'
import { shapeLand } from '../check/footing'
import { HAS_NEXT_CARBON } from '../model/awaited'
import ArrangeFields from './ArrangeFields.vue'
import BlockFields from './BlockFields.vue'
import LandFields from './LandFields.vue'
import GoodsFields from './GoodsFields.vue'
import PictureFields from './PictureFields.vue'
import SkinNote from './SkinNote.vue'
import RangeField from './RangeField.vue'
import SkinsWindow from './SkinsWindow.vue'
import VectorField from './VectorField.vue'
import WireFields from './WireFields.vue'

defineProps<{ /** Its name is above it already. */ hasName?: boolean }>()
const editor = inject(editorKey)!
const { selected, prefabs } = editor

/** The game's scripts for things with an inventory anyone can look into. */
const CONTAINERS = /^(LootContainer|LootContainerAchievement|FreeableLootContainer|HackableLockedCrate|LockedByEntCrate|SupplyDrop|WhitelistLootContainer|StorageContainer|BoxStorage|DisplayingBoxStorage|VisualStorageContainer|StashContainer|Locker)$/
/** NPCs that can have settings of their own. The older ones have an inventory, the newer ones only a weapon. */
const OLD_NPCS = /^(HumanNPC|ScientistNPC|BanditGuard|ScarecrowNPC|TunnelDweller|UnderwaterDweller|GingerbreadNPC)$/
const NEW_NPCS = /^ScientistNPC2$/
const ANIMALS = /^(Bear|PolarBear|Boar|Chicken|Crocodile|Panther|Stag|Tiger|Wolf2)$/
const SHOPS = /^(NPCVendingMachine|InvisibleVendingMachine)$/

/** The scale of what the server spawns only counts when someone chose it. */
const shown = computed(() => selected.value.map((x) => prefabs.shown(x)))
const same = (key: 'position' | 'rotation' | 'scale') =>
  [0, 1, 2].map((i) => {
    const first = shown.value[0]?.[key][i]
    return shown.value.every((x) => Math.abs(x[key][i] - first) < 1e-3) ? first : null
  }) as [number | null, number | null, number | null]

function set(key: 'position' | 'rotation' | 'scale', axis: number, value: number) {
  editor.update('Change values', (x) => ({ [key]: prefabs.shown(x)[key].map((v, i) => (i === axis ? value : v)) as Vec3, ...(key === 'scale' && { isScaled: true }) }), `values-${key}-${axis}`)
}

const one = computed(() => (selected.value.length === 1 ? selected.value[0] : null))
const path = computed(() => (one.value ? prefabs.pathOf(one.value.prefab) : undefined))
const title = computed(() => (one.value ? (path.value ? readableName(path.value) : `Prefab ${one.value.prefab}`) : `${selected.value.length.toLocaleString('en-US')} objects`))
/** Of everything selected, when it is all the same prefab. The long beginning that all of them share says nothing. */
const common = computed(() => {
  const id = selected.value[0]?.prefab
  return selected.value.every((x) => x.prefab === id) ? prefabs.pathOf(id) : undefined
})
const short = computed(() => common.value?.replace(/^assets\/(bundled\/)?(prefabs\/)?/, '').replace(/\.prefab$/, ''))
/** An own prefab of a single object is a group too, but there is nothing to take apart. */
const isGroup = computed(() => selected.value.some((x) => x.group !== undefined) && !(one.value && editor.ownWithLand.value.length))
const isOneGroup = computed(() => isGroup.value && selected.value.every((x) => x.group === selected.value[0].group))
const category = computed(() => (selected.value.every((x) => x.category === selected.value[0].category) ? selected.value[0]?.category ?? '' : ''))
const isMarker = computed(() => !!path.value?.includes('monument_marker'))

const seat = shallowRef<MonumentSeat | null>(null)
watch([path, editor.client], async ([value, client]) => {
  seat.value = null
  const found = value && client && MONUMENT.test(value) ? await seatOf(client, value) : null
  if (path.value === value) seat.value = found
}, { immediate: true })
/** What has land of its own: a monument, or one of someone's own prefabs that was saved with it. */
const landed = computed(() => {
  const { value: own } = editor.ownWithLand
  if (own.length === 1) return { object: own[0].place, stamp: own[0].prefab.land!, keys: own[0].objects.map((x) => x.key) }
  return !own.length && one.value && seat.value?.stamp ? { object: one.value, stamp: seat.value.stamp, keys: [one.value.key] } : null
})
const fits = computed(() => !!landed.value && fitsLand(landed.value.object))
const isShaping = ref(false)
async function fitLand() {
  const { object, stamp, keys } = landed.value!
  isShaping.value = true
  await shapeLand(editor.document.value!, [{ object, stamp: onlyParts(stamp, editor.land.parts) }], keys)
  isShaping.value = false
}

const facts = ref<PrefabFacts | null>(null)
watch(path, async (value) => {
  facts.value = null
  const found = value ? await editor.factsOf(value) : null
  if (path.value === value) facts.value = found
}, { immediate: true })
/** The skins it can have, by the name Steam has for the item. */
const skinTypes = ref<string[] | null>(null)
watch([path, editor.client], async ([value, client]) => {
  skinTypes.value = null
  const found = value ? await client?.skinTypes(value).catch(() => null) : null
  if (path.value === value && found) skinTypes.value = found
}, { immediate: true })
const { isBrowsing, canGet } = editor.skins
function chooseSkin(id: string) {
  isBrowsing.value = false
  editor.skins.want(id)
  option({ skin: id })
}
const options = computed(() => {
  void editor.document.value?.revision.value
  return one.value ? editor.optionsOf(one.value.key) : null
})
const isOn = computed(() => (options.value?.isOn === undefined ? '' : options.value.isOn ? 'on' : 'off'))
const isSpawned = computed(() => !!facts.value?.entity)
const profiles = (kind: 'loot' | 'shop' | 'npc' | 'route') => {
  void editor.document.value?.revision.value
  return [...(editor.document.value?.logic.values() ?? [])].flatMap((x) => (x.kind === kind ? [x.name] : []))
}
/** Only what the server can do with this one is offered. What it was given before can still be taken away. */
const fields = computed(() => {
  const { value: known } = facts
  const { value: set } = options
  const { health = 0, takesLock, opens, isPickedUp, inputs = [], outputs = [], pictures } = known ?? {}
  // The game gives this much to what nobody should break.
  const breaks = health > 0 && health < ENDLESS
  return {
    returns: breaks || isPickedUp || holds.value || isNpc.value || isA(COMES_BACK) || set?.respawnMinutes !== undefined,
    damage: breaks || set?.isInvincible !== undefined,
    health: breaks || set?.health !== undefined,
    locked: isPickedUp || inputs.length > 0 || outputs.length > 0 || !!pictures || set?.isLocked !== undefined,
    powered: inputs.some((x) => x.type === ELECTRIC || x.type === ANY) || set?.isPowered !== undefined,
    opens: !!opens,
    starts: opens || hasSwitch(facts.value) || set?.isOn !== undefined,
    code: takesLock || !!set?.code,
    // Those of building blocks come with their material.
    skin: !isBlockPath(path.value) && (!!skinTypes.value?.length || !!set?.skin),
    wires: inputs.length > 0 || outputs.length > 0,
  }
})
const [ELECTRIC, ANY] = [0, 3]
const ENDLESS = 900000
/** What has no health, but can be taken or used up. */
const COMES_BACK = /Collectible|Resource|^Ore|Tree|Bush|JunkPile|Pickup|Growable|DiveSite|Vehicle|Car$|Boat|copter|Horse|Barrel/
const isShop = computed(() => !!facts.value?.scripts.some((x) => SHOPS.test(x)))
const holds = computed(() => !isShop.value && !!facts.value?.scripts.some((x) => CONTAINERS.test(x)))

const isA = (kind: RegExp) => !!facts.value?.scripts.some((x) => kind.test(x))
const isAnimal = computed(() => isA(ANIMALS))
const isNpc = computed(() => isAnimal.value || isA(OLD_NPCS) || isA(NEW_NPCS))
const preset = computed(() => {
  void editor.document.value?.revision.value
  return [...(editor.document.value?.logic.values() ?? [])].find((x) => x.kind === 'npc' && x.name === options.value?.npc) as NpcProfile | undefined
})
/** What of its settings doesn't count for this one. */
const without = computed(() => {
  if (!preset.value) return ''
  if (isAnimal.value) return 'Animals only take its health and how far they see and hear.'
  return isA(NEW_NPCS) && preset.value.outfit.some((x) => x.item) ? 'This kind of scientist keeps its own clothes. Use an older one, such as scientistnpc_roam, for the outfit.' : ''
})

function open(tab: 'loot' | 'shops' | 'npcs') {
  editor.logic.tab = tab
  editor.tool.value = 'logic'
}

function option(change: Parameters<typeof editor.setOptions>[1]) {
  if (one.value) editor.setOptions([one.value.key], change, `options-${one.value.key}`)
}

/** To the other end of a wire. */
function follow(key: number) {
  editor.selectOnly([key])
  editor.focusSelection()
}

const { breaking } = editor
const canBreak = computed(() => !!editor.client.value && selected.value.length <= 50 && selected.value.some((x) => prefabs.pathOf(x.prefab)))
/** Also what the server would put there. */
const withSpawned = ref(true)
const MOST_NAMES = 8
const lost = computed(() => {
  const all = breaking.value?.lost ?? []
  const names = all.slice(0, MOST_NAMES).map(({ name, count }) => `${readableName(name).toLowerCase()}${count > 1 ? ` (${count})` : ''}`)
  const rest = all.slice(MOST_NAMES).reduce((sum, x) => sum + x.count, 0)
  return names.join(', ') + (rest ? `, and ${rest} more` : '')
})
// It was about what was selected then.
watch(editor.selection, () => (breaking.value = null), { flush: 'sync' })

/** What is unfolded below its button. */
const tab = ref<'order' | 'repeat' | 'vary' | null>(null)
const flip = (value: NonNullable<typeof tab.value>) => (tab.value = tab.value === value ? null : value)
watch(() => selected.value.length, (count) => {
  if (!count || (count === 1 && tab.value === 'order')) tab.value = null
})

const isNaming = ref(false)
const name = ref('')
/** Metres of land around the middle that come along. */
const takesLand = ref(false)
const landReach = ref(0)
watch(takesLand, (isOn) => isOn && (landReach.value = Math.min(400, Math.ceil(editor.reachOfSelected.value + 10))))
function saveAs() {
  editor.saveAsPrefab(name.value.trim() || 'My prefab', takesLand.value ? landReach.value : 0)
  takesLand.value = false
  isNaming.value = false
  name.value = ''
}
</script>

<template>
  <div class="panel-body">
    <template v-if="selected.length">
      <section>
        <h2 v-if="!hasName">{{ title }}</h2>
        <p v-if="short && !hasName" class="path" :title="common">{{ short }}</p>
        <div class="acts" :class="{ first: hasName }">
          <button type="button" title="Make a copy in the same place (Ctrl D)" @click="editor.duplicate()"><Copy :size="16" /> Duplicate</button>
          <button type="button" title="Drop to the ground (End)" @click="editor.drop()"><ArrowDownToLine :size="16" /> To ground</button>
          <button type="button" title="Look at it (F)" @click="editor.focusSelection()"><Crosshair :size="16" /> Look at</button>
          <button type="button" class="delete" title="Delete (Del)" @click="editor.remove()"><Trash2 :size="16" /> Delete</button>
        </div>
      </section>
      <section class="values">
        <VectorField label="Position" :value="same('position')" @change="(axis, value) => set('position', axis, value)" />
        <VectorField label="Rotation" :value="same('rotation')" :step="15" @change="(axis, value) => set('rotation', axis, value)" />
        <VectorField label="Scale" :value="same('scale')" :step="0.1" @change="(axis, value) => set('scale', axis, value)" />
        <p v-if="editor.needsCarbonToScale.value" class="note">The scale of {{ one ? 'this' : 'some of these' }} needs a Carbon server. Without Carbon, players see {{ one ? 'it' : 'them' }} at full size.</p>
        <label class="named">{{ isMarker ? 'Name on the map' : 'Category' }}
          <input class="field" :value="category" :placeholder="category ? '' : 'mixed'" maxlength="60" @change="editor.update('Change category', () => ({ category: ($event.target as HTMLInputElement).value.trim() || 'Decor' }))" />
        </label>
      </section>

      <BlockFields v-if="editor.bases.isSelected.value && editor.client.value" :objects="selected" />

      <section>
        <div v-if="selected.length > 1 || isGroup" class="pairs">
          <button v-if="selected.length > 1" type="button" class="button small" title="Bring them in line, or on top of each other" :aria-expanded="tab === 'order'" @click="flip('order')"><AlignStartVertical :size="15" /> Align</button>
          <button v-if="selected.length > 1 && !isOneGroup" type="button" class="button small" title="Select them together from now on (Ctrl G)" @click="editor.group()"><Group :size="15" /> Group</button>
          <button v-if="isGroup" type="button" class="button small" title="Select them one by one again (Ctrl Shift G)" @click="editor.ungroup()"><Ungroup :size="15" /> Ungroup</button>
        </div>
        <p v-if="isOneGroup && selected.length > 1" class="note">Double click one of them on the map to change only that one.</p>
        <ArrangeFields v-if="tab === 'order'" tab="order" />
        <div class="two">
          <button type="button" class="button small" title="Copies in a row, a circle or along a road" :aria-expanded="tab === 'repeat'" @click="flip('repeat')"><CopyPlus :size="15" /> Repeat <ChevronDown class="down" :size="13" /></button>
          <button type="button" class="button small" title="Turn and size each of them a little differently" :aria-expanded="tab === 'vary'" @click="flip('vary')"><Shuffle :size="15" /> Vary <ChevronDown class="down" :size="13" /></button>
        </div>
        <ArrangeFields v-if="tab === 'repeat' || tab === 'vary'" :tab="tab" @done="tab = null" />
        <LandFields v-if="landed" is-moving :stamp="landed.stamp" />
        <div v-if="landed || editor.alone.value" :class="{ two: landed && editor.alone.value }">
          <button v-if="landed" type="button" class="button small" :title="fits ? 'Puts the land picked above under it, where it stands now' : 'Its land only fits upright and at its own size'" :disabled="!fits || isShaping" @click="fitLand"><Mountain :size="15" /> Fit the land</button>
          <button v-if="editor.alone.value" type="button" class="button small" :class="{ main: !landed }" :title="editor.alone.value.isCopy ? 'Opens what it is made of by itself, with its land. You save it as a prefab of your own' : `Opens ${editor.alone.value.name} by itself. When you save it, the ones on this map change too`" @click="editor.openAlone(editor.alone.value.what)"><Pencil :size="15" /> {{ editor.alone.value.isCopy ? 'Edit a copy' : 'Edit prefab' }}</button>
        </div>
        <div class="two">
          <button type="button" class="button small" title="Into the prefabs it is made of (Ctrl B)" :disabled="!canBreak || breaking?.isReading" @click="editor.startBreak()"><Unlink :size="15" /> Break apart</button>
          <button type="button" class="button small" title="Another prefab in the same place, turned and sized the same" :disabled="!prefabs.isKnown.value" @click="editor.quick.value = { use: 'replace', at: null }"><Replace :size="15" /> Replace</button>
        </div>
        <div v-if="breaking" class="break" role="status">
          <p v-if="breaking.isReading">Looking for the prefabs in it…</p>
          <p v-else-if="breaking.problem">{{ breaking.problem }}</p>
          <p v-else-if="!breaking.count">It’s one piece. There are no other prefabs in it.</p>
          <template v-else>
            <p>It becomes {{ breaking.count.toLocaleString('en-US') }} objects you can change one by one.</p>
            <p v-if="lost">These have no prefab of their own and will be gone: {{ lost }}.</p>
            <p v-if="breaking.hasMonument">Its guards don’t come along, and its puzzles aren’t wired. The land stays as it is.</p>
            <label v-if="breaking.spawnedCount" class="check" title="A server puts them there by itself while it’s one piece. Without the rules of a Carbon server, crates and barrels are only there once"><input v-model="withSpawned" type="checkbox" /> Doors, crates and the like ({{ breaking.spawnedCount.toLocaleString('en-US') }})</label>
            <div class="two"><button type="button" class="button small primary" @click="editor.breakApart(withSpawned)">Break apart</button><button type="button" class="button small" @click="breaking = null">Cancel</button></div>
          </template>
        </div>
        <div class="two">
          <button type="button" class="button small" title="Every object of the same prefab (Shift A)" @click="editor.selectSame()"><Boxes :size="15" /> Select all like it</button>
          <button type="button" class="button small" title="Keep it under Your own, to place again on any map" data-guide="save-prefab" :aria-expanded="isNaming" @click="isNaming = !isNaming"><Save :size="15" /> Save as prefab</button>
        </div>
        <form v-if="isNaming" class="naming" data-guide="name-prefab" @submit.prevent="saveAs">
          <input v-model="name" class="field" placeholder="Name" aria-label="Name of the prefab" maxlength="60" autofocus />
          <button type="submit" class="button small primary">Save</button>
        </form>
        <template v-if="isNaming">
          <label class="check" title="Goes under it wherever you place it, and on new maps the generator makes"><input v-model="takesLand" type="checkbox" /> With the land around it</label>
          <RangeField v-if="takesLand" v-model="landReach" label="How far" :min="5" :max="400" :least="1" :most="WHOLE_MAP" unit="m" />
        </template>
      </section>

      <PictureFields />

      <section v-if="isSpawned && one">
        <h3>On a Carbon server</h3>
        <GoodsFields v-if="(holds || isShop) && path" :object="one.key" :path="path" :kind="holds ? 'loot' : 'shop'" @list="open(holds ? 'loot' : 'shops')" />
        <template v-if="HAS_NEXT_CARBON && isNpc">
          <label class="named">Settings
            <span class="pick">
              <select class="field" :value="options?.npc ?? ''" @change="option({ npc: ($event.target as HTMLSelectElement).value || undefined })">
                <option value="">As the game has it</option>
                <option v-for="x in profiles('npc')" :key="x" :value="x">{{ x }}</option>
              </select>
              <button type="button" class="button small" @click="open('npcs')">NPCs</button>
            </span>
          </label>
          <label v-if="!isAnimal" class="named">Route
            <select class="field" :value="options?.route ?? ''" @change="option({ route: ($event.target as HTMLSelectElement).value || undefined })">
              <option value="">None</option>
              <option v-for="x in profiles('route')" :key="x" :value="x">{{ x }}</option>
            </select>
          </label>
          <p v-if="without" class="note">{{ without }}</p>
        </template>
        <label v-if="fields.returns" class="named" title="After it was looted, destroyed or taken">Back after
          <input class="field" type="number" min="0" max="10000" :value="options?.respawnMinutes ?? ''" placeholder="Minutes, or as the rules say" @change="option({ respawnMinutes: ($event.target as HTMLInputElement).value === '' ? undefined : Math.max(0, Number(($event.target as HTMLInputElement).value)) })" />
        </label>
        <label v-if="fields.damage" class="named">Damage
          <select class="field" :value="options?.isInvincible === undefined ? '' : options.isInvincible ? 'no' : 'yes'" @change="option({ isInvincible: ($event.target as HTMLSelectElement).value === '' ? undefined : ($event.target as HTMLSelectElement).value === 'no' })">
            <option value="">As the map’s rules say</option>
            <option value="no">Can’t be damaged</option>
            <option value="yes">Can be damaged</option>
          </select>
        </label>
        <label v-if="HAS_NEXT_CARBON && !isNpc && fields.health" class="named">Health
          <input class="field" type="number" min="1" max="100000" :value="options?.health ?? ''" :placeholder="facts?.health ? `${facts.health.toLocaleString('en-US')} in the game` : 'As the game has it'" @change="option({ health: Math.max(0, Number(($event.target as HTMLInputElement).value)) || undefined })" />
        </label>
        <label v-if="fields.locked" class="check" :title="`Players can’t ${fields.wires ? 'pick it up or rewire it' : facts?.pictures ? 'pick it up or paint it' : 'pick it up'}`"><input type="checkbox" :checked="options?.isLocked" @change="option({ isLocked: ($event.target as HTMLInputElement).checked || undefined })" /> Locked</label>
        <label v-if="fields.powered" class="check"><input type="checkbox" :checked="options?.isPowered" @change="option({ isPowered: ($event.target as HTMLInputElement).checked || undefined })" /> Always powered</label>
        <label v-if="fields.starts" class="named">Starts
          <select class="field" :value="isOn" @change="option({ isOn: ($event.target as HTMLSelectElement).value === '' ? undefined : ($event.target as HTMLSelectElement).value === 'on' })">
            <option value="">As the game has it</option>
            <option value="on">{{ fields.opens ? 'Open' : 'On' }}</option>
            <option value="off">{{ fields.opens ? 'Closed' : 'Off' }}</option>
          </select>
        </label>
        <label v-if="fields.code" class="named">{{ fields.opens ? 'Door code' : 'Lock code' }}
          <input class="field" :value="options?.code ?? ''" inputmode="numeric" maxlength="4" placeholder="No lock" pattern="[0-9]{4}" @change="option({ code: /^\d{4}$/.test(($event.target as HTMLInputElement).value) ? ($event.target as HTMLInputElement).value : undefined })" />
        </label>
        <label v-if="fields.skin" class="named">Skin ID
          <span class="pick">
            <input class="field" :value="options?.skin ?? ''" inputmode="numeric" maxlength="20" placeholder="None" @change="option({ skin: ($event.target as HTMLInputElement).value.replace(/\D/g, '') || undefined })" />
            <button v-if="canGet && skinTypes?.length" type="button" class="button small" title="Choose one from Steam’s Workshop" @click="isBrowsing = true">Browse</button>
          </span>
        </label>
        <SkinNote v-if="options?.skin && path" :id="options.skin" :types="skinTypes" />
        <SkinsWindow v-if="isBrowsing && skinTypes?.length" :types="skinTypes" :chosen="options?.skin" @choose="chooseSkin" @close="isBrowsing = false" />
      </section>

      <section v-if="one && fields.wires">
        <h3>Wires</h3>
        <WireFields :object="one.key" @look="follow" />
      </section>
    </template>
    <section v-else>
      <h2>Nothing selected</h2>
      <p class="note">Click something on the map, or drag a box around several things.</p>
      <button v-if="editor.document.value?.objects.size" type="button" class="button small main" title="Everything that isn’t hidden or locked (Ctrl A)" @click="editor.selectAll()">Select everything</button>
    </section>
  </div>
</template>

<style scoped>
.values {
  --columns: var(--label, 86px) minmax(0, 1fr);
}

h2 {
  overflow: hidden;
  font-size: 16px;
  font-weight: 680;
  line-height: 20px;
  text-overflow: ellipsis;
}

.path {
  overflow: hidden;
  color: var(--faint);
  font-family: var(--mono);
  font-size: 11px;
  font-stretch: normal;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
  margin-top: 5px;
}

.acts.first {
  margin-top: 0;
}

.acts button {
  display: grid;
  gap: 4px;
  align-content: center;
  justify-items: center;
  height: 43px;
  background: var(--raised);
  font-size: 12px;
  font-weight: 540;
  line-height: 13px;
  white-space: nowrap;
}

.acts button:hover {
  background: var(--hover);
}

.acts .delete {
  color: #ef7b6c;
}

.acts .delete:hover {
  background: #5a2a21;
  color: #fff;
}

.pairs {
  display: flex;
  gap: 4px;
}

.pairs .button {
  flex: 1;
  justify-content: flex-start;
}

.panel-body.panel-body .pairs .button[aria-expanded='true'] {
  background: var(--picked);
  color: #fff;
}

.panel-body .two + .two,
.panel-body .pairs + .two {
  margin-top: 1px;
}

.break {
  display: grid;
  gap: 6px;
  padding: 5px 0 6px;
  color: var(--muted);
}

.naming {
  display: flex;
  gap: 4px;
  padding-top: 3px;
}

.pick {
  display: flex;
  gap: 4px;
}

.pick .field {
  flex: 1;
  min-width: 0;
}
</style>
