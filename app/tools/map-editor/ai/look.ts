import { kindOf } from '../model/kinds'
import { namedOn } from '../model/named'
import { routeKind } from '../model/routes'
import { FOV } from '../model/showcase'
import { MapPicture, OPEN_SEA } from '../terrain/map-picture'
import { paintedLand } from '../ui/map-from-above'
import { type Answer, counted, type Desk, onMap, Refusal, round } from './desk'
import { landFacts } from './land'

/** Monuments, selected things and roads are named up to this many. */
const MOST_NAMED = 60

export function mapFacts(desk: Desk): Answer {
  const { document, editor, view } = desk
  const half = document.size / 2
  const facts = [`“${document.name.value}”, ${document.size} m along each side: x and z go from ${-half} to ${half}.`, ...landFacts(desk)]
  const named = namedOn(document, editor.prefabs)
  facts.push(named.length ? `${counted(document.objects.size, 'object')}. Places with a name: ${named.slice(0, MOST_NAMED).map((x) => `${x.label} (${round(x.position[0])}, ${round(x.position[2])})`).join('; ')}${named.length > MOST_NAMED ? ` and ${named.length - MOST_NAMED} more` : ''}.` : `${counted(document.objects.size, 'object')}, and no monuments.`)
  const kinds = new Map<string, number>()
  for (const path of document.paths.values()) kinds.set(routeKind(path), (kinds.get(routeKind(path)) ?? 0) + 1)
  if (kinds.size) facts.push(`Lines: ${[...kinds].map(([kind, count]) => counted(count, kind)).join(', ')}.`)
  if (!editor.prefabs.isKnown.value) facts.push('Rust’s folder isn’t open in the editor. Until the person opens it (“Show Rust’s models”), prefabs can’t be found or placed, and pictures from a camera show boxes in place of models.')
  const { value: selected } = editor.selected
  if (selected.length) facts.push(`The person has selected ${counted(selected.length, 'object')}: ${selected.slice(0, 20).map((x) => `key ${x.key} at ${round(x.position[0])}, ${round(x.position[2])}`).join('; ')}.`)
  const { x, z, heading } = view.whereabouts
  const [fx, , fz] = view.focus
  facts.push(view.isWalking ? `The person walks on the map at ${round(x)}, ${round(z)}.` : `The person looks at ${round(fx)}, ${round(fz)}, heading ${Math.round((((heading * 180) / Math.PI) + 360) % 360)}°.`)
  return { text: facts.join('\n') }
}

/** As JPEG, in base64. */
async function packed(picture: Blob) {
  const address = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(picture)
  })
  return address.slice(address.indexOf(',') + 1)
}

const COLORS: Record<string, string> = { monuments: '#ff5a3c', buildings: '#ffb03c', rocks: '#d9d9d9', trees: '#7dff6a', deployables: '#ffe14d', electricity: '#6ad4ff', loot: '#ff7de0', volumes: '#b48cff', other: '#ffffff' }
/** Up to this size a dot for each object isn't just a mess (m). */
const DOTS_UP_TO = 1600
/** Room for the numbers along the edges (pixels). */
const MARGIN = 46

export async function pictureFromAbove({ document, editor, view }: Desk, { x, z, size, width = 1000 }: { x?: number; z?: number; size?: number; width?: number }): Promise<Answer> {
  const side = Math.min(document.size, size ?? document.size)
  const most = (document.size - side) / 2
  // Near the edge of the map it moves in, as there is nothing out there.
  const [px, pz] = [x ?? 0, z ?? 0].map((v) => Math.min(most, Math.max(-most, v)))
  onMap(document, [x ?? 0, z ?? 0])
  const res = width - MARGIN
  const [west, south] = [px - side / 2, pz - side / 2]
  const picture = new MapPicture(() => paintedLand(document), { x: west / document.size + 0.5, z: south / document.size + 0.5, side: side / document.size, res })
  await picture.update(view.isSea, () => {})
  const canvas = Object.assign(window.document.createElement('canvas'), { width, height: width })
  const context = canvas.getContext('2d', { alpha: false })!
  context.fillStyle = OPEN_SEA
  context.fillRect(0, 0, width, width)
  context.drawImage(picture.canvas, MARGIN, 0)
  const at = (wx: number, wz: number): [number, number] => [MARGIN + ((wx - west) / side) * res, res - ((wz - south) / side) * res]

  context.save()
  context.beginPath()
  context.rect(MARGIN, 0, res, res)
  context.clip()
  const rough = side / 8
  const unit = 10 ** Math.floor(Math.log10(rough))
  const every = [1, 2, 5, 10].map((n) => n * unit).find((n) => n >= rough)!
  const lines = (from: number) => Array.from({ length: Math.floor((from + side) / every) - Math.ceil(from / every) + 1 }, (_, i) => (Math.ceil(from / every) + i) * every)
  context.strokeStyle = 'rgb(255 255 255 / 0.28)'
  context.lineWidth = 1
  for (const line of lines(west)) context.strokeRect(Math.round(at(line, 0)[0]) + 0.5, -2, 0, res + 4)
  for (const line of lines(south)) context.strokeRect(MARGIN - 2, Math.round(at(0, line)[1]) + 0.5, res + 4, 0)
  for (const path of document.paths.values()) {
    context.strokeStyle = { river: '#4aa3d8', rail: '#d08a5b', powerline: '#d8c14a' }[routeKind(path) as string] ?? '#f0e6d2'
    context.lineWidth = Math.max(1.5, (path.width / side) * res)
    context.beginPath()
    for (const [i, node] of path.nodes.entries()) context[i ? 'lineTo' : 'moveTo'](...at(node[0], node[2]))
    context.stroke()
  }
  for (const item of document.logic.values()) {
    if (item.kind !== 'cargo' && item.kind !== 'bradley' && item.kind !== 'route') continue
    context.strokeStyle = { cargo: '#7fd0ee', bradley: '#e8c93f', route: '#e58a4a' }[item.kind]
    context.lineWidth = 1.5
    context.setLineDash([7, 5])
    context.beginPath()
    for (const [i, node] of item.nodes.entries()) context[i ? 'lineTo' : 'moveTo'](...at(node[0], node[2]))
    if (item.kind === 'cargo' || item.isLoop) context.closePath()
    context.stroke()
    context.setLineDash([])
  }
  if (side <= DOTS_UP_TO) for (const { position, prefab } of document.objects.values()) {
    const [ox, oy] = at(position[0], position[2])
    if (ox < MARGIN || ox > width || oy < 0 || oy > res) continue
    context.fillStyle = COLORS[kindOf(editor.prefabs.pathOf(prefab) ?? '').id] ?? '#ffffff'
    context.fillRect(ox - 1.5, oy - 1.5, 3, 3)
  }
  context.font = '600 14px sans-serif'
  context.textAlign = 'center'
  context.lineWidth = 3
  for (const { label, position } of namedOn(document, editor.prefabs)) {
    const [ox, oy] = at(position[0], position[2])
    context.fillStyle = '#ff5a3c'
    context.fillRect(ox - 4, oy - 4, 8, 8)
    context.strokeStyle = 'rgb(0 0 0 / 0.75)'
    context.strokeText(label, ox, oy - 9)
    context.fillStyle = '#ffffff'
    context.fillText(label, ox, oy - 9)
  }
  context.restore()

  context.fillStyle = '#ffffff'
  context.font = '13px sans-serif'
  context.textBaseline = 'middle'
  context.textAlign = 'center'
  for (const line of lines(west)) context.fillText(String(line), Math.min(width - 20, Math.max(MARGIN, at(line, 0)[0])), res + MARGIN / 2)
  context.textAlign = 'right'
  for (const line of lines(south)) context.fillText(String(line), MARGIN - 6, Math.min(res - 8, Math.max(8, at(0, line)[1])))
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88))
  if (!blob) throw new Error('The picture couldn’t be made.')
  return { text: `From above, north is up. x goes from ${round(west)} to ${round(west + side)} and z from ${round(south)} to ${round(south + side)}, with a line every ${every} m.`, picture: await packed(blob) }
}

interface CameraInput {
  x: number
  z: number
  height?: number
  distance?: number
  heading?: number
  tilt?: number
  hour?: number
  width?: number
}

/** The camera stays this far above the land and the sea (m). */
const CLEARANCE = 1.7
/** For the map to load its models, before the first picture (ms). */
const LOADING_MOST = 60_000

export async function pictureFromCamera({ document, editor, view }: Desk, { x, z, height = 0, distance = 200, heading = 0, tilt = 25, hour = editor.view.hour, width = 1280 }: CameraInput): Promise<Answer> {
  onMap(document, [x, z])
  const { value: studio } = editor.studio
  if (!studio) throw new Refusal('There is no 3D view yet. Try again in a moment.')
  if (view.isWalking) throw new Refusal('The person walks around on the map right now, and a picture would stop that. Use picture_from_above, or ask them to stop walking.')
  const start = performance.now()
  while (view.scene.isWaiting || view.isFlying) {
    if (performance.now() - start > LOADING_MOST) throw new Refusal('The map is still loading its models. Try again in a minute, or use picture_from_above.')
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  const [turn, down] = [heading, Math.min(89, tilt)].map((v) => (v * Math.PI) / 180)
  const target: [number, number, number] = [x, studio.heightAt(x, z) + height, z]
  const eye: [number, number, number] = [x - Math.sin(turn) * Math.cos(down) * distance, target[1] + Math.sin(down) * distance, z - Math.cos(turn) * Math.cos(down) * distance]
  const least = studio.heightAt(eye[0], eye[2]) + CLEARANCE
  const isLifted = eye[1] < least
  if (isLifted) eye[1] = least
  const { picture, isWhole } = await studio.glance({ position: eye, target, fov: FOV.usual, roll: 0 }, hour, width, Math.round((width * 9) / 16))
  const notes = [`From ${eye.map(round).join(', ')} (x, y, z) to ${target.map(round).join(', ')}, at ${round(hour)} o’clock.`]
  if (isLifted) notes.push('The camera was lifted, as it would have been in the ground.')
  if (!isWhole) notes.push('Not everything had loaded yet. The same picture again shows more.')
  return { text: notes.join(' '), picture: await packed(picture) }
}
