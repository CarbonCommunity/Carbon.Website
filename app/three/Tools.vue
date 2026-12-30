<script setup lang="ts">
import { AppWindow, ArrowRight, Check } from '@lucide/vue'
import { tools } from '../nav'
import { DOWNLOAD } from '../tools/map-editor/model/desktop'

const can = [
  'Works without internet',
  'Connects straight to your server, without the relay',
  'Opens .map files from your disk',
  'Tests your map in Rust itself',
  'Makes maps with Rust’s own generator too',
]
const pictures: Record<string, string> = {
  '/tools/layout-designer/': '/three/designer.webp',
  '/tools/asset-explorer/': '/three/assets.webp',
}
const shown = tools.filter((x) => pictures[x.link])
</script>

<template>
  <section id="tools" class="band">
    <p class="kicker"><AppWindow :size="18" aria-hidden="true" /> Carbon Suite</p>
    <div class="row">
      <div class="app">
        <h2>All tools in one app</h2>
        <p class="intro">The Control Panel, the Map Editor and every other tool of this site, as a free app for Windows.</p>
        <ul>
          <li v-for="x in can" :key="x"><Check :size="17" aria-hidden="true" />{{ x }}</li>
        </ul>
        <p class="buttons">
          <a class="button primary" :href="DOWNLOAD">Download Carbon Suite</a>
          <a class="button" href="/tools/">See all tools</a>
        </p>
      </div>
      <a v-for="x in shown" :key="x.link" class="tool" :href="x.link">
        <span class="picture"><img :src="pictures[x.link]" alt="" width="880" height="652" loading="lazy" decoding="async" /></span>
        <strong>{{ x.text }} <ArrowRight :size="17" aria-hidden="true" /></strong>
        <span class="summary">{{ x.summary }}</span>
      </a>
    </div>
    <p class="note">This site and its tools also come in German, French, Spanish, Russian and Chinese. Pick your language at the top.</p>
  </section>
</template>

<style scoped>
.row {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr) minmax(0, 1fr);
  gap: 32px;
  align-items: end;
}

ul {
  display: grid;
  gap: 9px;
  margin: 24px 0 28px;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  gap: 10px;
  line-height: 1.45;
}

li svg {
  flex: none;
  margin-top: 3px;
  color: var(--good);
}

.tool {
  display: block;
  height: 100%;
  border: 1px solid var(--line);
  background: var(--sheen), var(--surface);
  box-shadow: var(--lift);
  transition: border-color 0.2s;
}

.tool:hover {
  border-color: var(--faint);
}

.picture {
  display: block;
  height: clamp(200px, 20vw, 300px);
  overflow: hidden;
  border-bottom: 1px solid var(--line);
}

.picture img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

strong {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 18px 20px 0;
  font-size: 19px;
  font-stretch: 108%;
  font-weight: 640;
}

strong svg {
  color: var(--faint);
  transition: transform 0.2s var(--ease);
}

.tool:hover svg {
  transform: translateX(3px);
}

.summary {
  display: block;
  padding: 6px 20px 20px;
  color: var(--muted);
  line-height: 1.55;
}

.note {
  margin-top: 24px;
}

@media (max-width: 1100px) {
  .row {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }

  .app {
    grid-column: 1 / -1;
  }
}

@media (max-width: 640px) {
  .row {
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
  }
}
</style>
