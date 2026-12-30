<script setup lang="ts">
import { Mountain } from '@lucide/vue'
import { clipOf } from '../tools/map-editor/ui/clips'
import Tour, { type Stop } from './Tour.vue'

const stops: Stop[] = [
  { name: 'Shape the land', text: 'Raise mountains, dig lakes or stamp down a whole canyon.', ...clipOf('shape') },
  { name: 'Make a whole world', text: 'Eight kinds of land up to 6,000 m, with the monuments you choose.', ...clipOf('world') },
  { name: 'Add your own monuments', text: 'Build one once, and every new map finds a place for it by itself.', ...clipOf('monuments') },
  { name: 'Draw roads, rails and rivers', text: 'Click along the way. The land evens out to fit.', ...clipOf('roads') },
  { name: 'Place anything', text: 'Every prefab of the game, with its picture.', ...clipOf('place') },
  { name: 'Build bases', text: 'With the game’s own round menu, in every material and skin.', ...clipOf('build') },
  { name: 'Bring it to life', text: 'Routes for the cargo ship and Bradleys, wires, loot and shops, for servers with Carbon.', ...clipOf('logic') },
  { name: 'Walk around in it', text: 'In sun, rain, storms or snow, with Rust’s own models.', ...clipOf('see') },
  { name: 'Build together', text: 'Up to eight others join with a link.', ...clipOf('together') },
]
</script>

<template>
  <section id="map-editor" class="map-editor">
    <div class="band">
      <p class="kicker"><Mountain :size="18" aria-hidden="true" /> Map Editor</p>
      <div class="split top">
        <h2>Make your own map</h2>
        <p class="intro">Let it make an island for you or open a map you have, and change whatever you like. You get a normal <code>.map</code> file that any Rust server can load. Your maps stay on your computer.</p>
      </div>

      <Tour label="What the Map Editor can do" :stops="stops" />

      <p class="buttons">
        <a class="button primary" href="/tools/map-editor/">Open the Map Editor</a>
        <a class="button" href="/tools/map-editor/tutorials">Tutorials</a>
        <a class="button" href="/owners/custom-maps">Put a map on your server</a>
      </p>
      <p class="note">It takes models and monuments from the game itself, so have Rust installed on the computer you use it on.</p>
    </div>
  </section>
</template>

<style scoped>
.map-editor {
  padding-block: clamp(56px, 7vw, 104px);
  scroll-margin-top: var(--bar);
  background: var(--bg-sunken);
}

code {
  font-size: 0.9em;
}

.buttons {
  margin-top: 32px;
}
</style>
