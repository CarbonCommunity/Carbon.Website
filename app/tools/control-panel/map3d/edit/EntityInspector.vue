<script setup lang="ts">
import { ArrowDownToLine, ChevronDown, Copy, Crosshair, Trash2 } from '@lucide/vue'
import * as THREE from 'three'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import CopyButton from '../../../../content/CopyButton.vue'
import type { Vec3 } from '../../../map-editor/format/world-file'
import { quaternionOf, rotationOf } from '../../../map-editor/model/transform'
import VectorField from '../../../map-editor/ui/VectorField.vue'
import type { AssetClient } from '../../../rust-files/client'
import { type EntityFlag, type EntityValue, type EntityValues, entityValues, MOVED, type WorldPlace } from '../../../server/entity-tools'
import type { ServerConnection } from '../../../server/types'
import OwnerField from '../../entities/OwnerField.vue'
import { usePoll } from '../../panel'
import { messageOf } from '../../toasts'
import type { LiveFeed } from '../live/live-feed'
import type { LiveSkins } from '../live/live-skins'
import { nameOf } from '../nearby/rows'
import type { EntityEditor } from './entity-editor'
import FieldList from './FieldList.vue'
import FlagFields from './FlagFields.vue'
import SkinField from './SkinField.vue'
import { GRADES, VALUE_NAMES } from './value-names'
import ValueField from './ValueField.vue'

/** All about what is selected on the live map, to be changed: where it is, what people know it by, its flags and everything the game's code has. */
const props = defineProps<{ editor: EntityEditor; feed: LiveFeed; connection: ServerConnection; skins: LiveSkins; /** Null until Rust's folder is open. */ client: AssetClient | null }>()
const { selection, flags } = props.editor

/** What moves shows its place this often, and the server is asked for the rest this often (ms). */
const LOOK_EVERY = 150
const ASK_EVERY = 1000
/** With all its fields it's a lot more. */
const ASK_ALL_EVERY = 2500

const turn = ref(0)
const timer = setInterval(() => turn.value++, LOOK_EVERY)
onBeforeUnmount(() => clearInterval(timer))

const ids = computed(() => [...selection.value])
const one = computed(() => (ids.value.length === 1 ? ids.value[0] : null))
/** Its values change without the object being another one. */
const about = computed(() => {
  void turn.value
  const entity = one.value === null ? undefined : props.feed.entities.get(one.value)
  return entity ? { name: nameOf(entity), path: entity.look.path, isPerson: !!entity.person, isPlayer: !!entity.person?.steamId, shown: entity.shown.path, skin: entity.skin, isBuilding: entity.look.kind === 'building' } : null
})
const title = computed(() => (one.value === null ? `${ids.value.length.toLocaleString('en')} entities` : (about.value?.name ?? `Entity ${one.value}`)))
const states = computed(() => {
  void turn.value
  return ids.value.flatMap((id) => props.feed.entities.get(id)?.flags ?? [])
})

const showsFields = ref(false)
const values = shallowRef<(EntityValues & { withFields: boolean }) | null>(null)
const problems = ref(new Map<string, string>())
const usual = computed(() => values.value?.values.filter((x) => x.part === 'usual' && x.key in VALUE_NAMES) ?? [])
const fields = computed(() => values.value?.values.filter((x) => x.part !== 'usual') ?? [])
const isReading = computed(() => showsFields.value && !values.value?.withFields)
/** The server doesn't give out those of people who play, as they also say who is an admin. */
const isKept = computed(() => !!about.value?.isPlayer && !fields.value.length)

async function read() {
  const id = one.value
  if (id === null) return
  const withFields = showsFields.value
  const found = await entityValues(props.connection, id, withFields)
  if (one.value !== id || withFields !== showsFields.value) return
  if (!found) return props.editor.forget(id)
  values.value = { ...found, withFields }
}
usePoll(read, () => (showsFields.value ? ASK_ALL_EVERY : ASK_EVERY))
const readNow = () => void read().catch(() => {})
watch(one, () => {
  values.value = null
  problems.value = new Map()
  readNow()
})
watch([showsFields, props.editor.steps], readNow)

/** Materials have names here. The rest is what the game calls it. */
function shownOf(x: EntityValue): EntityValue {
  return x.key === 'grade' ? { ...x, value: GRADES[x.value] ?? x.value, choices: x.choices.map((y) => GRADES[y] ?? y) } : x
}

async function change(x: EntityValue, text: string) {
  const id = one.value
  if (id === null) return
  const value = x.key === 'grade' ? (Object.keys(GRADES).find((y) => GRADES[y] === text) ?? text) : text
  problems.value.delete(x.key)
  // It shows right away, and the server's answer has the last word.
  if (values.value) values.value = { ...values.value, values: values.value.values.map((y) => (y.key === x.key ? { ...y, value } : y)) }
  try {
    await props.editor.setValue(id, x.key, VALUE_NAMES[x.key]?.name ?? x.key, x.value, value)
  } catch (error) {
    if (one.value === id) problems.value.set(x.key, messageOf(error))
  }
  readNow()
}

const setFlag = (flag: EntityFlag, isOn: boolean) => void props.editor.setFlag(ids.value, flag, isOn)

const place = computed<WorldPlace | null>(() => {
  void turn.value
  return one.value === null ? null : (props.editor.holder?.placeOf(one.value) ?? values.value?.place ?? null)
})
const turnOf = ({ rotation }: WorldPlace) => new THREE.Quaternion().fromArray(rotation)
/** Other numbers can mean the same turn, and those that were typed should stay. */
let typed: { id: number; degrees: Vec3; turn: THREE.Quaternion } | null = null
const degrees = computed<Vec3>(() => {
  if (!place.value) return [0, 0, 0]
  const now = turnOf(place.value)
  return typed && typed.id === one.value && Math.abs(typed.turn.dot(now)) > 0.99999 ? typed.degrees : rotationOf(now)
})

function put(name: string, parts: number, next: Partial<WorldPlace>) {
  const { value: from } = place
  if (from && one.value !== null) void props.editor.move(name, [{ id: one.value, parts, from, place: { ...from, ...next } }], `panel-${parts}`)
}

const changed = (from: Vec3, axis: number, value: number) => from.map((x, i) => (i === axis ? value : x)) as Vec3
const setPosition = (axis: number, value: number) => place.value && put('Move', MOVED.position, { position: changed(place.value.position, axis, value) })

function setRotation(axis: number, value: number) {
  if (one.value === null) return
  const next = changed(degrees.value, axis, value)
  typed = { id: one.value, degrees: next, turn: quaternionOf(next) }
  put('Turn', MOVED.rotation, { rotation: typed.turn.toArray() as WorldPlace['rotation'] })
}

/** The server knows one size for all sides. */
const size = computed<EntityValue>(() => ({ key: 'scale', owner: '', part: 'usual', kind: 'number', value: String(place.value?.scale ?? 1), choices: [] }))
const facing = computed<EntityValue>(() => ({ ...size.value, key: 'facing', value: String(degrees.value[1]) }))

function setSize(text: string) {
  const scale = Number(text)
  if (scale >= 0.01 && scale <= 100) put('Scale', MOVED.scale, { scale })
}
</script>

<template>
  <section>
    <h2 :title="title">{{ title }}</h2>
    <div v-if="about" class="path"><span :title="about.path" translate="no"><bdi>{{ about.path }}</bdi></span><CopyButton :text="about.path" label="Copy the path of the prefab" /></div>
    <div v-if="one !== null" class="path"><span>ID {{ one }}</span><CopyButton :text="String(one)" label="Copy the ID" /></div>
    <div class="acts">
      <button type="button" :disabled="about?.isPlayer" title="Make a copy in the same place (Ctrl D)" @click="editor.copyHere?.()"><Copy :size="16" /> Duplicate</button>
      <button type="button" title="Drop to the ground (End)" @click="editor.ground?.()"><ArrowDownToLine :size="16" /> To ground</button>
      <button type="button" title="Look at it (F)" @click="editor.focus?.()"><Crosshair :size="16" /> Look at</button>
      <button type="button" class="delete" :disabled="about?.isPlayer" title="Remove it from the server (Del)" @click="editor.remove()"><Trash2 :size="16" /> Remove</button>
    </div>
  </section>

  <section v-if="place">
    <VectorField label="Position" :value="place.position" @change="setPosition" />
    <ValueField v-if="about?.isPerson" :value="facing" label="Facing" about="Degrees, clockwise from north" @change="(text) => Number.isFinite(Number(text)) && setRotation(1, Number(text))" />
    <template v-else>
      <VectorField label="Rotation" :value="degrees" :step="15" @change="setRotation" />
      <ValueField :value="size" label="Scale" about="From 0.01 to 100. All sides grow together" @change="setSize" />
    </template>
  </section>

  <section v-if="usual.length">
    <template v-for="x in usual" :key="x.key">
      <div v-if="x.key === 'owner' || x.key === 'bagOwner'" class="named who" :title="VALUE_NAMES[x.key].about">
        <span>{{ VALUE_NAMES[x.key].name }}</span>
        <div>
          <OwnerField :model-value="x.value" @update:model-value="(id) => id !== x.value && change(x, id)" />
          <p v-if="problems.get(x.key)" class="problem" role="alert">{{ problems.get(x.key) }}</p>
        </div>
      </div>
      <SkinField v-else-if="x.key === 'skin' && about" :key="one!" :value="x" :problem="problems.get(x.key)" :skins="skins" :client="client" :entity="about" :grade="usual.find((y) => y.key === 'grade')?.value" @change="(text) => change(x, text)" />
      <ValueField v-else :value="shownOf(x)" :label="VALUE_NAMES[x.key].name" :about="VALUE_NAMES[x.key].about" :problem="problems.get(x.key)" @change="(text) => change(x, text)" />
    </template>
  </section>

  <FlagFields v-if="states.length" :flags="flags" :states="states" @change="setFlag" />

  <section v-if="one !== null">
    <button type="button" class="unfold" :aria-expanded="showsFields" @click="showsFields = !showsFields"><span>All fields</span><em v-if="values" translate="no">{{ values.type }}</em><ChevronDown :size="14" /></button>
    <template v-if="showsFields">
      <p v-if="isReading" class="note" role="status">Asking the server</p>
      <p v-else-if="isKept" class="note">Not shown for players, as these fields also decide who is an admin.</p>
      <FieldList v-else :values="fields" :problems="problems" @change="change" />
    </template>
  </section>
</template>

<style scoped>
section {
  --columns: var(--label, 86px) minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
}

h2 {
  overflow: hidden;
  font-size: 16px;
  font-weight: 680;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.path {
  display: flex;
  align-items: center;
  color: var(--faint);
  font-size: 12px;
  line-height: 18px;
}

.path span {
  flex: 1;
  overflow: hidden;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The end of a path says the most. */
.path span:has(bdi) {
  direction: rtl;
  text-align: left;
}

.path :deep(.copy-button) {
  width: 22px;
  height: 18px;
  border-radius: 0;
}

.path :deep(.copy-button svg) {
  width: 12px;
  height: 12px;
}

.acts {
  display: grid;
  grid-template-columns: repeat(4, auto);
  gap: 4px;
  margin-top: 5px;
}

.acts button {
  display: grid;
  gap: 4px;
  align-content: center;
  justify-items: center;
  height: 43px;
  padding: 0;
  overflow: hidden;
  background: var(--raised);
  font-size: 12px;
  font-weight: 540;
  line-height: 13px;
  white-space: nowrap;
}

.acts button:hover:enabled {
  background: var(--hover);
}

.acts button:disabled {
  opacity: 0.4;
}

.acts .delete {
  color: #ef7b6c;
}

.acts .delete:hover:enabled {
  background: #5a2a21;
  color: #fff;
}

.unfold {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 24px;
  font-weight: 560;
  text-align: left;
}

.unfold em {
  flex: 1;
  overflow: hidden;
  color: var(--faint);
  font-size: 12px;
  font-style: normal;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.unfold svg {
  margin-left: auto;
  color: var(--faint);
}

.unfold[aria-expanded='true'] svg {
  transform: rotate(180deg);
}

.problem {
  padding: 3px 0 4px;
  color: #ef7b6c;
  font-size: 12.5px;
  line-height: 1.35;
}

/* The field for owners is made for the roomier pages. */
.who :deep(.line > svg) {
  top: 5px;
  left: 6px;
  width: 13px;
  height: 13px;
}

.who :deep(.line .field.field.field) {
  height: var(--control);
  min-height: var(--control);
  padding-inline: 24px;
}

.who :deep(.none) {
  width: 24px;
  height: var(--control);
}

.who :deep(ul),
.who :deep(li) {
  border-radius: 0;
}
</style>
