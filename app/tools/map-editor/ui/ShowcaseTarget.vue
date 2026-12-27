<script setup lang="ts">
import { Copy, RotateCcw } from '@lucide/vue'
import { computed, inject } from 'vue'
import { editorKey } from '../editor'
import type { Scene, Shot } from '../model/showcase'
import { useShowcase } from './use-showcase'

/** Whether the look or the watermark is changed for all shots and scenes, or only for one of them. */
const props = defineProps<{ part: 'look' | 'mark' }>()
const { showcase, studio } = inject(editorKey)!
const { data, owner, set } = useShowcase()

const word = computed(() => (props.part === 'look' ? 'look' : 'watermark'))
const target = computed(() => (owner.value ? `${showcase.isVideo ? 'scene' : 'shot'}-${owner.value.id}` : 'all'))
const hasOwn = computed(() => !!owner.value?.[props.part])
const nameOf = (x: Shot | Scene) => (x[props.part] ? `${x.name}, its own ${word.value}` : x.name)
const note = computed(() => {
  if (!owner.value) return `For all that have no ${word.value} of their own.`
  if (hasOwn.value) return `Only for ${owner.value.name}.`
  return `${owner.value.name} has the same ${word.value} as all others. What you change here is only for it.`
})

function pick(event: Event) {
  const [kind, id] = (event.target as HTMLSelectElement).value.split('-')
  showcase.looksAtAll = kind === 'all'
  if (kind === 'all') return
  showcase.isVideo = kind === 'scene'
  const { shots, scenes } = data.value
  if (showcase.isVideo) {
    const own = scenes.find((x) => x.id === Number(id))!
    showcase.scene = own.id
    if (own.keys[0]) studio.value?.go(own.keys[0], { hour: own.hour, weather: own.weather })
  } else {
    const own = shots.find((x) => x.id === Number(id))!
    showcase.shot = own.id
    studio.value?.go(own, { hour: own.hour, weather: own.weather })
  }
}

function without<T extends Shot | Scene>(item: T) {
  const rest = { ...item }
  delete rest[props.part]
  return rest
}

function drop() {
  const { shots, scenes } = data.value
  const { id } = owner.value!
  const name = `Use the ${word.value} for all`
  if (showcase.isVideo) set(name, { scenes: scenes.map((x) => (x.id === id ? without(x) : x)) })
  else set(name, { shots: shots.map((x) => (x.id === id ? without(x) : x)) })
}

function useForAll() {
  const { shots, scenes } = data.value
  set(`Use this ${word.value} for all`, { [props.part]: owner.value![props.part], shots: shots.map(without), scenes: scenes.map(without) })
}
</script>

<template>
  <section v-if="data.shots.length || data.scenes.length">
    <label class="named">For <select class="field" :value="target" @change="pick">
      <option value="all">All shots and scenes</option>
      <optgroup v-if="data.shots.length" label="Shots"><option v-for="x in data.shots" :key="x.id" :value="`shot-${x.id}`">{{ nameOf(x) }}</option></optgroup>
      <optgroup v-if="data.scenes.length" label="Scenes"><option v-for="x in data.scenes" :key="x.id" :value="`scene-${x.id}`">{{ nameOf(x) }}</option></optgroup>
    </select></label>
    <div v-if="hasOwn" class="buttons">
      <button type="button" class="button" :title="`Forgets its own ${word}`" @click="drop"><RotateCcw /> Same as all</button>
      <button type="button" class="button" :title="`All shots and scenes get this ${word}, also those with their own`" @click="useForAll"><Copy /> Use for all</button>
    </div>
    <p class="note">{{ note }}</p>
  </section>
</template>

<style scoped>
.buttons {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
}
</style>
