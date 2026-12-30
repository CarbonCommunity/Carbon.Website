<script setup lang="ts">
import { computed, ref } from 'vue'
import { chatInput } from '../../../server/calls'
import { isOnline, nameOf, type ServerEntry } from '../../../server/servers'
import { ask } from '../../ask'
import { plural } from '../../format'
import { sessionOf } from '../../session'
import { messageOf, toast } from '../../toasts'
import { SAFE_LENGTH } from '../../use-chat-sender'

/** One line for every server of the cluster. What they answer shows in their tiles. */
const { servers } = defineProps<{ servers: ServerEntry[] }>()

const isChat = ref(false)
const text = ref('')
const isSending = ref(false)

const targets = computed(() => servers.filter((x) => isOnline(x) && sessionOf(x)!.can(isChat.value ? 'chat_input' : 'console_input')))

/** Servers don't repeat messages that are sent from here, so the chat is asked for again. */
async function sendChat(entry: ServerEntry, message: string) {
  const session = sessionOf(entry)!
  const { ChatUsername: username, ChatColor: color, ChatUserId: userId } = entry.saved
  chatInput(session.link, { username, color, userId, message })
  await new Promise((resolve) => setTimeout(resolve, 700))
  if (session.can('chat_view')) await session.refreshChat()
}

async function send() {
  const message = text.value.trim()
  const chosen = targets.value
  if (!message || !chosen.length || isSending.value) return
  isSending.value = true
  try {
    if (!isChat.value) {
      const answer = await ask({ title: `Run on ${plural(chosen.length, 'server')}?`, text: message, confirm: 'Run' })
      if (answer === null) return
    }
    const results = await Promise.allSettled(chosen.map(async (x) => (isChat.value ? sendChat(x, message) : sessionOf(x)!.run(message))))
    results.forEach((x, i) => x.status === 'rejected' && toast('bad', `${nameOf(chosen[i])}: ${messageOf(x.reason)}`))
    if (results.some((x) => x.status === 'fulfilled')) text.value = ''
  } finally {
    isSending.value = false
  }
}
</script>

<template>
  <form class="toolbar" @submit.prevent="send">
    <div class="segments" role="group" aria-label="What to send">
      <button type="button" :aria-pressed="!isChat" @click="isChat = false">Command</button>
      <button type="button" :aria-pressed="isChat" @click="isChat = true">Chat message</button>
    </div>
    <input v-model="text" class="field" :class="{ mono: !isChat }" :placeholder="isChat ? 'Message to the players of every server' : 'Command for every server'" :aria-label="isChat ? 'Message to the players of every server' : 'Command for every server'" autocomplete="off" autocapitalize="off" :spellcheck="isChat" enterkeyhint="send" />
    <button type="submit" class="button small primary" :disabled="!text.trim() || !targets.length || isSending">{{ isChat ? `Send to ${plural(targets.length, 'server')}` : `Run on ${plural(targets.length, 'server')}` }}</button>
    <span v-if="text.length > SAFE_LENGTH" class="long" role="status">{{ text.length }} characters. Some Carbon versions cut off after {{ SAFE_LENGTH }}.</span>
  </form>
</template>

<style scoped>
.toolbar .field {
  flex: 1 1 240px;
  max-width: none;
}

.button {
  min-width: 128px;
}

.long {
  order: 2;
  flex-basis: 100%;
  color: var(--warn);
  font-size: 12.5px;
}

@media (max-width: 800px) {
  .toolbar .field {
    order: 1;
    flex-basis: 100%;
  }

  .button {
    margin-left: auto;
  }
}
</style>
