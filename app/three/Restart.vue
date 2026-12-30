<script setup lang="ts">
import { Zap } from '@lucide/vue'
import { onBeforeUnmount, onMounted, ref } from 'vue'

/** Three starts of a server with eight plugins, drawn against the same clock. */
const PLUGINS = 8

const drawing = ref<HTMLElement>()
/** Before somebody sees it, nothing is drawn. Then all three starts run at the same time. */
const isWaiting = ref(false)
let watching: IntersectionObserver | undefined
onMounted(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  watching = new IntersectionObserver(
    ([entry]) => {
      isWaiting.value = !entry!.isIntersecting
      if (!isWaiting.value) watching?.disconnect()
    },
    { threshold: 0.6 }
  )
  watching.observe(drawing.value!)
})
onBeforeUnmount(() => watching?.disconnect())

const why = [
  { what: 'Only what changed', how: 'Carbon keeps your plugins the way it compiled them. After a restart, it only compiles the ones you changed.' },
  { what: 'Up to four at once', how: 'New Rust version? Then all plugins have to compile again, but now up to four at the same time.' },
  { what: 'Less waiting', how: 'Carbon used to wait a fixed second for its hooks, and searched the whole hook list each time a plugin asked for one. Both are gone.' },
  { what: 'No gap when you save', how: 'The old version of a plugin runs until the new one is ready. If the new one has an error, the old one stays.' },
]
</script>

<template>
  <section id="faster" class="band">
    <p class="kicker"><Zap :size="18" aria-hidden="true" /> Speed</p>
    <div class="split top">
      <h2>Your server starts faster</h2>
      <p class="intro">Before players can join, your plugins have to compile and Rust has to load the map. Compiling now takes a lot less of that time.</p>
    </div>

    <figure ref="drawing" class="drawing" :class="{ waiting: isWaiting }">
      <div class="start">
        <h3>Before</h3>
        <p>All plugins compile, one after the other</p>
        <div class="line" aria-hidden="true">
          <i v-for="n in PLUGINS" :key="n" class="plugin" />
          <span class="map">Rust loads the map</span>
          <span class="open">Open</span>
        </div>
      </div>
      <div class="start">
        <h3>Carbon 3.0</h3>
        <p>Only the plugin you changed compiles</p>
        <div class="line" aria-hidden="true">
          <span class="lanes one"><i v-for="n in PLUGINS" :key="n" class="plugin" :class="{ kept: n > 1 }" /></span>
          <span class="map">Rust loads the map</span>
          <span class="open">Open</span>
        </div>
      </div>
      <div class="start">
        <h3>Carbon 3.0, after a Rust update</h3>
        <p>All plugins compile, up to four at once</p>
        <div class="line" aria-hidden="true">
          <span class="lanes"><i v-for="n in PLUGINS" :key="n" class="plugin" /></span>
          <span class="map">Rust loads the map</span>
          <span class="open">Open</span>
        </div>
      </div>
      <figcaption class="note">
        <p><i class="plugin" />A plugin compiles</p>
        <p><i class="plugin kept" />Kept from last time</p>
        <p>An example with eight plugins, not to scale.</p>
      </figcaption>
    </figure>

    <dl class="why">
      <div v-for="x in why" :key="x.what">
        <dt>{{ x.what }}</dt>
        <dd>{{ x.how }}</dd>
      </div>
    </dl>
  </section>
</template>

<style scoped>
/* All widths come from --one, the time one plugin takes to compile. */
.drawing {
  --one: 6.6%;
  display: grid;
  gap: 30px;
  margin: 48px 0 0;
  padding: clamp(20px, 3vw, 40px);
  border: 1px solid var(--line);
  background: var(--sheen), var(--surface);
  box-shadow: var(--lift);
}

.start h3 {
  display: inline;
  margin-right: 12px;
  font-size: 18px;
  font-stretch: 108%;
  font-weight: 640;
}

.start p {
  display: inline;
  color: var(--muted);
}

.line {
  display: flex;
  height: 60px;
  margin-top: 12px;
  background: linear-gradient(90deg, var(--line) 1px, transparent 1px) 0 0 / var(--one) 100%;
  clip-path: inset(0);
  transition: clip-path 3.2s linear;
}

.waiting .line {
  clip-path: inset(0 100% 0 0);
  transition: none;
}

.plugin {
  flex: none;
  width: var(--one);
  border: solid var(--surface);
  border-width: 0 2px 0 0;
  background: var(--ember) var(--gloss);
}

.plugin.kept {
  background: var(--good) var(--gloss);
}

.lanes {
  display: grid;
  flex: none;
  grid-template-rows: repeat(4, minmax(0, 1fr));
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: 2px 0;
  width: calc(var(--one) * 2);
}

.lanes .plugin {
  width: auto;
}

/* One plugin compiles, and the others only have to load next to it. */
.lanes.one {
  grid-auto-columns: 25%;
  width: var(--one);
}

.lanes.one .plugin:first-child {
  grid-area: 1 / 1 / 2 / 5;
}

.map {
  display: grid;
  flex: none;
  width: calc(var(--one) * 5);
  place-items: center;
  background: var(--raised) var(--gloss);
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.25;
  text-align: center;
}

.open {
  display: grid;
  align-items: center;
  padding-left: 12px;
  border-left: 3px solid var(--text);
  font-weight: 640;
}

figcaption {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 24px;
}

figcaption p {
  display: flex;
  align-items: center;
  gap: 9px;
}

figcaption p:last-child {
  margin-left: auto;
}

figcaption .plugin {
  width: 14px;
  height: 14px;
  border: 0;
}

figcaption .plugin.kept {
  width: 5px;
}

.why {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 28px 40px;
  margin: 40px 0 0;
}

dt {
  font-size: 19px;
  font-stretch: 108%;
  font-weight: 640;
}

dd {
  margin: 8px 0 0;
  color: var(--muted);
  line-height: 1.6;
}

@media (max-width: 960px) {
  .why {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .start h3,
  .start p {
    display: block;
    margin: 0;
  }

  .line {
    height: 48px;
  }

  .map {
    font-size: 12.5px;
  }

  .open {
    padding-left: 6px;
    font-size: 13px;
  }

  figcaption p:last-child {
    margin-left: 0;
  }

  .why {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  .line {
    transition: none;
  }
}
</style>
