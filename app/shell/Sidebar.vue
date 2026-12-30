<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { useRoute } from '../lib/page'
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { prefs } from '../lib/prefs'
import { isCurrent, isUnder } from '../lib/path'
import { sidebars, type NavLink } from '../nav'
import SetupPicker from './SetupPicker.vue'

const route = useRoute()
const groups = computed(() => sidebars[prefs.audience])
const root = ref<HTMLElement>()

/** What the reader opened or closed with the arrow. Coming to one of the pages inside opens the list again. */
const switched = reactive<Record<string, boolean>>({})
const isOpen = (item: NavLink) => switched[item.link] ?? isUnder(route.path, item.link)

function reveal() {
  nextTick(() => {
    const active = root.value?.querySelector<HTMLElement>('[aria-current]')
    const box = root.value
    if (!active || !box) return
    const top = active.offsetTop - box.scrollTop
    if (top < 60 || top > box.clientHeight - 60) box.scrollTop = active.offsetTop - box.clientHeight / 2
  })
}

onMounted(reveal)
watch(
  () => route.path,
  (path) => {
    for (const link in switched) if (isUnder(path, link)) delete switched[link]
    reveal()
  }
)
</script>

<template>
  <nav ref="root" class="sidebar" aria-label="Pages">
    <SetupPicker />
    <section v-for="group in groups" :key="group.text">
      <h2>{{ group.text }}</h2>
      <template v-for="item in group.items" :key="item.link">
        <a v-if="!item.pages" :href="item.link" :aria-current="isCurrent(route.path, item.link) ? 'page' : undefined">{{ item.text }}</a>
        <template v-else>
          <div class="parent">
            <a :href="item.link" :aria-current="isCurrent(route.path, item.link) ? 'page' : undefined">{{ item.text }}</a>
            <button type="button" :aria-expanded="isOpen(item)" :aria-label="`Pages under ${item.text}`" @click="switched[item.link] = !isOpen(item)"><ChevronRight :size="15" /></button>
          </div>
          <template v-if="isOpen(item)">
            <a v-for="page in item.pages" :key="page.link" class="under" :href="page.link" :aria-current="isCurrent(route.path, page.link) ? 'page' : undefined">{{ page.text }}</a>
          </template>
        </template>
      </template>
    </section>
  </nav>
</template>

<style scoped>
.sidebar {
  position: relative;
  padding: 24px 20px 64px 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}

section + section {
  margin-top: 26px;
}

h2 {
  margin-bottom: 5px;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 640;
  letter-spacing: 0;
}

a {
  display: block;
  margin-left: 1px;
  padding: 4px 12px;
  border-left: 1px solid var(--line);
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.5;
  transition: color 0.12s;
}

.parent {
  position: relative;
}

.under {
  padding-block: 3px;
  padding-left: 28px;
  font-size: 14px;
}

button {
  position: absolute;
  inset: 0 0 0 auto;
  display: grid;
  width: 36px;
  place-items: center;
  color: var(--faint);
  transition: color 0.12s;
}

button svg {
  transition: rotate 0.12s;
}

button[aria-expanded='true'] svg {
  rotate: 90deg;
}

a:hover,
button:hover {
  color: var(--text);
}

a[aria-current] {
  border-left: 2px solid var(--ember);
  margin-left: 0;
  color: var(--text);
  font-weight: 560;
}
</style>
