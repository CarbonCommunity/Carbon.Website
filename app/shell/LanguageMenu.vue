<script setup lang="ts">
import { Check, Languages } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import { href, isEnglishOnly, type Language, language, LANGUAGES, pickedLanguage, pickLanguage, plainPath } from '../lib/languages'
import { reportTranslation } from '../lib/report'
import { desktopApp } from '../tools/map-editor/model/desktop'

const menu = ref<HTMLDetailsElement>()
const current = LANGUAGES.find((x) => x.id === language)!

/** The language of the browser, for those who never picked one. The button shows it by its name then. */
const offered = ref<(typeof LANGUAGES)[number]>()
onMounted(() => {
  if (language !== 'en' || pickedLanguage()) return
  offered.value = LANGUAGES.find((x) => x.id !== 'en' && navigator.language.toLowerCase().startsWith(x.id))
})
const label = computed(() => offered.value?.name ?? current.id.toUpperCase())

function close(event?: FocusEvent) {
  if (event && (!event.relatedTarget || menu.value?.contains(event.relatedTarget as Node))) return
  menu.value?.removeAttribute('open')
}

function pick(id: Language) {
  close()
  offered.value = undefined
  pickLanguage(id)
  const app = desktopApp()
  if (app) return app.setLanguage(id)
  if (id === language) return
  // The API reference is only there in English.
  const path = plainPath(location.pathname)
  location.assign(href(isEnglishOnly(path) ? '/' : path + location.search + location.hash, id))
}

function startReport() {
  close()
  reportTranslation()
}
</script>

<template>
  <div class="language">
    <details ref="menu" @focusout="close" @keydown.esc="close()">
      <summary :aria-label="`Language: ${current.name}`" title="Language">
        <Languages :size="17" aria-hidden="true" /><span :lang="offered?.id">{{ label }}</span>
      </summary>
      <div class="menu">
        <button v-for="x in LANGUAGES" :key="x.id" type="button" :lang="x.id" :aria-current="x.id === language ? 'true' : undefined" @click="pick(x.id)">
          {{ x.name }}<Check v-if="x.id === language" :size="16" aria-hidden="true" />
        </button>
        <div v-if="language !== 'en'" class="report">
          <p>Translated with AI. Is something wrong?</p>
          <button type="button" @click="startReport">Report a translation</button>
        </div>
      </div>
    </details>
  </div>
</template>

<style scoped>
.language {
  position: relative;
  display: flex;
  flex: none;
}

details {
  display: flex;
}

summary {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 11px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  color: var(--text);
  font-size: 14px;
  font-weight: 530;
  white-space: nowrap;
  cursor: pointer;
  list-style: none;
  transition: border-color 0.15s;
}

summary::-webkit-details-marker {
  display: none;
}

summary:hover,
details[open] summary {
  border-color: var(--faint);
}

details[open] summary::before {
  position: fixed;
  inset: 0;
  z-index: -1;
  content: '';
}

.menu {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  z-index: 60;
  width: 210px;
  padding: 6px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--glass);
  backdrop-filter: var(--frost);
  box-shadow: 0 24px 60px rgb(0 0 0 / 0.5);
}

.menu button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 7px 10px;
  border-radius: var(--radius);
  color: var(--text);
  font-size: 14.5px;
  line-height: 1.4;
  text-align: left;
}

.menu button:hover {
  background: rgb(255 255 255 / 0.08);
}

.menu [aria-current] svg {
  color: var(--ember);
}

.report {
  margin-top: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--line-strong);
}

.report p {
  padding: 0 10px 2px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.45;
}

@media (max-width: 900px) {
  summary {
    justify-content: center;
    min-width: 40px;
    height: 40px;
    padding: 0 9px;
  }

  summary svg {
    display: none;
  }
}
</style>
