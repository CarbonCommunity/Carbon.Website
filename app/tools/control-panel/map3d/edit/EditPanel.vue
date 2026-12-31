<script setup lang="ts">
import { computed } from 'vue'
import HandleBar from '../../../map-editor/ui/HandleBar.vue'
import RangeField from '../../../map-editor/ui/RangeField.vue'
import { readableName } from '../../../map-editor/model/prefabs'
import type { AssetClient } from '../../../rust-files/client'
import type { ServerConnection } from '../../../server/types'
import type { LiveFeed } from '../live/live-feed'
import type { LiveSkins } from '../live/live-skins'
import type { EntityEditor } from './entity-editor'
import EntityInspector from './EntityInspector.vue'

/** Beside the live map while somebody edits: the same handles as in the Map Editor, and all about what is selected. */
const props = defineProps<{ editor: EntityEditor; feed: LiveFeed; connection: ServerConnection; skins: LiveSkins; /** Null until Rust's folder is open. */ client: AssetClient | null }>()
const emit = defineEmits<{ spawn: [] }>()
const { snap, gizmo, selection, inHand, turn, state } = props.editor
const isInUse = computed(() => selection.value.size > 0 && !inHand.value)
</script>

<template>
  <p v-if="state !== 'ready'" class="note asking" role="status">Asking the server</p>
  <template v-else>
    <HandleBar v-model:gizmo="gizmo" :snap="snap" :is-in-use="isInUse" @pick="inHand = ''" />
    <div class="panel-body">
      <section v-if="inHand">
        <h2>{{ readableName(inHand) }}</h2>
        <p class="note">Click on the map to spawn it. Drag from there to say which way it faces.</p>
        <RangeField v-model="turn" label="Turned" :min="0" :max="360" unit="°" />
        <button type="button" class="button" title="Put it down without spawning it (Esc)" @click="inHand = ''">Done</button>
      </section>
      <EntityInspector v-else-if="selection.size" :editor="editor" :feed="feed" :connection="connection" :skins="skins" :client="client" />
      <section v-else>
        <p class="note">Click an entity on the map to change it, or drag a box around several.</p>
        <button type="button" class="button main" title="Everything the server can spawn (O)" @click="emit('spawn')">Spawn something</button>
      </section>
      <section>
        <h3>While moving</h3>
        <label class="check" title="What you move sideways goes up and down with the land"><input v-model="snap.followsGround" type="checkbox" /> Follow the ground</label>
        <label class="check" title="It leans with the slope it is moved to"><input v-model="snap.leans" type="checkbox" /> Lean with slope</label>
        <label class="check" title="Sides meet the sides of what is next to them, so walls and foundations fit together (J)"><input v-model="snap.toObjects" type="checkbox" /> Snap to objects <kbd>J</kbd></label>
      </section>
    </div>
  </template>
</template>

<style scoped>
h2 {
  font-size: 16px;
  font-weight: 680;
  line-height: 20px;
}

.asking {
  padding: 4px 11px 12px;
}
</style>
