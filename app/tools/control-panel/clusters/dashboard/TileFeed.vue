<script setup lang="ts">
import { ArrowDown } from '@lucide/vue'
import { computed, useTemplateRef } from 'vue'
import { CHAT_CHANNELS } from '../../../server/calls'
import { clock } from '../../format'
import { usePanel } from '../../panel'
import { isError } from '../../session'
import RustText from '../../ui/RustText.vue'
import VirtualList from '../../ui/VirtualList.vue'
import { mergeFeed, view } from './feed'

/** The console and the chat of a server in one. */
const { session, can, open } = usePanel()
const list = useTemplateRef('list')

const lines = computed(() => mergeFeed(session.logs.value, session.chat.value, view.kind, view.search))
const isPerson = (id: string) => id.length === 17
const nothing = computed(() => {
  if (view.search.trim()) return 'Nothing matches'
  if (view.kind === 'console' && !can('console_view')) return 'Your account can’t read the console'
  if (view.kind === 'chat') return can('chat_view') ? 'Nobody has said anything' : 'Your account can’t read the chat'
  return 'Nothing yet'
})
</script>

<template>
  <div class="feed">
    <VirtualList v-if="lines.length" ref="list" :items="lines" :row-height="19" label="Console and chat" follows-end>
      <template #default="{ item: { log, chat } }">
        <p v-if="log" class="line" :class="{ warning: log.type === 'Warning', error: isError(log), input: log.isInput, restart: log.isRestart }">
          <time>{{ clock(log.time) }}</time>
          <span><template v-if="log.isInput">&gt; </template>{{ log.message }}</span>
        </p>
        <p v-else-if="chat" class="line said">
          <time>{{ clock(chat.time) }}</time>
          <span>
            <span v-if="chat.channel !== 0" class="tag">{{ CHAT_CHANNELS[chat.channel] ?? 'Other' }}</span>
            <button v-if="isPerson(chat.userId) && can('players_view')" type="button" :style="{ color: chat.color }" @click="open('players', chat.userId)">{{ chat.username }}</button>
            <b v-else :style="{ color: chat.color }">{{ chat.username }}</b>
            {{ ' ' }}<RustText :text="chat.message" />
          </span>
        </p>
      </template>
    </VirtualList>
    <p v-else class="nothing">{{ nothing }}</p>
    <button v-if="lines.length && list && !list.isAtEnd" type="button" class="button small jump" @click="list.toEnd()"><ArrowDown :size="14" />Newest</button>
  </div>
</template>

<style scoped>
.feed {
  position: relative;
  display: grid;
  min-width: 0;
  min-height: 0;
  background: var(--bg-sunken);
}

.feed :deep(.virtual) {
  padding: 4px 0;
}

.line {
  display: grid;
  grid-template-columns: 5.4em minmax(0, 1fr);
  padding: 1px 8px;
  font: 12px/17px var(--mono);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.line:hover {
  background: var(--surface);
}

time {
  color: var(--faint);
}

/* What people say stands out from what the server prints. */
.line:not(.said) {
  color: var(--muted);
}

.said {
  background: rgb(255 255 255 / 0.025);
}

.said > span {
  white-space: normal;
}

.tag {
  margin-right: 5px;
}

.said :is(button, b) {
  font-weight: 650;
}

.said button:hover {
  text-decoration: underline;
}

.line.warning {
  color: var(--warn);
}

.line.error {
  color: var(--bad);
}

.line.input {
  color: var(--ember);
}

.restart {
  margin: 4px 0;
  border-block: 1px solid var(--line-strong);
}

.nothing {
  align-self: center;
  padding: 12px;
  color: var(--faint);
  text-align: center;
}

.jump {
  position: absolute;
  right: 14px;
  bottom: 8px;
}
</style>
