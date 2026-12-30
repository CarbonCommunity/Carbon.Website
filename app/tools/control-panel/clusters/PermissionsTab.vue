<script setup lang="ts">
import { ref } from 'vue'
import PermissionSyncPage from './PermissionSyncPage.vue'
import type { Cluster } from './clusters'
import type { HolderKind } from './permission-sync'

/** The groups of a cluster, and its players one by one. */
const { cluster } = defineProps<{ cluster: Cluster }>()
const kind = ref<HolderKind>('groups')
</script>

<template>
  <PermissionSyncPage :key="kind" v-model:kind="kind" :cluster="cluster" />
</template>
