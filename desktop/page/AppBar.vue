<script setup lang="ts">
import { computed } from 'vue'
import Rotor from '@/shell/Rotor.vue'
import LanguageMenu from '@/shell/LanguageMenu.vue'
import SteamButton from '@/shell/SteamButton.vue'
import type { ToolId } from '@/tools/map-editor/model/desktop'
import { PAGES } from './tool'
import { isUpdateOpen, update } from './updates'

/** On top of every window. The Map Editor hides it while a map is open, as it does with the site's, and has the logo in its own bar. */
defineProps<{ current: ToolId }>()
const home = PAGES.find((x) => x.id === 'home')!
/** The Steam account has the button on the right. */
const tools = PAGES.filter((x) => x.id !== 'home' && x.id !== 'steam')

/** The way to everything about new versions. It only stands out when there is one. */
const version = computed(() => {
  const x = update.value
  if (!x) return ''
  if (x.state === 'loading') return `Downloading ${Math.floor(x.part * 100)}%`
  return { none: `Version ${x.current}`, available: 'Update available', ready: 'Restart to update', blocked: 'Update available' }[x.state]
})
</script>

<template>
  <header class="bar">
    <a class="home" :href="home.path" :aria-current="current === 'home' ? 'page' : undefined"><Rotor /> <span>Carbon Suite</span></a>
    <nav aria-label="Tools">
      <a v-for="x in tools" :key="x.id" :href="x.path" :aria-current="x.id === current ? 'page' : undefined">{{ x.name }}</a>
    </nav>
    <button v-if="version" type="button" class="version" :class="{ new: update?.state !== 'none' }" :aria-expanded="isUpdateOpen" @click="isUpdateOpen = !isUpdateOpen">{{ version }}</button>
    <LanguageMenu />
    <SteamButton :aria-current="current === 'steam' ? 'page' : undefined" />
  </header>
</template>

<style scoped>
.bar {
  position: sticky;
  top: 0;
  z-index: 50;
  display: flex;
  align-items: stretch;
  gap: 14px;
  height: var(--bar);
  padding: 0 12px;
  border-bottom: 1px solid var(--line);
  background: var(--bg-sunken);
  font-size: 13.5px;
  font-stretch: 95%;
  user-select: none;
}

.home {
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
  font-weight: 680;
}

.rotor {
  width: 18px;
  color: var(--ember);
}

nav {
  display: flex;
  margin-right: auto;
}

nav a {
  display: flex;
  align-items: center;
  padding: 0 10px;
  white-space: nowrap;
  color: var(--muted);
  font-weight: 540;
}

nav a:hover {
  background: var(--raised);
  color: var(--text);
}

nav [aria-current] {
  color: var(--text);
  box-shadow: inset 0 -2px var(--ember);
}

.version {
  padding: 0 10px;
  color: var(--faint, var(--muted));
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.version:hover {
  background: var(--raised);
  color: var(--text);
}

.version.new {
  color: var(--ember);
  font-weight: 620;
}

/* As the other links in this bar, which is lower than the site's. */
.language :deep(details) {
  align-items: stretch;
}

.language :deep(summary) {
  height: auto;
  padding: 0 10px;
  border: 0;
  color: var(--muted);
  font-size: 13px;
}

.language :deep(summary):hover {
  background: var(--raised);
  color: var(--text);
}

.language :deep(.menu) {
  top: 100%;
}

.steam-button {
  height: auto;
  margin-right: -12px;
  padding: 0 14px;
  border: 0;
  border-left: 1px solid var(--line);
  border-radius: 0;
  font-size: 13px;
}

.steam-button:hover {
  background: var(--raised);
}

button:focus-visible,
a:focus-visible {
  outline-offset: -2px;
}

/* Every tool stays in reach, and what is new. The rest gets shorter. */
@media (max-width: 1260px) {
  nav a {
    padding: 0 7px;
  }

  .steam-button :deep(small) {
    display: none;
  }

  .steam-button :deep(.who) {
    align-content: center;
    max-width: 100px;
  }
}

@media (max-width: 1140px) {
  .bar {
    gap: 8px;
  }

  .home span,
  .steam-button :deep(span) {
    position: absolute;
    overflow: hidden;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
  }
}
</style>
