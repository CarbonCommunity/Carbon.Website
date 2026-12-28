import type { TemplateData } from './unity/scene-extract'

/** A prefab inside of another, and where it is in there. */
export interface Nested {
  template: TemplateData
  /** Column-major 4x4. */
  matrix: number[]
}

/** A prefab with everything of those inside of it. */
export function joined(template: TemplateData, nested: Nested[]): TemplateData {
  const items = [...template.items]
  const shadows = [...template.shadows]
  const colliders = [...template.colliders]
  const volumes = [...template.volumes]
  const lights = [...template.lights]
  const movers = [...(template.movers ?? [])]
  // Each extraction numbers its LOD chains from 0: move nested ones past what is already here.
  const lastChain = (x: TemplateData) => [...x.items, ...x.shadows].reduce((m, i) => Math.max(m, i.lodChain ?? -1), -1) + 1
  let chainBase = lastChain(template)
  for (const { template: inner, matrix } of nested) {
    const base = chainBase
    const moverBase = movers.length
    const shifted = (mover: number) => (mover >= 0 ? mover + moverBase : -1)
    const movedBy = (mover: number | undefined) => (mover === undefined ? {} : { mover: shifted(mover) })
    movers.push(...(inner.movers ?? []).map((x) => ({ ...x, parent: shifted(x.parent), above: multiply(matrix, x.above) })))
    chainBase += lastChain(inner)
    for (const item of [...inner.items, ...inner.shadows]) {
      // Clips are about the prefab's own objects.
      ;(item.isShadowOnly ? shadows : items).push({
        ...item,
        ...movedBy(item.mover),
        ...(item.skin ? { skin: { ...item.skin, bones: item.skin.bones.map((x) => multiply(matrix, x)), movers: item.skin.movers.map(shifted) } } : {}),
        node: undefined,
        boneNodes: undefined,
        lodChain: item.lodChain >= 0 ? item.lodChain + base : -1,
        matrix: multiply(matrix, item.matrix),
        ...(item.bones ? { bones: item.bones.map((x) => multiply(matrix, x)) } : {}),
        lodCenter: transformPoint(matrix, item.lodCenter),
        biomeCenter: transformPoint(matrix, item.biomeCenter),
      })
    }
    for (const collider of inner.colliders) colliders.push({ ...collider, matrix: multiply(matrix, collider.matrix) })
    for (const volume of inner.volumes) volumes.push({ ...volume, matrix: multiply(matrix, volume.matrix) })
    for (const light of inner.lights) lights.push({ ...light, ...movedBy(light.mover), matrix: multiply(matrix, light.matrix) })
  }
  return { name: template.name, items, shadows, refs: [], colliders, volumes, lights, nodes: template.nodes, ...(movers.length ? { movers } : {}), ...(template.emitters ? { emitters: template.emitters } : {}) }
}

function multiply(a: number[], b: number[]): number[] {
  const out = new Array<number>(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
    }
  }
  return out
}

function transformPoint(m: number[], p: [number, number, number]): [number, number, number] {
  return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]
}
