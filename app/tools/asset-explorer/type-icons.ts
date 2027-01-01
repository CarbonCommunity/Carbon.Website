import { Axis3d, Box, BoxSelect, Camera, Clapperboard, File, FileCode, FileText, Image, LayoutDashboard, Lightbulb, PaintBucket, Shapes, Sparkles, Type, Volume2 } from '@lucide/vue'
import type { Component } from 'vue'

const ICONS: [RegExp, Component][] = [
  [/Transform$/, Axis3d],
  [/^(GameObject|Prefab)/, Box],
  [/Collider$/, BoxSelect],
  [/^(Anim|Avatar|BlendTree)/, Clapperboard],
  [/^Material$/, PaintBucket],
  [/^(Mesh|SkinnedMesh|LODGroup)/, Shapes],
  [/^(Texture|Sprite|Cubemap|RenderTexture)/, Image],
  [/^Audio/, Volume2],
  [/^ParticleSystem/, Sparkles],
  [/^(Light|ReflectionProbe)$/, Lightbulb],
  [/^Camera$/, Camera],
  [/^Canvas/, LayoutDashboard],
  [/Font(Asset)?$/, Type],
  [/^TextAsset$/, FileText],
]

/** The picture next to a component or what a field points at. */
export const iconOf = (type: string, isScript = false): Component => ICONS.find(([kind]) => kind.test(type))?.[1] ?? (isScript ? FileCode : File)
