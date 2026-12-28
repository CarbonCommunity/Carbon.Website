<script setup lang="ts">
import { Download, FilePlus2, LoaderCircle, SquareDashedMousePointer, Upload } from '@lucide/vue'
import { computed, inject, ref, useTemplateRef } from 'vue'
import { editorKey } from '../editor'
import { addPrefabFiles, BASE_FILES, cameWith } from '../model/import-prefabs'

/** Whole bases: from CopyPaste or Rust's own copypaste onto the map, and back. */
const editor = inject(editorKey)!
const { bases, stage, selected } = editor
const input = useTemplateRef('input')
const problem = ref('')
const busy = ref<'load' | 'save' | null>(null)
const canSave = computed(() => (stage.value ? !!editor.document.value?.revision.value && editor.document.value.objects.size > 0 : bases.isSelected.value))

async function attempt(what: 'load' | 'save', run: () => Promise<void>) {
  if (busy.value) return
  busy.value = what
  problem.value = ''
  try {
    await run()
  } catch (ex) {
    problem.value = ex instanceof Error ? ex.message : String(ex)
  }
  busy.value = null
}

function load() {
  const files = [...(input.value?.files ?? [])]
  input.value!.value = ''
  if (!files.length) return
  void attempt('load', async () => {
    const last = (await addPrefabFiles(files, bases.known)).at(-1)
    if (!last) return
    // In the hand right away, to be put down.
    editor.hold(last.prefab)
    editor.tell(`${last.prefab.name}: ${cameWith(last)}. ${last.left.map((x) => x.text).join(' ')}`, 9000)
  })
}
</script>

<template>
  <section class="bases">
    <h3>Bases</h3>
    <div class="rows">
      <button type="button" class="button small" title="A .json file from the CopyPaste plugin, or a .data file from Rust’s own copypaste commands. It becomes one of your own prefabs, ready to be placed" :disabled="!!busy" @click="input?.click()"><LoaderCircle v-if="busy === 'load'" class="spin" :size="15" /><Upload v-else :size="15" /> Load a copied base</button>
      <button type="button" class="button small" :title="stage ? 'All of this prefab, as a file for the CopyPaste plugin' : canSave ? 'What is selected, as a file for the CopyPaste plugin' : 'Select a base on the map first'" :disabled="!!busy || !canSave" @click="attempt('save', () => bases.save())"><LoaderCircle v-if="busy === 'save'" class="spin" :size="15" /><Download v-else :size="15" /> Save for CopyPaste</button>
      <button v-if="!stage" type="button" class="button small" title="Selects everything that belongs to the same base as what is selected" :disabled="!selected.length" @click="bases.selectWhole()"><SquareDashedMousePointer :size="15" /> Select the whole base</button>
      <button v-if="!stage" type="button" class="button small" title="Opens an empty island to build on. What you save there becomes one of your own prefabs" @click="editor.newBase()"><FilePlus2 :size="15" /> New base by itself</button>
    </div>
    <input ref="input" type="file" :accept="BASE_FILES" multiple hidden @change="load" />
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </section>
</template>

<style scoped>
h3 {
  font-size: 12px;
  font-weight: 650;
}

.rows {
  display: grid;
  gap: 3px;
}

.rows .button {
  justify-content: flex-start;
}

.problem {
  color: var(--red, #e5735f);
  font-size: 12px;
}
</style>
