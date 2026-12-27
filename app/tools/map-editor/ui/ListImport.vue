<script setup lang="ts">
import { Upload } from '@lucide/vue'
import { inject, ref, useTemplateRef } from 'vue'
import { editorKey } from '../editor'
import { addListFiles } from '../model/import-prefabs'

/** Brings in loot or shops that were saved with RustEdit. */
const props = defineProps<{ kind: 'loot' | 'shop' }>()
const emit = defineEmits<{ added: [key: number] }>()
const editor = inject(editorKey)!
const input = useTemplateRef('input')
const note = ref('')
const isBad = ref(false)

async function take() {
  const files = [...(input.value?.files ?? [])]
  input.value!.value = ''
  if (!files.length || !editor.document.value) return
  note.value = ''
  isBad.value = false
  try {
    const { added, left } = await addListFiles(editor.document.value, files, props.kind)
    if (added.length) emit('added', added.at(-1)!.key)
    note.value = [added.length ? '' : 'The map has these already.', ...left].filter(Boolean).join(' ')
  } catch (ex) {
    note.value = (ex as Error).message
    isBad.value = true
  }
}
</script>

<template>
  <button type="button" class="button small" :title="`${kind === 'shop' ? 'Vending' : 'Loot'} presets of RustEdit (${kind === 'shop' ? '.vprof' : '.lprof'}), or a ZIP file with some`" @click="input?.click()"><Upload :size="15" /> Import</button>
  <input ref="input" type="file" :accept="`${kind === 'shop' ? '.vprof' : '.lprof'},.zip`" multiple hidden @change="take" />
  <p v-if="note" class="said" :class="isBad ? 'problem' : 'note'" role="status">{{ note }}</p>
</template>

<style scoped>
.said {
  flex-basis: 100%;
}
</style>
