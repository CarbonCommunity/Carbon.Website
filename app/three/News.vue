<script setup lang="ts">
import { AppWindow, Blocks, Cpu, Mountain, SlidersHorizontal, Zap } from '@lucide/vue'

/** What is new, each with one line and a jump to its section. */
const large = [
  { name: 'Control Panel', text: 'Your whole server in a browser tab, with a live map in 3D.', link: '#control-panel', icon: SlidersHorizontal, picture: '/three/panel.webp' },
  { name: 'Map Editor', text: 'Make a Rust map of your own: land, roads, monuments, bases, loot.', link: '#map-editor', icon: Mountain, picture: '/map-editor/shape.webp' },
]
const small = [
  { name: 'Carbon Suite', text: 'All our tools in one app for Windows, also without internet.', link: '#tools', icon: AppWindow },
  { name: 'Faster starts', text: 'A restart only compiles the plugins that changed.', link: '#faster', icon: Zap },
  { name: 'Carbon Vanilla', text: 'A Carbon without Oxide, if you write your own plugins.', link: '#vanilla', icon: Blocks },
  { name: 'Rust’s new engine', text: 'Carbon runs on it, and so do most plugins.', link: '#ferrite', icon: Cpu },
]
</script>

<template>
  <section class="band">
    <h2>What’s new, in short</h2>
    <div class="tiles">
      <a v-for="x in large" :key="x.name" class="large" :href="x.link">
        <span class="picture"><img :src="x.picture" alt="" width="1280" height="720" /></span>
        <span class="text"><strong><component :is="x.icon" :size="20" aria-hidden="true" />{{ x.name }}</strong><span>{{ x.text }}</span></span>
      </a>
      <a v-for="x in small" :key="x.name" class="text" :href="x.link">
        <strong><component :is="x.icon" :size="20" aria-hidden="true" />{{ x.name }}</strong><span>{{ x.text }}</span>
      </a>
    </div>
  </section>
</template>

<style scoped>
.tiles {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-top: 36px;
}

a {
  border: 1px solid var(--line);
  background: var(--sheen), var(--surface);
  box-shadow: var(--lift);
  transition: border-color 0.2s;
}

a:hover {
  border-color: var(--faint);
}

.large {
  display: flex;
  flex-direction: column;
  grid-column: span 2;
}

.picture {
  display: block;
  aspect-ratio: 2 / 1;
  overflow: hidden;
  border-bottom: 1px solid var(--line);
}

img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.6s var(--ease);
}

.large:hover img {
  transform: scale(1.02);
}

.text {
  display: block;
  padding: 20px 22px 22px;
}

strong {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 19px;
  font-stretch: 108%;
  font-weight: 640;
  line-height: 1.3;
}

.large strong {
  font-size: 24px;
}

strong svg {
  flex: none;
  color: var(--ember);
}

.text > span {
  display: block;
  margin-top: 7px;
  color: var(--muted);
  line-height: 1.55;
}

@media (max-width: 960px) {
  .tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .tiles {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }

  .large {
    grid-column: auto;
  }
}
</style>
