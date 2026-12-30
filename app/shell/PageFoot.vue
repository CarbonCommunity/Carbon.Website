<script setup lang="ts">
import { useData, useRoute } from '../lib/page'
import { computed } from 'vue'
import { language } from '../lib/languages'
import { isCurrent } from '../lib/path'
import { prefs } from '../lib/prefs'
import { reportTranslation } from '../lib/report'
import { sidebars } from '../nav'

const route = useRoute()
const { page, frontmatter } = useData()

const around = computed(() => {
  const all = sidebars[prefs.audience].flatMap((x) => x.items).flatMap((x) => [x, ...(x.pages ?? [])])
  const index = all.findIndex((x) => isCurrent(route.path, x.link))
  return index < 0 ? {} : { previous: all[index - 1], next: all[index + 1] }
})

const edit = computed(() => frontmatter.value.source ?? `https://github.com/CarbonCommunity/Carbon.Documentation/edit/main/site/${page.value.file}`)
</script>

<template>
  <footer class="foot">
    <nav v-if="around.previous || around.next" aria-label="Previous and next page">
      <a v-if="around.previous" :href="around.previous.link"><span>Previous</span>{{ around.previous.text }}</a>
      <a v-if="around.next" class="next" :href="around.next.link"><span>Next</span>{{ around.next.text }}</a>
    </nav>
    <p>
      Something wrong or unclear? <a :href="edit" target="_blank" rel="noopener">Change this page</a> or
      <a href="https://discord.gg/carbonmod" target="_blank" rel="noopener">tell us on Discord</a>.
    </p>
    <p v-if="language !== 'en'">This page was translated with AI. <button type="button" @click="reportTranslation">Report a translation</button> that is wrong or could be better.</p>
  </footer>
</template>

<style scoped>
.foot {
  margin-top: 72px;
  padding-top: 24px;
  border-top: 1px solid var(--line);
}

nav {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  margin-bottom: 28px;
}

nav a {
  font-size: 17px;
  font-weight: 600;
}

nav a:hover {
  color: var(--ember);
}

nav .next {
  grid-column: 2;
  text-align: right;
}

nav span {
  display: block;
  color: var(--faint);
  font-size: 13.5px;
  font-weight: 400;
}

p {
  color: var(--muted);
  font-size: 14.5px;
}

p :is(a, button) {
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
