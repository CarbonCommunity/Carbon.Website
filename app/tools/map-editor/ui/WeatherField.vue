<script setup lang="ts">
import { WEATHERS } from '../../control-panel/map3d/weathers'
import type { WeatherId } from '../../rust-files/climate'

const weather = defineModel<WeatherId>({ required: true })
</script>

<template>
  <label class="named" :title="WEATHERS.find((x) => x.id === weather)?.about">Weather
    <select v-model="weather" class="field"><option v-for="x in WEATHERS" :key="x.id" :value="x.id" :title="x.about">{{ x.name }}</option></select>
  </label>
</template>
