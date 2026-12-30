<script setup lang="ts">
import { defineAsyncComponent, shallowRef } from 'vue'
import { nameOf, type ServerEntry } from '../../server/servers'
import { languageOf } from '../files/languages'
import { messageOf } from '../toasts'
import Modal from '../ui/Modal.vue'
import Notice from '../ui/Notice.vue'
import type { FileRow, FileSync } from './file-sync'

/** A file as it is on a server, and as syncing would make it. */
const { sync, row, entry } = defineProps<{ sync: FileSync; row: FileRow; entry: ServerEntry }>()
const emit = defineEmits<{ close: [] }>()
const CompareView = defineAsyncComponent(() => import('../files/CompareView.vue'))

const main = sync.main.value!
const texts = shallowRef<{ from: string; here: string } | null>(null)
const problem = shallowRef('')
sync.readBoth(row, entry).then(
  (found) => (texts.value = found),
  (error: unknown) => (problem.value = messageOf(error))
)
</script>

<template>
  <Modal :title="row.name" is-wide @close="emit('close')">
    <Notice v-if="problem" title="It can’t be shown" :text="problem" />
    <Notice v-else-if="!texts" title="Loading" is-loading />
    <div v-else class="views"><CompareView :before="texts.here" :after="texts.from" :before-label="`Now on ${nameOf(entry)}`" :after-label="`On ${nameOf(main)}`" :language="languageOf(row.name)" /></div>
  </Modal>
</template>

<style scoped>
.views {
  height: min(620px, calc(100dvh - 120px));
  border: 1px solid var(--line);
}
</style>
