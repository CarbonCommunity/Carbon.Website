import type { Field, FieldValue } from '../rust-files/components'
import { groupOf, numberText } from './field-text'

/** A color, and how to show it. */
export interface Swatch {
  css: string
  /** From 0 to 1. */
  alpha: number
  /** Its numbers, the way code takes them. */
  text: string
}

type Rgba = [number, number, number, number]

const numberIn = (fields: Field[], name: string) => Number(fields.find((x) => x.name === name)?.value ?? 0)
const byte = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255)
const hex = (color: number[]) => `#${color.map((x) => byte(x).toString(16).padStart(2, '0')).join('')}`

function rgbaOf(value: FieldValue): Rgba {
  const fields = groupOf(value)?.fields ?? []
  const packed = fields.find((x) => x.name === 'rgba')
  if (packed) return [0, 8, 16, 24].map((x) => ((Number(packed.value) >>> x) & 255) / 255) as Rgba
  return ['r', 'g', 'b', 'a'].map((x) => numberIn(fields, x)) as Rgba
}

/** One brighter than white is shown as the color it has at full brightness. */
export function swatchOf(value: FieldValue): Swatch {
  const color = rgbaOf(value)
  const brightest = Math.max(1, ...color.slice(0, 3))
  return { css: hex(color.slice(0, 3).map((x) => x / brightest)), alpha: Math.min(1, Math.max(0, color[3])), text: color.map((x) => numberText(Math.round(x * 1000) / 1000)).join(', ') }
}

/** A gradient as a CSS background, or null for anything else. */
export function gradientOf(value: FieldValue): string | null {
  const fields = groupOf(value)?.fields
  if (!fields?.some((x) => x.name === 'm_NumColorKeys')) return null
  const keys = (count: string, time: string) =>
    Array.from({ length: numberIn(fields, count) }, (_, i) => ({ at: numberIn(fields, `${time}${i}`) / 65535, color: rgbaOf(fields.find((x) => x.name === `key${i}`)?.value ?? null) }))
  const colors = keys('m_NumColorKeys', 'ctime')
  const alphas = keys('m_NumAlphaKeys', 'atime')
  const isStepped = numberIn(fields, 'm_Mode') === 1
  const at = (list: typeof colors, time: number): Rgba => {
    const next = list.findIndex((x) => x.at >= time)
    if (next <= 0 || isStepped) return (list[next] ?? list.at(-1))?.color ?? [1, 1, 1, 1]
    const [a, b] = [list[next - 1], list[next]]
    const part = b.at > a.at ? (time - a.at) / (b.at - a.at) : 1
    return a.color.map((x, i) => x + (b.color[i] - x) * part) as Rgba
  }
  const times = [...new Set([0, 1, ...colors.map((x) => x.at), ...alphas.map((x) => x.at)])].sort((a, b) => a - b)
  const stop = (from: number, position: number) => `${hex([...at(colors, from).slice(0, 3), at(alphas, from)[3]])} ${(position * 100).toFixed(2)}%`
  return `linear-gradient(90deg, ${times.flatMap((x) => (isStepped ? [stop(x, x), stop(x + 1e-6, x)] : [stop(x, x)])).join(', ')})`
}

/** An animation curve as the path of a 100 by 20 drawing, or null for anything else and one without keys. */
export function curveOf(value: FieldValue): string | null {
  const list = groupOf(value)?.fields.find((x) => x.name === 'm_Curve')?.value
  if (!list || typeof list !== 'object' || list.kind !== 'items') return null
  const keys = list.items.flatMap((x) => {
    const fields = groupOf(x)?.fields
    const key = fields && { time: numberIn(fields, 'time'), value: numberIn(fields, 'value'), from: numberIn(fields, 'inSlope'), to: numberIn(fields, 'outSlope') }
    return key && Number.isFinite(key.time) && Number.isFinite(key.value) && typeof fields.find((y) => y.name === 'value')?.value === 'number' ? [key] : []
  })
  if (!keys.length || keys.length < list.items.length) return null
  const [start, end] = [keys[0].time, keys.at(-1)!.time]
  const at = (time: number) => {
    const next = keys.findIndex((x) => x.time > time)
    if (next <= 0) return (next ? keys.at(-1)! : keys[0]).value
    const [a, b] = [keys[next - 1], keys[next]]
    const span = b.time - a.time
    const t = (time - a.time) / span
    // One that jumps has an endless slope.
    if (!Number.isFinite(a.to) || !Number.isFinite(b.from)) return a.value
    return (2 * t ** 3 - 3 * t ** 2 + 1) * a.value + (t ** 3 - 2 * t ** 2 + t) * span * a.to + (3 * t ** 2 - 2 * t ** 3) * b.value + (t ** 3 - t ** 2) * span * b.from
  }
  const points = Array.from({ length: 81 }, (_, i) => at(start + ((end - start) * i) / 80))
  const [low, high] = [Math.min(...points), Math.max(...points)]
  return `M${points.map((x, i) => `${(i * 1.25).toFixed(2)} ${(high > low ? 18 - ((x - low) / (high - low)) * 16 : 10).toFixed(2)}`).join('L')}`
}
