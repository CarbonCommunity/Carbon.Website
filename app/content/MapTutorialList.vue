<!-- Pictures of all tutorials of the Map Editor, which lead to their headings on the same page. -->
<script setup lang="ts">
import { clipOf } from '../tools/map-editor/ui/clips'
import { TUTORIALS } from '../tools/map-editor/guide/tutorials'
</script>

<template>
  <ul class="tutorial-list">
    <li v-for="x in TUTORIALS" :key="x.id">
      <a class="plain" :href="`#${x.id}`">
        <img v-if="x.clip" :src="clipOf(x.clip).picture" alt="" width="960" height="540" loading="lazy" decoding="async" />
        <span v-else class="sign"><component :is="x.icon" :size="34" aria-hidden="true" /></span>
        <strong>{{ x.name }}</strong>
      </a>
    </li>
  </ul>
</template>

<style scoped>
.prose .tutorial-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 14px;
  max-width: none;
  margin-top: 32px;
  padding: 0;
  list-style: none;
}

.prose .tutorial-list li {
  margin: 0;
}

a {
  display: block;
  border: 1px solid var(--line);
  background: var(--panel);
  box-shadow: var(--lift);
  transition: border-color 0.15s;
}

a:hover {
  border-color: var(--ember-line);
}

.prose .tutorial-list img,
.sign {
  display: block;
  width: 100%;
  height: auto;
  margin: 0;
  border: 0;
  aspect-ratio: 16 / 9;
}

.sign {
  display: grid;
  place-items: center;
  color: var(--ember);
}

strong {
  display: block;
  padding: 8px 12px 9px;
  border-top: 1px solid var(--line);
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.35;
}

@media (max-width: 480px) {
  .prose .tutorial-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
}
</style>
