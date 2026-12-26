<script setup lang="ts">
import SteamPage from '@/tools/server/SteamPage.vue'
import { tellInUse } from '../tool'

tellInUse(false)
</script>

<template>
  <main><SteamPage /></main>
</template>
