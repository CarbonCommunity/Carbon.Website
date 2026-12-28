import { itemByName, itemsState, loadItems } from '../../layout-designer/state/items'
import { isZip, readZip } from '../format/zip'
import { addNamed } from './carried-logic'
import { type PastedEntity, parsePaste } from './copypaste/file'
import { type Known, readBase } from './copypaste/read'
import { readRustPaste } from './copypaste/rust-file'
import { addCustomPrefabs, type CustomPrefab, importCustomPrefab } from './custom-prefabs'
import type { MapDocument } from './document'
import type { MovedId, MoveReport } from './rustedit-convert'
import { type GivenFile, isListFile, isRustEditFile, listsAsLogic, readLists, readPrefabs } from './rustedit-prefab'

/** What RustEdit's files name items with has to be known first. */
export async function hasItems() {
  await loadItems()
  for (let i = 0; itemsState.value === 'loading' && i < 100; i++) await new Promise((resolve) => setTimeout(resolve, 100))
  return itemsState.value === 'ready'
}

async function needItems() {
  if (!(await hasItems())) throw new Error('The list of Rust’s items couldn’t be loaded. Check your internet connection and try again.')
  return (name: string) => itemByName(name)?.Id
}

const bytesOf = async (file: Blob) => new Uint8Array(await file.arrayBuffer())

/** All files, also those in archives. */
async function openAll(files: File[]): Promise<GivenFile[]> {
  const all: GivenFile[] = []
  for (const file of files) {
    if (!/\.zip$/i.test(file.name)) {
      all.push({ path: file.name, bytes: () => bytesOf(file) })
      continue
    }
    const bytes = await bytesOf(file)
    if (!isZip(bytes)) throw new Error(`“${file.name}” isn’t a ZIP archive.`)
    all.push(...readZip(bytes))
  }
  return all
}

const OWN = /\.json$/i
/** Rust's own copypaste commands write these. */
const RUST_PASTE = /\.data$/i
/** What has a base in it. */
export const BASE_FILES = '.json,.data,.zip'
export const PREFAB_FILES = '.json,.data,.zip,.asset,.prefab,.heights,.splat0,.splat1,.biome,.topology,.alpha,.lprof,.vprof'

/** What there is to say about a prefab of another tool. */
export interface AddedPrefab extends MoveReport {
  prefab: CustomPrefab
  /** It is a base from CopyPaste, or from Rust's own copypaste. */
  isBase?: boolean
}

const many = (count: number) => count.toLocaleString('en-US')
const CAME: Partial<Record<MovedId, (n: number) => string>> = {
  objects: (n) => `${many(n)} ${n === 1 ? 'object' : 'objects'}`,
  wires: (n) => `${many(n)} ${n === 1 ? 'wire' : 'wires'}`,
  blocks: (n) => `${many(n)} ${n === 1 ? 'building block' : 'building blocks'}`,
  npcs: (n) => `${many(n)} ${n === 1 ? 'NPC' : 'NPCs'}`,
  'npc-routes': (n) => `${many(n)} ${n === 1 ? 'NPC route' : 'NPC routes'}`,
  vehicles: (n) => `${many(n)} ${n === 1 ? 'vehicle' : 'vehicles'}`,
  loot: (n) => `${many(n)} ${n === 1 ? 'loot list' : 'loot lists'}`,
  shops: (n) => `${many(n)} ${n === 1 ? 'shop' : 'shops'}`,
  pictures: (n) => `${many(n)} ${n === 1 ? 'picture on a sign' : 'pictures on signs'}`,
  bradley: (n) => `${many(n)} ${n === 1 ? 'bradley route' : 'bradley routes'}`,
  cargo: (n) => `${many(n)} cargo ship route`,
  things: (n) => `${many(n)} ${n === 1 ? 'thing' : 'things'}`,
}

/** What came along, in words. */
export const cameWith = ({ prefab, moved }: AddedPrefab) => [...moved.flatMap(({ id, count }) => (count ? (CAME[id]?.(count) ?? []) : [])), ...(prefab.land ? ['its land'] : [])].join(', ')

/** Prefabs from files: those saved here, bases of CopyPaste and of Rust's own copypaste, and those of both kinds of RustEdit. The answer is what there is to say about the latter two. */
export async function addPrefabFiles(files: File[], known: Known): Promise<AddedPrefab[]> {
  const all = await openAll(files)
  const saved = all.filter((x) => OWN.test(x.path))
  const pastes = all.filter((x) => RUST_PASTE.test(x.path))
  const others = all.filter((x) => isRustEditFile(x.path))
  if (others.length && others.every((x) => isListFile(x.path)) && !saved.length && !pastes.length) throw new Error('These are only lists of loot or shops. Add them under Logic, in Loot or Shops.')
  if (!saved.length && !pastes.length && !others.length) throw new Error('There is no prefab in it. Prefabs saved here end in .json, bases copied in Rust in .data, and prefabs of RustEdit in .prefab or .asset.')
  const bases: AddedPrefab[] = []
  for (const x of saved) {
    const text = new TextDecoder().decode(await x.bytes())
    const file = parsePaste(text)
    if (file) bases.push(await addBase(nameOf(x.path), file.entities, known))
    else importCustomPrefab(text)
  }
  for (const x of pastes) bases.push(await addRustBase(nameOf(x.path), await x.bytes(), known))
  if (!others.length) return bases
  const found = await readPrefabs(all, await needItems(), known.pathOf)
  const added = addCustomPrefabs(found.map((x) => x.prefab))
  return [...bases, ...found.map((x, i) => ({ ...x, prefab: added[i] }))]
}

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(OWN, '').replace(RUST_PASTE, '').slice(0, 60) || 'Base'

function needFiles(known: Known) {
  if (!known.isKnown()) throw new Error('Open Rust’s folder first. Its files say what is in a base.')
}

/** What Rust itself copied. Its files only have numbers for prefabs, and neither the pictures of signs nor anything a map could do with what is in boxes. */
async function addRustBase(name: string, bytes: Uint8Array, known: Known): Promise<AddedPrefab> {
  needFiles(known)
  const paste = await readRustPaste(bytes, known)
  if (!paste) throw new Error(`“${name}” isn’t a file of Rust’s copypaste.`)
  const { filled, pictures, gone } = paste
  const added = await addBase(name, paste.entities, known)
  const left = [
    ...(filled ? [`What is in ${filled === 1 ? 'one of its containers' : `${many(filled)} of its containers`} doesn’t come along. On a map they start out empty.`] : []),
    ...(pictures ? [`${pictures === 1 ? 'A sign lost its picture' : `${many(pictures)} signs lost their pictures`}, as Rust doesn’t put those into the file.`] : []),
    ...(gone ? [`Not in the game any more: ${gone === 1 ? 'one thing' : `${many(gone)} things`}.`] : []),
  ]
  return { ...added, left: [...added.left, ...left.map((text) => ({ text, keys: [] }))] }
}

async function addBase(name: string, entities: PastedEntity[], known: Known): Promise<AddedPrefab> {
  needFiles(known)
  const { prefab, blocks, others, wires, filled, gone } = await readBase(name, entities, known)
  const [added] = addCustomPrefabs([prefab])
  const left = [
    ...(filled ? [`What is in ${filled === 1 ? 'one of its containers' : `${many(filled)} of its containers`} is only kept for saving it for CopyPaste again. On a map they start out empty.`] : []),
    ...(gone.length ? [`Not in the game any more: ${gone.join(', ')}.`] : []),
  ]
  return { prefab: added, isBase: true, moved: [{ id: 'blocks', name: 'Building blocks', count: blocks, keys: [] }, { id: 'things', name: 'Things', count: others, keys: [] }, { id: 'wires', name: 'Wires', count: wires, keys: [] }], left: left.map((text) => ({ text, keys: [] })) }
}

/** Loot or shops from files, put into the map. */
export async function addListFiles(document: MapDocument, files: File[], kind: 'loot' | 'shop') {
  const lists = await readLists(await openAll(files))
  const wanted = kind === 'loot' ? { loot: lists.loot, shops: [] } : { loot: [], shops: lists.shops }
  if (!wanted.loot.length && !wanted.shops.length) throw new Error(kind === 'loot' ? 'There is no loot in it. The loot presets of RustEdit end in .lprof.' : 'There is no shop in it. The vending presets of RustEdit end in .vprof.')
  const { logic, left } = listsAsLogic(wanted, await needItems())
  const added = addNamed(logic, document.logic.values(), document.nextKey)
  if (added.length) document.edit(kind === 'loot' ? 'Import loot' : 'Import shops', () => document.change('logic', added))
  return { added, left }
}
