import type { Vec3 } from '../format/world-file'
import { AI_STEPS } from '../model/ai-steps'
import { doesNothing, freeZoneName, isCrossed, type MapZone, middleOfOutline, movedTo, newZone, outlineOf, reshaped, ZONE_NPCS, ZONE_PRESETS, type ZoneRule, zonesIn } from '../model/zones'
import { npcId, type ZONE_LOOKS, type ZONE_MARKS, type ZONE_RULE_IDS } from './definitions'
import { type Answer, type Desk, onMap, type Place, Refusal, round } from './desk'
import { zoneLine } from './logic'

const MARKS: Record<(typeof ZONE_MARKS)[number], MapZone['map']> = { nothing: 'none', name: 'name', area: 'area', both: 'both' }
/** A ball around a place, where nothing about its size was said (m). */
const USUAL = 50
const USUAL_NPCS = 3
const USUAL_MINUTES = 15

interface ZoneInput {
  name: string
  new_name?: string
  preset?: (typeof ZONE_LOOKS)[number]
  x?: number
  z?: number
  radius?: number
  size?: [number, number]
  turn?: number
  points?: Place[]
  bottom?: number
  top?: number
  rules?: (typeof ZONE_RULE_IDS)[number][]
  radiation?: number
  comfort?: number
  temperature?: number
  enter_message?: string
  leave_message?: string
  shows_name?: boolean
  on_map?: (typeof ZONE_MARKS)[number]
  color?: string
  leads_to?: string
  leads_after_seconds?: number
  npcs?: { kind: string; count?: number; respawn_minutes?: number }
}

/** What was said about where it is and how large. Null when nothing was. */
function shapeOf({ document }: Desk, { x, z, radius, size, turn, points }: ZoneInput, old?: MapZone): Partial<MapZone> | null {
  if ([radius, size, points].filter(Boolean).length > 1) throw new Refusal('A zone is a ball with a radius, a box with a size, or an outline of points: say one of them.')
  if (points) {
    if (points.length < 3) throw new Refusal('An outline needs three corners or more.')
    const corners = points.map((p) => onMap(document, p))
    const [mx, mz] = middleOfOutline(corners)
    return { shape: 'outline', nodes: corners.map(([px, pz]): Vec3 => [px, document.heightAt(px, pz), pz]), position: [mx, document.heightAt(mx, mz), mz] }
  }
  if (x === undefined && z === undefined && !radius && !size && turn === undefined) return null
  const [px, pz] = onMap(document, [x ?? old?.position[0] ?? NaN, z ?? old?.position[2] ?? NaN])
  const position: Vec3 = [px, document.heightAt(px, pz), pz]
  if (size) return { shape: 'box', position, size, turn: turn ?? old?.turn ?? 0 }
  if (radius || !old) return { shape: 'sphere', position, radius: radius ?? USUAL }
  return { ...(x === undefined && z === undefined ? {} : { position }), ...(turn === undefined ? {} : { turn }) }
}

export async function setZone(desk: Desk, input: ZoneInput): Promise<Answer> {
  const { document, step } = desk
  const zones = zonesIn(document.logic.values())
  const heightAt = (x: number, z: number) => document.heightAt(x, z)
  const wanted = input.name.trim()
  if (!wanted) throw new Refusal('The zone needs a name.')
  const old = zones.find((x) => x.name.toLowerCase() === wanted.toLowerCase())
  if (!old && !input.points && (input.x === undefined || input.z === undefined)) throw new Refusal(`There is no zone “${wanted}” yet. Say where it is: x and z with a radius or a size, or points.`)
  const shape = shapeOf(desk, input, old)
  const others = zones.filter((x) => x !== old)

  let zone: MapZone
  if (old) {
    zone = structuredClone(old)
    if (shape && !shape.shape && shape.position) zone = movedTo(zone, shape.position[0], shape.position[2], heightAt)
    if (shape && (shape.shape || shape.turn !== undefined)) {
      // Of another shape it starts anew, as high over the ground as new ones are.
      zone = !shape.shape || shape.shape === zone.shape ? reshaped(zone, shape, heightAt) : { ...newZone(old.key, [], 'empty', { ...zone, ...shape } as MapZone, heightAt), name: zone.name }
    }
  } else {
    zone = { ...newZone(document.nextKey(), zones, input.preset ?? 'empty', shape as Pick<MapZone, 'shape' | 'position'>, heightAt), name: wanted }
  }
  if (old && input.preset) zone = { ...zone, ...structuredClone(ZONE_PRESETS.find((x) => x.id === input.preset)!.zone), name: zone.name }
  if (input.new_name?.trim()) zone.name = freeZoneName(zones, input.new_name.trim(), zone.key)
  if (input.bottom !== undefined) zone.bottom = input.bottom
  if (input.top !== undefined) zone.top = input.top
  if (zone.shape !== 'sphere' && zone.top <= zone.bottom) throw new Refusal('The top of a zone has to be above its bottom.')
  if (input.rules) zone.rules = [...new Set<ZoneRule>(input.rules)]
  if (input.radiation !== undefined) zone.radiation = input.radiation
  if (input.comfort !== undefined) zone.comfort = input.comfort
  if (input.temperature !== undefined) zone.temperature = input.temperature
  if (input.enter_message !== undefined) zone.enter = input.enter_message.trim()
  if (input.leave_message !== undefined) zone.leave = input.leave_message.trim()
  if (input.shows_name !== undefined) zone.status = input.shows_name
  if (input.on_map) zone.map = MARKS[input.on_map]
  if (input.color !== undefined) {
    if (!/^#[\da-f]{6}$/i.test(input.color)) throw new Refusal('A color is written like #6fbf5b.')
    zone.color = input.color.toLowerCase()
  }
  if (input.leads_after_seconds !== undefined) zone.targetSeconds = input.leads_after_seconds
  if (input.leads_to !== undefined) {
    const target = others.find((x) => x.name.toLowerCase() === input.leads_to!.trim().toLowerCase())
    if (input.leads_to.trim() && !target) throw new Refusal(`There is no other zone “${input.leads_to}” to send players to. Make that one first.`)
    zone.target = target?.name ?? ''
  }
  if (input.npcs) {
    const { kind, count, respawn_minutes: respawnMinutes } = input.npcs
    const { prefab } = ZONE_NPCS.find((x) => npcId(x.prefab) === kind)!
    zone.npcs = count === 0 ? null : { prefab, count: count ?? zone.npcs?.count ?? USUAL_NPCS, respawnMinutes: respawnMinutes ?? zone.npcs?.respawnMinutes ?? USUAL_MINUTES }
  }
  // Those that send players here keep doing it, and the second of two teleporters is where the first one leads.
  const led = others.filter((x) => old && x.target === old.name && old.name !== zone.name).map((x) => ({ ...x, target: zone.name }))
  const waiting = !old && input.preset === 'portal' ? others.filter((x) => x.name === zone.target && !x.target).map((x) => ({ ...x, target: zone.name })) : []
  await step(old ? AI_STEPS.zoneChange : AI_STEPS.zone, function* () {
    document.change('logic', [zone, ...led, ...waiting])
  })
  const doubts = [...(doesNothing(zone) && input.preset !== 'portal' ? ['It does nothing yet: give it rules, radiation, NPCs or messages.'] : []), ...(zone.shape === 'outline' && isCrossed(outlineOf(zone)) ? ['Its sides cross each other, so parts of it count as outside.'] : []), ...(input.preset === 'portal' && !zone.target ? ['It leads nowhere until there is a second one: make that with the same preset.'] : [])]
  return { text: `${old ? 'Changed' : 'Made'} a zone: ${zoneLine(zone)}.${waiting.length ? ` “${waiting[0].name}” leads here now, and back.` : ''}${doubts.length ? ` ${doubts.join(' ')}` : ''}` }
}
