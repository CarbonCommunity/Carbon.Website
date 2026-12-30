<script setup lang="ts">
import { computed } from 'vue'
import { nameOf, type ServerEntry } from '../../server/servers'
import { plural } from '../format'
import Modal from '../ui/Modal.vue'
import type { HolderRow, PermissionSync } from './permission-sync'

/** What a group or player has on a server, and what syncing would change about it. */
const { sync, row, entry } = defineProps<{ sync: PermissionSync; row: HolderRow; entry: ServerEntry }>()
const emit = defineEmits<{ close: [] }>()

const isGroups = sync.kind === 'groups'
const holder = computed(() => sync.holderOn(row, entry))
const isCompared = computed(() => entry !== sync.main.value && !(isGroups && sync.isExtra(row)))

const lists = computed(() => {
  const difference = isCompared.value ? sync.differenceOn(row, entry) : null
  if (difference)
    return [
      { title: 'Gets', kind: 'plus', items: difference.gives },
      { title: 'Loses', kind: 'minus', items: difference.takes },
      { title: isGroups ? 'New members' : 'Joins', kind: 'plus', items: difference.adds },
      { title: isGroups ? 'Members who go' : 'Leaves', kind: 'minus', items: difference.removes },
      { title: 'Can’t get, because the plugin or group is missing there', kind: 'absent', items: difference.absent },
    ]
  return [
    { title: 'Permissions', kind: '', items: [...(holder.value?.permissions ?? [])] },
    { title: isGroups ? 'Members' : 'Groups', kind: '', items: [...(holder.value?.links ?? [])] },
  ]
})
const shown = computed(() => lists.value.filter((x) => x.items.length > 0))
</script>

<template>
  <Modal :title="row.name" @close="emit('close')">
    <p class="small-text">{{ isCompared ? `What syncing changes on ${nameOf(entry)}, which has ${plural(holder?.permissions.size ?? 0, 'permission')} there now.` : `On ${nameOf(entry)}` }}</p>
    <section v-for="list in shown" :key="list.title" :class="list.kind">
      <h3>{{ list.title }} <span class="numbers">{{ list.items.length }}</span></h3>
      <ul>
        <li v-for="item in [...list.items].sort()" :key="item">{{ item }}</li>
      </ul>
    </section>
    <p v-if="!shown.length" class="nothing">{{ isCompared ? 'Nothing changes.' : 'It has no permissions.' }}</p>
  </Modal>
</template>

<style scoped>
section {
  margin-top: 12px;
}

h3 {
  margin-bottom: 4px;
  font-size: 13px;
}

h3 span {
  color: var(--faint);
  font-weight: 400;
}

ul {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-height: 220px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

li {
  padding: 1px 7px;
  border: 1px solid var(--line);
  background: var(--bg-sunken);
  font: 12.5px/1.6 var(--mono);
  overflow-wrap: anywhere;
}

.plus h3 {
  color: var(--good);
}

.minus h3 {
  color: var(--bad);
}

.absent h3 {
  color: var(--warn);
}

.nothing {
  margin-top: 12px;
}
</style>
