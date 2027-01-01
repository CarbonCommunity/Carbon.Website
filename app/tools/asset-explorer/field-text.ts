import type { Field, FieldGroup, FieldValue } from '../rust-files/components'

/** One line of the inspector. */
export interface FieldRow {
  id: string
  depth: number
  label: string
  /** How code gets to it from the component, like inputs[0].niceName. */
  code: string
  name: string
  value: FieldValue
  hasMore: boolean
}

/** Rust.DamageType, in its order. What protects from damage has a number for each. */
const DAMAGE_TYPES = [
  'Generic', 'Hunger', 'Thirst', 'Cold', 'Drowned', 'Heat', 'Bleeding', 'Poison', 'Suicide', 'Bullet', 'Slash', 'Blunt', 'Fall', 'Radiation', 'Bite', 'Stab', 'Explosion',
  'Radiation Exposure', 'Cold Exposure', 'Decay', 'Electric Shock', 'Arrow', 'Anti Vehicle', 'Collision', 'Fun Water', 'Bee Sting', 'Paintball', 'Cannon',
]
/** Lists that have one item for each value of an enum. */
const ITEM_NAMES: Record<string, string[]> = { 'ProtectionProperties.amounts': DAMAGE_TYPES }
/** What Unity itself shows for these, in its order. */
const TRANSFORM = new Map([
  ['m_LocalPosition', 'Position'],
  ['m_LocalRotation', 'Rotation'],
  ['m_LocalScale', 'Scale'],
])
const AXES = new Set(['x', 'y', 'z', 'w', 'width', 'height'])
const ID = /^[0-9a-f-]{32,36}$/

/** A name from code the way Unity's inspector writes it: "m_WalkSpeed" is "Walk Speed". */
export function readable(name: string): string {
  const plain = name.replace(/^.*\//, '').replace(/^<(.+)>k__BackingField$/, '$1').replace(/^(m_|_|k(?=[A-Z]))/, '')
  const spaced = plain
    .replace(/([a-z])([A-Z\d])/g, '$1 $2')
    .replace(/([A-Z\d])([A-Z][a-z])/g, '$1 $2')
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1) : name
}

/** A number the way someone typed it. Files keep the nearest one that fits into 4 bytes, like 0.33000001311302185 for 0.33. */
export function numberText(value: number): string {
  if (Number.isInteger(value) || Math.fround(value) !== value) return String(value)
  for (let digits = 6; digits < 9; digits++) {
    const short = Number(value.toPrecision(digits))
    if (Math.fround(short) === value) return String(short)
  }
  return String(value)
}

export const groupOf = (value: FieldValue): FieldGroup | null => (value !== null && typeof value === 'object' && value.kind === 'group' ? value : null)

/** The angles of a rotation the way Unity turns them: first around Z, then X, then Y. */
function anglesOf(x: number, y: number, z: number, w: number): number[] {
  const up = 2 * (w * x - y * z)
  const isPole = Math.abs(up) > 0.99999
  const angles = isPole
    ? [Math.sign(up) * 90, (2 * Math.atan2(y, w) * 180) / Math.PI, 0]
    : [Math.asin(up), Math.atan2(2 * (w * y + x * z), 1 - 2 * (x * x + y * y)), Math.atan2(2 * (w * z + x * y), 1 - 2 * (x * x + z * z))].map((a) => (a * 180) / Math.PI)
  return angles.map((a) => Math.round(a * 1000) / 1000 + 0)
}

/** The numbers of a vector, rotation or rectangle, to show in one line. Null for anything else. */
export function axesOf(name: string, value: FieldValue): { axis: string; text: string }[] | null {
  const group = groupOf(value)
  if (!group || group.fields.length < 2 || group.fields.length > 4) return null
  const parts = group.fields.map((x) => ({ axis: x.name.replace(/^m_/, '').toLowerCase(), value: x.value }))
  if (!parts.every((x) => AXES.has(x.axis) && typeof x.value === 'number')) return null
  const numbers = parts.map((x) => x.value as number)
  if (numbers.length === 4 && (group.type === 'Quaternionf' || name === 'm_LocalRotation')) return anglesOf(...(numbers as [number, number, number, number])).map((x, i) => ({ axis: 'XYZ'[i], text: numberText(x) }))
  return parts.map((x, i) => ({ axis: x.axis[0].toUpperCase(), text: numberText(numbers[i]) }))
}

export const isColor = (value: FieldValue) => {
  const fields = groupOf(value)?.fields
  return !!fields && ((fields.length === 4 && fields.every((x, i) => x.name === 'rgba'[i] && typeof x.value === 'number')) || (fields.length === 1 && fields[0].name === 'rgba'))
}

/** What a group is best known by: what a player reads, its picture or its first text. */
export function gistOf({ fields }: FieldGroup): FieldValue {
  const named = fields.find((x) => x.name === 'legacyEnglish' || x.name === 'english' || x.name === 'm_Texture')
  return named?.value ?? fields.find((x) => typeof x.value === 'string' && x.value && !ID.test(x.value))?.value ?? null
}

interface Inside {
  label: string
  code: string
  name: string
  value: FieldValue
}

/** An item of a map, by its key. Unity keeps them as pairs, Ferrite as groups of one. */
function pairOf(value: FieldValue): { key: string; value: FieldValue } | null {
  const [first, second, ...more] = groupOf(value)?.fields ?? []
  if (!first || more.length) return null
  if (!second) return first.name.startsWith('_') ? { key: first.name, value: first.value } : null
  const isKey = typeof first.value === 'string' || typeof first.value === 'number'
  return first.name === 'first' && second.name === 'second' && isKey ? { key: String(first.value), value: second.value } : null
}

/** What a value has in it, for what isn't shown in one line. */
function insideOf(name: string, code: string, value: FieldValue, owner: string): Inside[] {
  if (value === null || typeof value !== 'object') return []
  if (value.kind === 'items') {
    const names = ITEM_NAMES[`${owner}.${code}`]
    return value.items.map((x, i) => {
      const pair = pairOf(x)
      return { label: pair?.key ?? names?.[i] ?? `Element ${i}`, code: pair?.key ?? `${code}[${i}]`, name: '', value: pair ? pair.value : x }
    })
  }
  if (value.kind !== 'group' || axesOf(name, value) || isColor(value)) return []
  return value.fields.map((x) => ({ label: readable(x.name), code: `${code}.${plainName(x.name)}`, name: x.name, value: x.value }))
}

const plainName = (name: string) => name.replace(/^<(.+)>k__BackingField$/, '$1')

/** Every line there is with these open. `owner` is the type of the component. */
export function rowsOf(fields: Field[], owner: string, open: ReadonlySet<string>): FieldRow[] {
  const out: FieldRow[] = []
  const add = (list: Inside[], depth: number, above: string) => {
    list.forEach((x, i) => {
      const id = `${above}/${i}`
      const inside = insideOf(x.name, x.code, x.value, owner)
      out.push({ ...x, id, depth, hasMore: inside.length > 0 })
      if (open.has(id)) add(inside, depth + 1, id)
    })
  }
  const order = [...TRANSFORM.keys()]
  const isTransform = fields.some((x) => x.name === 'm_LocalPosition')
  const first = isTransform ? order.flatMap((x) => fields.find((y) => y.name === x) ?? []) : []
  const sorted = [...first, ...fields.filter((x) => !first.includes(x))]
  add(sorted.map((x) => ({ label: (isTransform && TRANSFORM.get(x.name)) || readable(x.name), code: plainName(x.name), name: x.name, value: x.value })), 0, '')
  return out
}
