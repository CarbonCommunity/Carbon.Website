<script setup lang="ts">
import { Download, SquareDashedMousePointer } from '@lucide/vue'
import { computed, inject } from 'vue'
import { editorKey } from '../editor'
import type { MapObject } from '../model/objects'
import BuildColors from './BuildColors.vue'

/** What the selected building blocks are made of. */
const props = defineProps<{ objects: MapObject[] }>()
const editor = inject(editorKey)!
const { blocks, build, bases, stage } = editor
void blocks.load().catch(() => {})

const all = computed(() => {
  void editor.document.value?.revision.value
  return blocks.catalog.value.length ? props.objects.flatMap((x) => blocks.blockOf(x.prefab) ? [{ key: x.key, block: blocks.blockOf(x.prefab)!, settings: editor.optionsOf(x.key) }] : []) : []
})
const looks = computed(() => all.value.map((x) => blocks.lookIn(x.block, x.settings)))
const idOf = ({ grade, skin }: { grade: number; skin: string }) => `${grade}/${skin}`
/** Empty when they aren't all the same. */
const look = computed(() => (new Set(looks.value.map(idOf)).size === 1 ? idOf(looks.value[0]) : ''))
const colors = computed(() => (look.value ? blocks.paintOf(looks.value[0].path) : undefined))
const color = computed(() => (new Set(all.value.map((x) => x.settings?.device?.color)).size === 1 ? all.value[0].settings?.device?.color : undefined))

function setLook(id: string) {
  const [grade, skin] = id.split('/')
  build.change(editor.document.value!, all.value.map((x) => x.key), build.settingsWith(Number(grade), skin))
}
const setColor = (value: number | undefined) => build.change(editor.document.value!, all.value.map((x) => x.key), { ...build.settingsWith(looks.value[0].grade, looks.value[0].skin), device: { grade: looks.value[0].grade, color: value } })
</script>

<template>
  <section v-if="all.length" class="block-fields">
    <label class="named">Material
      <select class="field" :value="look" @change="setLook(($event.target as HTMLSelectElement).value)">
        <option v-if="!look" value="" disabled>mixed</option>
        <option v-for="x in all[0].block.looks" :key="idOf(x)" :value="idOf(x)">{{ x.name }}</option>
      </select>
    </label>
    <BuildColors v-if="colors" :model-value="color" :colors="colors" @update:model-value="setColor" />
    <div class="pairs">
      <button v-if="!stage" type="button" class="button small" title="Everything that belongs to the same base" @click="bases.selectWhole()"><SquareDashedMousePointer :size="15" /> Whole base</button>
      <button type="button" class="button small" :title="stage ? 'All of this prefab, as a file for the CopyPaste plugin' : 'What is selected, as a file for the CopyPaste plugin'" @click="bases.save().catch((ex) => editor.tell(ex.message, 5000))"><Download :size="15" /> For CopyPaste</button>
    </div>
  </section>
</template>

<style scoped>
.pairs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
}
</style>
