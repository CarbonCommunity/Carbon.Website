<script setup lang="ts">
import { Brush, Cable, Camera, Compass, Eye, Globe, NotebookPen, Package, Route, ShieldCheck, Shovel, Users, X } from '@lucide/vue'
import type { Component } from 'vue'

/** What the editor can do, for whoever sees it for the first time. */
const emit = defineEmits<{ close: [] }>()

const FEATURES: { name: string; icon: Component; can: string[] }[] = [
  { name: 'Make a whole world', icon: Globe, can: ['Eight kinds of land, from 1,000 to 6,000 m', 'By your rules, with your own monuments', 'Or by Rust itself, in the Windows app'] },
  { name: 'Shape the land', icon: Shovel, can: ['Brushes for beaches, terraces and rain', 'Stamps of mountains, canyons and lakes', 'Height maps in and out, as PNG or RAW'] },
  { name: 'Paint it', icon: Brush, can: ['Ground, biomes, topology and water', 'Holes for caves and tunnels', 'See where trees, ore and animals spawn'] },
  { name: 'Place anything', icon: Package, can: ['Every prefab of the game, with its picture', 'Scatter, snap, line up and break apart', 'Your own prefabs, also from RustEdit'] },
  { name: 'Draw roads, rails and rivers', icon: Route, can: ['Click along the way, and close loops', 'The land evens out and is painted to fit', 'Move any point later, and the rest follows'] },
  { name: 'Bring it to life with Carbon', icon: Cable, can: ['Routes for the cargo ship and Bradleys', 'Wires, loot, shops and respawn times', 'Your pictures on signs, and Steam skins'] },
  { name: 'See it like in the game', icon: Eye, can: ['Rust’s own models, fire and smoke', 'Walk around in sun, rain, storms or snow', 'Test it in Rust itself, in the Windows app'] },
  { name: 'Show it off', icon: Camera, can: ['Pictures up to 4K for your store page', 'Videos with your own camera moves', 'Your own look and watermark, and folders'] },
  { name: 'Build together', icon: Users, can: ['Up to eight others join with a link', 'See each other on the map as players', 'Chat, and undo only what you did'] },
  { name: 'Keep track', icon: NotebookPen, can: ['Pin notes to places on the map', 'Compare two maps to see what changed', 'Measure distance, height and slope'] },
  { name: 'Keep it safe', icon: ShieldCheck, can: ['A check that finds and repairs mistakes', 'Up to ten earlier versions to go back to', 'Saves a .map file any server can load'] },
  { name: 'Find your way', icon: Compass, can: ['A tutorial on the real map', 'Ctrl K finds every tool, prefab and place', 'M shows the whole map, tunnels included'] },
]
</script>

<template>
  <section class="features" aria-labelledby="features-title">
    <div class="top">
      <h2 id="features-title">What you can do here</h2>
      <button type="button" class="icon" title="Hide this list" aria-label="Hide this list" @click="emit('close')"><X :size="14" /></button>
    </div>
    <ul class="groups">
      <li v-for="x in FEATURES" :key="x.name">
        <component :is="x.icon" class="sign" :size="18" aria-hidden="true" />
        <h3>{{ x.name }}</h3>
        <ul><li v-for="line in x.can" :key="line">{{ line }}</li></ul>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.features {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid rgb(255 255 255 / 0.08);
  background: var(--behind);
  box-shadow: 0 10px 34px rgb(0 0 0 / 0.28);
  container-type: inline-size;
}

.top {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  padding: 11px 10px 9px 16px;
  border-bottom: 1px solid rgb(255 255 255 / 0.07);
}

h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 640;
  line-height: 1.3;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.groups {
  display: grid;
  gap: 14px 26px;
  padding: 14px 16px;
  overflow-y: auto;
  scrollbar-width: thin;
}

@container (min-width: 500px) {
  .groups {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (min-width: 1150px) {
  .groups {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@container (min-width: 1500px) {
  .groups {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}

.groups > li {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-content: start;
  gap: 4px 10px;
}

.sign {
  margin-top: 1px;
  color: var(--ember);
}

.features .groups h3 {
  margin: 0;
  color: var(--text);
  font-size: 14.5px;
  font-weight: 620;
  line-height: 1.35;
  letter-spacing: 0;
}

.groups ul {
  display: grid;
  grid-column: 2;
  gap: 2px;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.45;
}
</style>
