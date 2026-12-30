---
layout: page
title: Tools
description: Free tools for Rust servers in your browser. Run a server, draw interfaces, read profiler recordings and find servers that run Carbon.
---

<script setup>
import { sceneStyle } from '@/lib/scenes'
import { tools } from '@/nav'
import { DOWNLOAD } from '@/tools/map-editor/model/desktop'
</script>

# Tools

They run in your browser. Nothing to install, no account to make.

<ul class="tools">
  <li v-for="tool in tools" :key="tool.link">
    <a class="plain scene-link" :href="tool.link" :style="sceneStyle(tool.link)"><strong>{{ tool.text }}</strong><span>{{ tool.summary }}</span></a>
  </li>
</ul>

New to the Map Editor? Its [tutorials](/tools/map-editor/tutorials) show each part of it in a short clip.

Looking for item names, prefabs or the game’s own commands? Those are on [Rustlas](https://rustlas.com/public/items).

## Carbon Suite

All of these tools are also in one app for Windows. It works without internet, connects straight to your server, and opens `.map` files from your disk.

<a class="button primary" :href="DOWNLOAD">Download Carbon Suite</a>

1. Open `Carbon-Suite-Setup.exe`. If Windows says it doesn't know the app, pick **More info**, then **Run anyway**.
2. Carbon Suite opens when it's installed. After that you find it in the Start menu and on your desktop.

It installs only for you, so Windows doesn't ask for an administrator. When a new version is out, the app says so at the top right, and you decide whether to take it. To get new versions without a click, press the version there and turn on **Update automatically**.

To remove the app, uninstall **Carbon Suite** in Windows' settings under Apps. That also removes the Rust servers it downloaded into its own folder. If you have the app from a zip, it goes on updating itself, and you remove it by deleting its folder.

<style scoped>
.tools {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  margin: 32px 0;
  padding: 0;
  list-style: none;
}

.tools li {
  margin: 0;
}

.tools a {
  display: grid;
  align-content: end;
  height: 100%;
  min-height: 190px;
  padding: 22px 24px;
}

.tools strong {
  font-size: 22px;
  font-stretch: 110%;
  font-weight: 640;
}

.tools a:hover strong {
  color: var(--ember-hover);
}

.tools span {
  max-width: 34ch;
  color: var(--muted);
  line-height: 1.5;
}

@media (max-width: 900px) {
  .tools {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 600px) {
  .tools {
    grid-template-columns: 1fr;
  }

  .tools a {
    min-height: 140px;
  }
}
</style>
