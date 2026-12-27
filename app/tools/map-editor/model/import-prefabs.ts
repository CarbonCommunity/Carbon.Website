import { itemByName, itemsState, loadItems } from '../../layout-designer/state/items'
import { isZip, readZip } from '../format/zip'
import { addNamed } from './carried-logic'
import { addCustomPrefabs, importCustomPrefab } from './custom-prefabs'
import type { MapDocument } from './document'
import { type FoundPrefab, type GivenFile, isListFile, isRustEditFile, listsAsLogic, type PathOf, readLists, readPrefabs } from './rustedit-prefab'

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
export const PREFAB_FILES = '.json,.zip,.asset,.prefab,.heights,.splat0,.splat1,.biome,.topology,.alpha,.lprof,.vprof'

/** Prefabs from files: those saved here, and those of both kinds of RustEdit. The answer is what there is to say about the latter. */
export async function addPrefabFiles(files: File[], pathOf: PathOf): Promise<FoundPrefab[]> {
  const all = await openAll(files)
  const saved = all.filter((x) => OWN.test(x.path))
  const others = all.filter((x) => isRustEditFile(x.path))
  if (others.length && others.every((x) => isListFile(x.path)) && !saved.length) throw new Error('These are only lists of loot or shops. Add them under Logic, in Loot or Shops.')
  if (!saved.length && !others.length) throw new Error('There is no prefab in it. Prefabs saved here end in .json, and those of RustEdit in .prefab or .asset.')
  for (const x of saved) importCustomPrefab(new TextDecoder().decode(await x.bytes()))
  if (!others.length) return []
  const found = await readPrefabs(all, await needItems(), pathOf)
  addCustomPrefabs(found.map((x) => x.prefab))
  return found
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
