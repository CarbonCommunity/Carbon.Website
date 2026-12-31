<script setup lang="ts">
import { Check, Copy, KeyRound } from '@lucide/vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import { desktopApp } from '../model/desktop'
import type { MapAiLink } from './use-map-ai'

/** Lets an AI program on this computer work on the open map. */
const props = defineProps<{ ai: MapAiLink }>()

const app = desktopApp()!.ai!
const NAME = 'carbon-map-editor'
const connection = computed(() => props.ai.connection.value)

const command = computed(() => `claude mcp add --scope user --transport http ${NAME} ${connection.value?.address} --header "Authorization: Bearer ${connection.value?.key}"`)
const settings = computed(() => JSON.stringify({ mcpServers: { [NAME]: { type: 'http', url: connection.value?.address, headers: { Authorization: `Bearer ${connection.value?.key}` } } } }, null, 2))

const copied = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
async function copy(what: string, text: string) {
  await navigator.clipboard.writeText(text).then(() => (copied.value = what), () => {})
  clearTimeout(timer)
  timer = setTimeout(() => (copied.value = ''), 2000)
}
onBeforeUnmount(() => clearTimeout(timer))

const isRenewing = ref(false)
function renew() {
  if (isRenewing.value) app.renewKey()
  isRenewing.value = !isRenewing.value
}
</script>

<template>
  <div v-if="connection" class="panel-body">
    <section>
      <label class="check"><input type="checkbox" :checked="connection.isOn" @change="app.set(($event.target as HTMLInputElement).checked)" /> Let an AI work on this map</label>
      <p class="note">A program like Claude Code can then shape and paint the land, place things and look at the result. Ctrl Z takes back each of its steps.</p>
      <p v-if="connection.problem" class="note problem" role="alert">{{ connection.problem }}</p>
      <p v-else-if="connection.isOn && (ai.doing.value || connection.client)" class="note" role="status">{{ ai.doing.value || `Connected: ${connection.client}` }}</p>
    </section>
    <template v-if="connection.isOn">
      <section>
        <h3>Connect</h3>
        <p class="note">Claude Code: paste this into a terminal once, then restart it.</p>
        <button type="button" class="button primary" :title="command" @click="copy('claude', command)"><component :is="copied === 'claude' ? Check : Copy" />{{ copied === 'claude' ? 'Copied' : 'Copy the command' }}</button>
        <p class="note">Other programs: add this to their MCP settings.</p>
        <button type="button" class="button" :title="settings" @click="copy('settings', settings)"><component :is="copied === 'settings' ? Check : Copy" />{{ copied === 'settings' ? 'Copied' : 'Copy the settings' }}</button>
        <template v-if="connection.command">
          <p class="note">Scripts: start this file with “help”.</p>
          <button type="button" class="button" :title="connection.command" @click="copy('path', connection.command)"><component :is="copied === 'path' ? Check : Copy" />{{ copied === 'path' ? 'Copied' : 'Copy the path' }}</button>
        </template>
      </section>
      <section>
        <h3>Try it</h3>
        <p class="note">Ask for something like “Put a snowy mountain in the north, with a forest at its foot, and show me”.</p>
      </section>
      <section>
        <h3>Key</h3>
        <p class="note">Only programs on this computer that have the key can connect. The copied texts contain it.</p>
        <button type="button" class="button" @click="renew" @blur="isRenewing = false"><KeyRound />{{ isRenewing ? 'Lock out the old one?' : 'Make a new key' }}</button>
      </section>
    </template>
  </div>
</template>
