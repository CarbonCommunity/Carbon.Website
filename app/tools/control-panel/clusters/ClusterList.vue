<script setup lang="ts">
import { Layers } from '@lucide/vue'
import { isOnline, nameOf } from '../../server/servers'
import { number, plural } from '../format'
import { hashOf } from '../route'
import { sessionOf } from '../session'
import { serversOf, useClusters, type Cluster } from './clusters'

const clusters = useClusters()

const onlineIn = (cluster: Cluster) => serversOf(cluster).filter(isOnline)
const playersIn = (cluster: Cluster) => onlineIn(cluster).reduce((sum, x) => sum + (sessionOf(x)?.data.info?.players ?? 0), 0)
</script>

<template>
  <ul v-if="clusters.length" aria-label="Clusters">
    <li v-for="cluster in clusters" :key="cluster.id">
      <Layers :size="17" aria-hidden="true" />
      <div class="about">
        <a class="ellipsis" :href="hashOf('cluster', cluster.id)" target="_self">{{ cluster.name }}</a>
        <p class="ellipsis small-text">{{ serversOf(cluster).map(nameOf).join(', ') || 'Its servers aren’t in the list anymore' }}</p>
      </div>
      <p class="numbers small-text">
        <span>{{ onlineIn(cluster).length }} of {{ number(serversOf(cluster).length) }} online</span>
        <span v-if="onlineIn(cluster).length">{{ plural(playersIn(cluster), 'player') }}</span>
      </p>
    </li>
  </ul>
</template>

<style scoped>
ul {
  display: grid;
  gap: 6px;
  margin-top: 16px;
  padding: 0;
  list-style: none;
}

li {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 12px;
  min-height: 50px;
  padding: 7px 12px;
  background: var(--sheen), var(--surface);
  box-shadow: inset 3px 0 var(--ember);
  transition: background 0.12s;
}

li:hover {
  background: var(--raised);
}

svg {
  color: var(--ember);
}

.about {
  min-width: 0;
}

a {
  display: block;
  font-size: 14px;
  font-weight: 620;
  line-height: 1.4;
}

/* All of the row opens the cluster. */
a::after {
  position: absolute;
  inset: 0;
  content: '';
}

a:focus-visible {
  outline: none;
}

a:focus-visible::after {
  outline: 2px solid var(--ember);
  outline-offset: -2px;
}

.numbers {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0 12px;
  font-size: 13px;
  white-space: nowrap;
}

@media (max-width: 760px) {
  li {
    padding: 11px 10px 11px 16px;
  }

  .numbers {
    grid-column: 2 / -1;
    justify-content: flex-start;
  }
}
</style>
