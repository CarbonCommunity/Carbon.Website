<script setup lang="ts">
import { Mountain } from '@lucide/vue'
import CLIPS from '../tools/map-editor/ui/feature-clips.json'
import Tour, { type Stop } from './Tour.vue'

/** The clips of the editor's own start page, with their steps. */
const clip = (name: keyof typeof CLIPS): Pick<Stop, 'picture' | 'clip' | 'steps'> => ({
  picture: `/map-editor/${name}.webp?${CLIPS[name].version}`,
  clip: `/map-editor/${name}.webm?${CLIPS[name].version}`,
  steps: CLIPS[name].steps,
})

const stops: Stop[] = [
  { name: 'Shape the land', text: 'Raise mountains, dig lakes or stamp down a whole canyon.', ...clip('shape') },
  { name: 'Make a whole world', text: 'Eight kinds of land up to 6,000 m, with the monuments you choose.', ...clip('world') },
  { name: 'Draw roads, rails and rivers', text: 'Click along the way. The land evens out to fit.', ...clip('roads') },
  { name: 'Place anything', text: 'Every prefab of the game, with its picture.', ...clip('place') },
  { name: 'Build bases', text: 'With the game’s own round menu, in every material and skin.', ...clip('build') },
  { name: 'Bring it to life', text: 'Routes for the cargo ship and Bradleys, wires, loot and shops, for servers with Carbon.', ...clip('logic') },
  { name: 'Walk around in it', text: 'In sun, rain, storms or snow, with Rust’s own models.', ...clip('see') },
  { name: 'Build together', text: 'Up to eight others join with a link.', ...clip('together') },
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
