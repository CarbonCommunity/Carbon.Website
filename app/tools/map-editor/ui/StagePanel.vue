<script setup lang="ts">
import { computed } from 'vue'
import { readableName } from '../model/prefabs'
import { WHOLE_MAP } from '../model/ranges'
import type { PrefabStage } from '../model/stage'
import RangeField from './RangeField.vue'
import type { StageKeeper } from './use-stage'

/** The name and the land of a prefab that is open by itself. */
const props = defineProps<{ stage: PrefabStage; alone: StageKeeper }>()
const document = computed(() => props.stage.document)
const hasLand = computed({ get: () => props.stage.hasLand.value, set: (value) => (props.stage.hasLand.value = value) })
const reach = computed({ get: () => props.stage.reach.value, set: (value) => (props.stage.reach.value = value) })
const replaces = computed({ get: () => props.alone.replaces.value, set: (value) => (props.alone.replaces.value = value) })
const objects = computed(() => (void document.value.revision.value, document.value.objects.size))
const from = computed(() => props.alone.copied.value)
const MOST_NAMES = 8
const lost = computed(() => {
  const all = from.value?.lost ?? []
  const rest = all.slice(MOST_NAMES).reduce((sum, x) => sum + x.count, 0)
  return all.slice(0, MOST_NAMES).map(({ name, count }) => `${readableName(name).toLowerCase()}${count > 1 ? ` (${count})` : ''}`).join(', ') + (rest ? `, and ${rest} more` : '')
})
</script>

<template>
  <div class="panel-body">
    <label class="named name">Name <input v-model="document.name.value" class="field" maxlength="60" /></label>
    <dl>
      <div><dt>Objects</dt><dd>{{ objects.toLocaleString('en-US') }}</dd></div>
      <div v-if="alone.count.value"><dt>On your map</dt><dd>{{ alone.count.value.toLocaleString('en-US') }}</dd></div>
    </dl>
    <p v-if="alone.count.value" class="note">Saving changes {{ alone.count.value === 1 ? 'the one' : 'those' }} on your map too. Parts you moved there stay where they are.</p>
    <section v-if="from">
      <h3>A copy of {{ from.name }}</h3>
      <p class="note">Rust’s own monuments can’t be changed, so this becomes one of your own prefabs. Its guards don’t come along, and its puzzles aren’t wired.</p>
      <p v-if="lost" class="note">These have no prefab of their own and are missing: {{ lost }}.</p>
      <label v-if="from.object" class="check" title="The monument you opened it from goes, and this stands there once you save it"><input v-model="replaces" type="checkbox" /> Replace the one on your map</label>
    </section>
    <section>
      <h3>Land</h3>
      <label class="check" title="Goes under it wherever you place it, and on new maps the generator makes"><input v-model="hasLand" type="checkbox" /> With the land around it</label>
      <template v-if="hasLand">
        <RangeField v-model="reach" label="How far" :min="5" :max="400" :least="1" :most="WHOLE_MAP" unit="m" />
        <p class="note">The land inside of the circle comes along, and blends into what is around it at its edge.</p>
      </template>
    </section>
  </div>
</template>

<style scoped>
.panel-body .name {
  --columns: 42px minmax(0, 1fr);
}

dl {
  display: grid;
  gap: 3px;
  margin: 7px 0 0;
}

dl div {
  display: flex;
  justify-content: space-between;
}

dt {
  color: var(--muted);
}

dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
</style>
