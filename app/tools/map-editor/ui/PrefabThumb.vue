<script setup lang="ts">
import { type Component, inject, ref, watch } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import { editorKey } from '../editor'
import { type CustomPrefab, pictureId } from '../model/custom-prefabs'

/** A small picture of a prefab, with its icon until there is one. */
const props = defineProps<{ path?: string; /** One of the user's own, instead of one of the game's. */ custom?: CustomPrefab | null; thumbnails: Thumbnails | null; icon?: Component }>()
const { prefabs, blocks } = inject(editorKey)!
const picture = ref<string | null>(null)

async function partsOf(custom: CustomPrefab) {
  const looks = await blocks.looksIn(custom)
  return custom.objects.flatMap((x, i) => {
    const path = looks[i] ?? prefabs.pathOf(x.prefab)
    const { position, rotation, scale } = prefabs.shown(x)
    return path ? [{ paths: [path], position, rotation, scale }] : []
  })
}

watch(() => [props.path, props.custom, props.thumbnails] as const, ([path, custom, thumbnails], _, onCleanup) => {
  picture.value = (custom ? thumbnails?.knownBuilt(pictureId(custom)) : path ? thumbnails?.known('prefab', path) : null) ?? null
  if (picture.value || !thumbnails || !(custom || path)) return
  // Somebody typing goes past most of them.
  let cancel = () => {}
  let isGone = false
  const timer = setTimeout(async () => {
    const asked = custom ? thumbnails.askBuilt(pictureId(custom), () => partsOf(custom)) : thumbnails.ask('prefab', path!, true)
    cancel = asked.cancel
    const url = await asked.url
    if (!isGone) picture.value = url
  }, 160)
  onCleanup(() => ((isGone = true), clearTimeout(timer), cancel()))
}, { immediate: true })
</script>

<template>
  <img v-if="picture" :src="picture" alt="" />
  <component :is="icon" v-else-if="icon" :size="14" />
</template>
