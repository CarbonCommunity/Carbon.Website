<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import SkinNote from '../../../map-editor/ui/SkinNote.vue'
import SkinsWindow from '../../../map-editor/ui/SkinsWindow.vue'
import type { AssetClient } from '../../../rust-files/client'
import type { Block } from '../../../rust-files/building/blocks'
import type { EntityValue } from '../../../server/entity-tools'
import type { LiveSkins } from '../live/live-skins'
import { GRADES, VALUE_NAMES } from './value-names'
import ValueField from './ValueField.vue'

/** The skin of an entity: its number, a window to choose one of Steam's in the app, and how it looks. Those of building blocks come with their material. */
const props = defineProps<{
  value: EntityValue
  problem?: string
  skins: LiveSkins
  /** Null until Rust's folder is open. */
  client: AssetClient | null
  /** What the live map has of it: its prefab and the one that is shown, and the number of its skin. */
  entity: { path: string; shown: string; skin: string; isBuilding: boolean }
  /** What a building block is made of, by the game's name. */
  grade?: string
}>()
const emit = defineEmits<{ change: [id: string] }>()
const { isBrowsing, canGet } = props.skins

const NONE = '0'
/** The live map tells of a new skin this long after the panel at the latest (ms). */
const PATIENCE = 2500

const { name, about } = VALUE_NAMES.skin
const id = computed(() => (props.value.value === NONE ? '' : props.value.value))

/** Which of Steam's skins it can have. Null until that is known. */
const types = shallowRef<string[] | null>(null)
watch([() => props.client, () => props.entity.shown], async ([client, path], _before, onCleanup) => {
  let isOld = false
  onCleanup(() => (isOld = true))
  types.value = null
  const found = props.entity.isBuilding ? null : await client?.skinTypes(path).catch(() => null)
  if (found && !isOld) types.value = found
}, { immediate: true })

const blocks = shallowRef<Block[]>([])
watch(() => props.entity.isBuilding && props.client, (client) => client && void client.blocks().then((x) => (blocks.value = x)).catch(() => {}), { immediate: true })
const looks = computed(() => {
  const grade = Object.keys(GRADES).indexOf(props.grade ?? '')
  return blocks.value.find((x) => x.path === props.entity.path)?.looks.filter((x) => x.grade === grade) ?? []
})
const chosen = computed<EntityValue>(() => ({ ...props.value, kind: 'choice', value: looks.value.find((x) => x.skin === props.value.value)?.name ?? props.value.value, choices: looks.value.map((x) => x.name) }))
const chooseLook = (look: string) => emit('change', looks.value.find((x) => x.name === look)?.skin ?? look)

/** The server has a skin for it, and the live map doesn't hear of that. */
const isUnheard = ref(false)
watch(() => !!id.value && !props.entity.skin, (isMissing, _before, onCleanup) => {
  isUnheard.value = false
  if (!isMissing) return
  const timer = setTimeout(() => (isUnheard.value = true), PATIENCE)
  onCleanup(() => clearTimeout(timer))
}, { immediate: true })

function choose(skin: string) {
  isBrowsing.value = false
  props.skins.want(skin)
  emit('change', skin)
}
</script>

<template>
  <ValueField v-if="looks.length" :value="chosen" :label="name" :problem="problem" @change="chooseLook" />
  <template v-else>
    <ValueField :value="value" :label="name" :about="about" :problem="problem" @change="(text) => emit('change', text || NONE)">
      <button v-if="canGet && types?.length" type="button" class="button small" title="Choose one from Steam’s Workshop" @click="isBrowsing = true">Browse</button>
    </ValueField>
    <template v-if="id && client && !entity.isBuilding">
      <p v-if="isUnheard" class="note">The server’s Carbon is too old to show skins on the map. Update it to see them.</p>
      <SkinNote v-else :id="id" :skins="skins" :types="types" />
    </template>
    <SkinsWindow v-if="isBrowsing && types?.length" :skins="skins" :types="types" :chosen="id" @choose="choose" @close="isBrowsing = false" />
  </template>
</template>
