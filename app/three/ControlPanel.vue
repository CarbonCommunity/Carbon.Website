<script setup lang="ts">
import { SlidersHorizontal } from '@lucide/vue'
import Tour, { type Stop } from './Tour.vue'

const stops: Stop[] = [
  { name: 'Live map', text: 'Players, bases, vehicles and shots in 3D, as they happen. Fly over them or walk around.', picture: '/three/live.webp', clip: '/three/live.webm' },
  { name: 'Overview', text: 'Players, FPS, chat and plugins on one page. What needs a look is at the top.', picture: '/three/panel-overview.webp' },
  { name: 'Players', text: 'See what somebody wears and carries. Drag an item to move it, or give them a new one.', picture: '/three/panel-player.webp' },
  { name: 'Plugins', text: 'What each plugin costs, and why one didn’t compile. Load, reload or unload it with a click.', picture: '/three/panel-plugins.webp' },
  { name: 'Files', text: 'Change plugins and configs right on the server. Errors show up while you type.', picture: '/three/panel-files.webp' },
  { name: 'Accounts', text: 'Let others in by their Steam ID, and tick what each of them may do.', picture: '/three/panel-accounts.webp' },
]
</script>

<template>
  <section id="control-panel" class="band">
    <p class="kicker"><SlidersHorizontal :size="18" aria-hidden="true" /> Control Panel</p>
    <div class="split top">
      <h2>Run your server from a browser</h2>
      <p class="intro">See your server as it is right now and change what you want, on a computer or a phone. You don’t open a port or set up a domain, and there are no passwords: everyone signs in with Steam.</p>
    </div>

    <Tour label="What the Control Panel can do" :stops="stops" />
    <p class="note">The players here are made up. To see the live map like this, pick the folder Rust is installed in on your computer. Without it you see plain boxes.</p>

    <div class="split start">
      <div>
        <h3>Turn it on</h3>
        <p>Type this into the server console, with your own Steam ID. Your server answers with an ID to enter in the Control Panel.</p>
        <div class="commands"><slot /></div>
      </div>
      <div>
        <dl class="facts">
          <div>
            <dt>Private</dt>
            <dd>Your server and your browser encrypt what they send each other. Carbon’s relay passes it on and can’t read it.</dd>
          </div>
          <div>
            <dt>Off at first</dt>
            <dd>It comes with every edition of Carbon and does nothing until you turn it on.</dd>
          </div>
          <div>
            <dt>Demos</dt>
            <dd>Record what happens on the live map and play it back later.</dd>
          </div>
        </dl>
        <p class="buttons">
          <a class="button primary" href="/tools/control-panel/#/demo/overview">Look around a demo server</a>
          <a class="button" href="/owners/web-panel">Read the guide</a>
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.start {
  align-items: start;
  margin-top: 56px;
}

.start .facts {
  margin-top: 0;
}

h3 {
  font-size: 23px;
  font-stretch: 110%;
  font-weight: 660;
}

h3 + p {
  max-width: 38rem;
  margin-top: 10px;
  color: var(--muted);
  line-height: 1.6;
}

.commands {
  margin-top: 18px;
}

.commands :deep(div[class*='language-']) {
  margin: 0;
}
</style>
