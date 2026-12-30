<script setup lang="ts">
import { Crosshair, ExternalLink, X } from '@lucide/vue'
import { computed, onMounted } from 'vue'
import CopyButton from '../../../../content/CopyButton.vue'
import { ENTITY_FLAGS, type LiveVector } from '../../../server/live'
import { loadItems, nameOfItem } from '../../items'
import { usePanel } from '../../panel'
import { pageColorOf } from '../live/kinds'
import type { LiveEntity } from '../live/live-feed'
import { entityId, type ThingId } from './finder'
import { MAP_SECTION, metres, nameOf, nameOfPath, SECTIONS, stateOf } from './rows'

/** All there is to say about what is picked in the list. */
const props = defineProps<{
  /** Null for what the map itself has. */
  entity: LiveEntity | null
  path: string
  position: LiveVector
  far: number
  entities: ReadonlyMap<number, LiveEntity>
  /** Goes up whenever something about it can be different. */
  turn: number
  /** What is played back isn't on the server anymore. */
  isLive: boolean
}>()
const emit = defineEmits<{ go: []; close: []; pick: [id: ThingId] }>()
const { can, open } = usePanel()

const section = computed(() => SECTIONS.find((x) => x.id === props.entity?.look.kind) ?? (props.entity ? SECTIONS.at(-1)! : MAP_SECTION))
const color = computed(() => (props.entity ? pageColorOf(props.entity.look.kind) : 'var(--folder)'))

/** Its values change without the object being another one. */
const about = computed(() => {
  void props.turn
  const { entity, position: { x, y, z }, entities } = props
  const facts: { name: string; value: string }[] = []
  const add = (name: string, value: string | false | undefined) => value && facts.push({ name, value })
  if (entity) {
    const { flags, person, damage, parent } = entity
    const isPerson = !!person
    add('State', [stateOf(entity), !isPerson && flags & ENTITY_FLAGS.on && 'On', !isPerson && flags & ENTITY_FLAGS.open && 'Open', !isPerson && flags & ENTITY_FLAGS.locked && 'Locked', flags & ENTITY_FLAGS.onFire && 'On fire'].filter(Boolean).join(', '))
    add('Health', !!damage && `${Math.ceil(damage.health * 100)}%`)
    add('Holds', !!person?.held && nameOfItem(person.held))
    add('Wears', person?.worn.map(nameOfItem).join(', '))
    const holder = parent && entities.get(parent.id)
    return { name: nameOf(entity), facts, holder: holder ? { id: entityId(holder.id), name: nameOf(holder) } : null, inside: [...entities.values()].filter((other) => other.parent?.id === entity.id).length, place: [x, y, z].map((value) => value.toFixed(1)).join(', ') }
  }
  return { name: nameOfPath(props.path), facts, holder: null, inside: 0, place: [x, y, z].map((value) => value.toFixed(1)).join(', ') }
})

onMounted(() => void loadItems())
</script>

<template>
  <section class="card" aria-label="What is picked" :style="{ '--kind': color }">
    <header>
      <component :is="section.icon" :size="15" />
      <h3>{{ about.name }}</h3>
      <button type="button" aria-label="Let go of it" title="Let go of it (Esc)" @click="emit('close')"><X :size="14" /></button>
    </header>
    <dl>
      <div><dt>Kind</dt><dd>{{ section.one }}</dd></div>
      <div v-for="x in about.facts" :key="x.name"><dt>{{ x.name }}</dt><dd>{{ x.value }}</dd></div>
      <div v-if="about.holder"><dt>Attached to</dt><dd><button type="button" class="link" @click="emit('pick', about.holder.id)">{{ about.holder.name }}</button></dd></div>
      <div v-if="about.inside"><dt>On it</dt><dd>{{ about.inside }}</dd></div>
      <div><dt>Distance</dt><dd>{{ metres(far) }}</dd></div>
      <div><dt>Position</dt><dd title="x, y, z, the way teleportpos takes them">{{ about.place }}</dd><CopyButton :text="about.place" label="Copy the position" /></div>
      <div v-if="entity"><dt>ID</dt><dd>{{ entity.id }}</dd><CopyButton :text="String(entity.id)" label="Copy the ID" /></div>
      <div><dt>Prefab</dt><dd class="path" :title="path"><bdi>{{ path }}</bdi></dd><CopyButton :text="path" label="Copy the path of the prefab" /></div>
    </dl>
    <div class="buttons">
      <button type="button" class="button" title="Fly there" @click="emit('go')"><Crosshair :size="14" /> Go there</button>
      <slot />
      <button v-if="entity && isLive && can('entities_view')" type="button" class="button" title="Everything about it, under Entities" @click="open('entities', String(entity.id))"><ExternalLink :size="14" /> Entities</button>
    </div>
  </section>
</template>

<style scoped>
.card {
  flex: 0 1 auto;
  overflow: hidden auto;
  min-height: 0;
  scrollbar-width: thin;
  border-top: 1px solid var(--line);
  box-shadow: inset 3px 0 var(--kind);
}

header {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 29px;
  padding-left: 11px;
}

header svg {
  flex: none;
}

header > svg {
  color: var(--kind);
}

.card header h3 {
  flex: 1;
  overflow: hidden;
  color: var(--text);
  font-size: 13px;
  font-weight: 640;
  text-overflow: ellipsis;
  white-space: nowrap;
}

header button {
  display: grid;
  place-items: center;
  width: 32px;
  height: 100%;
  color: var(--faint);
}

header button:hover {
  color: var(--text);
}

dl > div {
  display: flex;
  align-items: center;
  min-height: 20px;
  padding: 0 4px 0 11px;
}

dt {
  flex: none;
  width: 76px;
  padding: 0;
  color: var(--muted);
}

dd {
  flex: 1;
  margin: 0;
  overflow: hidden;
  min-width: 0;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The end of a path says the most. */
.path {
  direction: rtl;
  text-align: left;
}

dl :deep(.copy-button) {
  width: 24px;
  height: 20px;
  border-radius: 0;
}

dl :deep(.copy-button svg) {
  width: 12px;
  height: 12px;
}

.link {
  overflow: hidden;
  max-width: 100%;
  color: var(--ember);
  text-overflow: ellipsis;
}

.link:hover {
  text-decoration: underline;
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 6px 8px 8px 11px;
}

.buttons .button.button svg {
  width: 14px;
  height: 14px;
}

.buttons .button.button {
  flex: 1 1 auto;
  justify-content: center;
  min-height: 26px;
  padding: 0 8px;
}
</style>
