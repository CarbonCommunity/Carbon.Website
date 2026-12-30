<script setup lang="ts">
import { MessageSquare, SquareTerminal } from '@lucide/vue'
import { computed, ref } from 'vue'
import { usePanel } from '../../panel'
import CommandInput from '../../ui/CommandInput.vue'
import { useChatSender } from '../../use-chat-sender'
import { useCommandSender } from '../../use-command-sender'

/** A command or a chat message for one server. */
const { entry, can } = usePanel()
const { text: command, run } = useCommandSender()
const { text: message, isSending, send } = useChatSender()

const wantsChat = ref(false)
const isChat = computed(() => can('chat_input') && (wantsChat.value || !can('console_input')))
const id = `command-${entry.key}`
</script>

<template>
  <form v-if="can('console_input') || can('chat_input')" @submit.prevent="isChat ? send() : run()">
    <div v-if="can('console_input') && can('chat_input')" class="segments" role="group" aria-label="What to send">
      <button type="button" :aria-pressed="!isChat" aria-label="Command" title="Command" @click="wantsChat = false"><SquareTerminal :size="14" /></button>
      <button type="button" :aria-pressed="isChat" aria-label="Chat message" title="Chat message" @click="wantsChat = true"><MessageSquare :size="14" /></button>
    </div>
    <input v-if="isChat" v-model="message" class="message" placeholder="Message to everyone" aria-label="Message to everyone" autocomplete="off" enterkeyhint="send" />
    <template v-else>
      <label class="sr-only" :for="id">Command</label>
      <CommandInput :id="id" v-model="command" :history="entry.saved.CommandHistory" is-one-of-many />
    </template>
    <button type="submit" class="button small" :disabled="isChat ? !message.trim() || isSending : !command.trim()">{{ isChat ? 'Send' : 'Run' }}</button>
  </form>
</template>

<style scoped>
form {
  position: relative;
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 4px;
  border-top: 1px solid var(--line);
}

form:focus-within {
  border-top-color: var(--ember);
}

.segments {
  flex: none;
}

.segments > button {
  display: grid;
  place-items: center;
  min-height: 22px;
}

.message {
  flex: 1;
  min-width: 0;
  height: 28px;
  border: 0;
  outline: 0;
  background: none;
  font-size: 13px;
}

.message::placeholder {
  color: var(--faint);
}

form :deep(ul) {
  max-height: 180px;
}

form :deep(li) {
  padding-left: 12px;
}

@media (max-width: 800px), (pointer: coarse) {
  .message {
    height: 40px;
    font-size: 16px;
  }

  .segments > button {
    min-height: 34px;
  }
}
</style>
