import { fileURLToPath } from 'node:url'
import { wait } from './browser.mjs'

const tool = (id) => `[data-guide="tool-${id}"]`
const panel = (id) => `[data-guide="panel-${id}"]`
const TOOL_PANEL = '[data-window="tool"]'
const PREFABS = '[data-window="prefabs"]'
const OBJECTS = '[data-window="objects"]'
const SHOTS = '[data-window="shots"]'
const SHARE = '[data-window="share"]'
const CHECK = '[data-window="check"]'
const LINK = 'input[aria-label="Invite link"][readonly]'
const button = (text) => ['button', text]
const RULES = 'dialog.rules'
/** Some of the game's buildings, as somebody could have put them together. */
const MONUMENT = fileURLToPath(new URL('monument.json', import.meta.url))

/** Flies somewhere with the search, which knows monuments, squares of the grid, the size of the brush and the time of day. */
export async function go(page, text, ms = 2600) {
  await page.key('k', { ctrl: true })
  await wait(300)
  await page.type(text, 5)
  await wait(500)
  await page.key('Enter')
  await wait(ms)
}

/** Only the map and the panel at the right, as when someone opens a map. */
export async function tidy(page) {
  await page.key('Escape')
  await page.key('v')
  await page.run(`for (const x of document.querySelectorAll('[data-window] button[title="Close"]')) if (x.getClientRects().length) x.click()`)
  await wait(200)
}

/** The same island every time. */
export const plant = (page) => page.run(`const seed = document.querySelector('#land-seed'); seed.value = '4207'; seed.dispatchEvent(new Event('input', { bubbles: true }))`)

/** As if nothing had happened, for the next clip. */
async function undo(page, times) {
  await tidy(page)
  for (let i = 0; i < times; i++) {
    await page.key('z', { ctrl: true })
    await wait(250)
  }
}

/** Where a block is in the round menu, which has them in the order of the panel. */
const sliceOf = (page, name) => page.run(`
  const at = [...document.querySelectorAll('.build-panel .blocks button')].findIndex((x) => x.getAttribute('aria-label') === ${JSON.stringify(name)})
  const { x, y, width, height } = document.querySelectorAll('.build-wheel .slice')[at].getBoundingClientRect()
  return [x + width / 2, y + height / 2]`)

/** The list of a select isn't part of the page, so this picks without opening it. */
const choose = (page, selector, text) => page.run(`
  const it = document.querySelector(${JSON.stringify(selector)})
  it.value = [...it.options].find((x) => x.text === ${JSON.stringify(text)}).value
  it.dispatchEvent(new Event('change', { bubbles: true }))`)

/** The strip of tools, the bar at the top and the names and keys of the tools, which nearly every clip has. */
const BARS = ['ToolStrip.vue', 'TopBar.vue', 'tools.ts', 'DockWindow.vue']

/**
 * What each clip shows, by the name features.ts has for it. `shows` is what it's made from, in the `ui` folder of the
 * editor: when one of these changes, check.mjs says that the clip is old. `before` and `after` aren't in the clip. The window is
 * 1280 × 720 and the map is always the same, so everything is where it was the last time. `isLast` is for one that ends on
 * another map.
 */
export const SCENES = {
  world: {
    shows: ['StartScreen.vue', 'ShapeTile.vue', 'RulesWindow.vue'],
    isAtStart: true,
    run: async (page) => {
      page.step('Start at New map')
      await page.point('.new')
      page.step('Pick a kind of land')
      await page.focus('.new .shapes', { at: [440, 300], r: 200 })
      for (const shape of ['Volcano', 'Fjords']) {
        await page.click(['.new .shapes button', shape])
        await wait(1200)
      }
      page.step('Open the rules to choose monuments')
      await page.focus('.new .rules')
      await page.click('.new .rules')
      await wait(500)
      await page.focus('dialog.rules')
      await page.look([680, 330], 1.15)
      await wait(2000)
    },
    after: async (page) => {
      await page.key('Escape')
      await page.click(['.new .shapes button', 'Island'])
    },
  },
  monuments: {
    shows: ['PropertiesPanel.vue', 'RulesWindow.vue', 'CustomMonumentFields.vue', ...BARS],
    isLast: true,
    before: async (page) => {
      await go(page, 'O15')
      await page.move([700, 560], 200)
      await page.wheel(-120, 7)
      await wait(1000)
      await page.click(panel('prefabs'))
      await wait(500)
      await page.click([PREFABS + ' button', 'Your own'])
      await page.until(`document.querySelector('${PREFABS} input[type=file]')`)
      await page.files(PREFABS + ' input[type=file]', [MONUMENT])
      await page.until(`[...document.querySelectorAll('${PREFABS} button')].some((x) => x.textContent.startsWith('Parts'))`)
      // How it is turned is decided when it is picked, so that has to be off before.
      await page.click(tool('place'))
      await wait(500)
      await page.run(`[...document.querySelectorAll('${TOOL_PANEL} label')].find((x) => x.textContent.trim() === 'Turn at random').querySelector('input:checked')?.click()`)
      await page.click([PREFABS + ' button', 'Parts'])
      await wait(500)
      await page.click([560, 340])
      await wait(1500)
      await tidy(page)
      // Nobody builds it as one piece.
      await page.key('g', { ctrl: true, shift: true })
      await page.key('Escape')
    },
    run: async (page) => {
      page.step('Select what you built')
      await page.focus({ at: [560, 330], r: 330 })
      await page.drag([[330, 200], [840, 590]], { ms: 1100 })
      await page.until(`document.querySelector('[data-guide="save-prefab"]')`)
      await wait(700)
      page.step('Save it as a prefab, with its land')
      await page.focus(TOOL_PANEL)
      await page.look([1000, 420], 1.35)
      await page.click(button('Save as prefab'))
      await wait(400)
      await page.focus(TOOL_PANEL)
      await page.click(['label', 'With the land around it'])
      await page.click('input[aria-label="Name of the prefab"]')
      await page.type('Radio depot', 60)
      await wait(300)
      await page.key('Enter')
      await wait(500)
      await page.skip(async () => {
        await page.key('o', { ctrl: true })
        await page.until(`document.querySelector('.new .rules')`)
        await plant(page)
        await page.calm()
        await wait(1500)
      })
      page.step('Add it under Rules and monuments')
      await page.look()
      await page.focus('.new .rules')
      await page.click('.new .rules')
      await page.skip(() => page.until(`document.querySelector('${RULES} .add select')`))
      await wait(500)
      await page.focus(RULES)
      await page.look([640, 330], 1.2)
      await page.move(RULES + ' .add')
      await choose(page, RULES + ' .add select', 'Radio depot')
      await wait(700)
      page.step('Say how many, and what leads there')
      await page.focus(RULES + ' main')
      await page.move(RULES + ' main .ways select')
      await choose(page, RULES + ' main .ways label:nth-child(1) select', 'Road')
      await wait(500)
      await page.move(RULES + ' main .ways label:nth-child(3) select')
      await choose(page, RULES + ' main .ways label:nth-child(3) select', 'Road')
      await wait(1000)
      await page.skip(async () => {
        await page.key('Escape')
        await page.click('.create')
        await page.until(`document.querySelector('.start.making')`)
        await page.until(`!document.querySelector('.start')`, { most: 120_000, what: 'the map with the monument' })
        await page.key('h')
        await wait(1500)
      })
      page.step('New maps find a place for it')
      await page.look()
      await page.focus([OBJECTS + ' .row-item', 'Radio depot'])
      await page.click([OBJECTS + ' .row-item button', 'Radio depot'])
      await page.focus()
      page.hidePointer()
      await wait(1200)
      await page.skip(async () => {
        await wait(2500)
        await page.until(`!document.body.innerText.includes('Loading nearby objects')`, { most: 120_000, what: 'the monument on the new map' })
        await wait(2500)
        await page.calm()
      })
      await wait(2600)
    },
    // Neither is there the next time.
    after: (page) => page.run(`await new Promise((resolve, reject) => {
      const opening = indexedDB.open('carbon-map-editor')
      opening.onsuccess = () => {
        const change = opening.result.transaction('kept', 'readwrite')
        for (const key of ['custom-prefabs', 'world-plan']) change.objectStore('kept').delete(key)
        change.oncomplete = resolve
        change.onerror = reject
      }
    })`),
  },
  shape: {
    shows: ['SculptPanel.vue', 'BrushFields.vue', 'StampFields.vue', ...BARS],
    before: async (page) => {
      await page.click(tool('sculpt'))
      // Its pictures take a moment the first time.
      await page.click(button('Stamp'))
      await wait(2500)
      await page.click(button('Brush'))
      await go(page, 'H9')
      await go(page, 'size 60', 300)
      await page.key('v')
    },
    run: async (page) => {
      page.step('Pick Shape', 'T')
      await page.point(tool('sculpt'))
      await page.click(tool('sculpt'))
      await wait(300)
      page.step('Drag to raise the land')
      await page.focus({ at: [430, 230], r: 230 })
      await page.drag([[330, 230], [430, 200], [520, 235], [410, 245]], { ms: 600 })
      await wait(300)
      page.step('Or pick a stamp')
      await page.focus(TOOL_PANEL)
      await page.look([1000, 220], 1.35)
      await page.click(button('Stamp'))
      await wait(900)
      page.step('Click to put it down')
      await page.look()
      await page.focus({ at: [600, 230], r: 330 })
      await page.move([600, 190])
      await wait(500)
      await page.click()
      await wait(1000)
      await page.focus()
      await wait(1300)
    },
    after: (page) => undo(page, 2),
  },
  paint: {
    shows: ['PaintPanel.vue', 'BrushFields.vue', 'LayerField.vue', ...BARS],
    before: async (page) => {
      await go(page, 'size 90', 300)
      await go(page, 'stables a')
    },
    run: async (page) => {
      page.step('Pick Paint', 'B')
      await page.point(tool('paint'))
      await page.click(tool('paint'))
      await wait(300)
      page.step('Choose the ground')
      await page.focus(TOOL_PANEL)
      await page.look([960, 260], 1.35)
      await page.click(button('Forest'))
      await wait(400)
      page.step('Drag to paint it')
      await page.focus({ at: [540, 500], r: 270 })
      await page.look([600, 420], 1.15)
      await page.drag([[420, 520], [560, 470], [650, 540], [480, 590]], { ms: 650 })
      await wait(400)
      page.step('Biomes and topology work the same')
      await page.look([960, 260], 1.35)
      await page.click(button('Biome'))
      await page.focus(TOOL_PANEL)
      await wait(900)
      await page.click(button('Topology'))
      await page.focus(TOOL_PANEL)
      await wait(700)
      await page.focus()
      await wait(1000)
    },
    after: async (page) => {
      await page.click(button('Ground'))
      await undo(page, 1)
    },
  },
  place: {
    shows: ['PrefabsPanel.vue', 'PrefabGrid.vue', 'PrefabCard.vue', 'PlacePanel.vue', ...BARS],
    before: async (page) => {
      await go(page, 'stables a')
      await page.wheel(-120, 6)
      await wait(600)
      // The pictures of prefabs are made when they are first seen.
      await page.click(panel('prefabs'))
      await wait(4000)
      await page.click(PREFABS + ' input')
      await page.type('windmill', 5)
      await wait(4000)
      await page.run(`const it = document.querySelector('${PREFABS} input'); it.value = ''; it.dispatchEvent(new Event('input', { bubbles: true }))`)
      await tidy(page)
    },
    run: async (page) => {
      page.step('Open Prefabs', 'O')
      await page.point(panel('prefabs'))
      await page.click(panel('prefabs'))
      await wait(400)
      page.step('Search for anything in the game')
      await page.focus(PREFABS)
      await page.look([300, 560], 1.35)
      await page.click(PREFABS + ' input')
      await page.type('windmill', 70)
      await wait(700)
      page.step('Pick it')
      await page.focus([PREFABS + ' button', 'Windmill'])
      await page.click([PREFABS + ' button', 'Windmill'])
      await wait(300)
      page.step('Click the map to place it')
      await page.look([440, 260], 1.2)
      await page.focus({ at: [440, 320], r: 270 })
      for (const at of [[430, 330], [330, 260], [560, 380]]) {
        await page.click(at)
        await wait(250)
      }
      await wait(600)
      await page.focus()
      await wait(1200)
    },
    after: (page) => undo(page, 3),
  },
  build: {
    shows: ['BuildPanel.vue', 'BuildWheel.vue', 'BuildHand.vue', ...BARS],
    before: async (page) => {
      await tidy(page)
      await page.click(tool('build'))
      await page.until(`document.querySelector('.build-panel .blocks .game-icon[style*="blob:"]')`, { what: 'the building blocks' })
      // An empty island is the same every time.
      await page.click([TOOL_PANEL + ' button', 'New base by itself'])
      await wait(4000)
      // The last one that was picked is remembered.
      await page.click([TOOL_PANEL + ' .looks button', 'Stone'])
      await page.click([TOOL_PANEL + ' button[aria-label="Foundation"]'])
      await page.click(tool('select'))
      await page.move([560, 380])
      await page.wheel(-120)
      await wait(800)
    },
    run: async (page) => {
      page.step('Pick Build', 'A')
      await page.point(tool('build'))
      await page.click(tool('build'))
      await wait(500)
      page.step('Click to put a foundation down')
      await page.focus({ at: [560, 390], r: 300 })
      await page.click([560, 450])
      await wait(400)
      await page.click([560, 320])
      await wait(500)
      page.step('Open the game’s menu with a right click')
      await page.click([560, 400], { button: 'right' })
      await wait(500)
      await page.focus('.build-wheel')
      await page.click(await sliceOf(page, 'Wall'))
      await wait(400)
      page.step('Change the material with Q and E', 'E')
      await page.key('e')
      await wait(350)
      await page.key('e')
      await wait(400)
      page.step('Build on')
      for (const at of [[560, 305], [495, 410], [622, 410]]) {
        await page.click(at)
        await wait(350)
      }
      await page.move([330, 560])
      await page.focus()
      await wait(1200)
    },
    after: async (page) => {
      await tidy(page)
      await page.run(`[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Back to the map').click()`)
      await wait(600)
      await page.run(`[...document.querySelectorAll('button')].find((x) => /^(Don’t save|Drop|Discard)/.test(x.textContent.trim()))?.click()`)
      await wait(3000)
    },
  },
  roads: {
    shows: ['PathsPanel.vue', ...BARS],
    before: (page) => go(page, 'stables a'),
    run: async (page) => {
      page.step('Pick Roads', 'L')
      await page.point(tool('paths'))
      await page.click(tool('paths'))
      await wait(300)
      page.step('Press Draw a road')
      await page.focus(TOOL_PANEL)
      await page.look([960, 200], 1.35)
      await page.click(button('Draw a road'))
      page.step('Click along the way')
      await page.look()
      await page.focus({ at: [450, 530], r: 310 })
      for (const at of [[250, 560], [380, 450], [560, 480], [660, 610]]) {
        await page.click(at)
        await wait(120)
      }
      await wait(400)
      page.step('Finish, and the land is made to fit', 'Enter')
      await page.key('Enter')
      await wait(900)
      await page.look([450, 500], 1.35)
      await wait(700)
      await page.focus()
      await wait(1200)
    },
    after: (page) => undo(page, 1),
  },
  logic: {
    shows: ['LogicPanel.vue', 'LootFields.vue', 'ShopFields.vue', ...BARS],
    before: async (page) => {
      await go(page, 'harbor 2')
      await page.wheel(120, 6)
      await wait(900)
    },
    run: async (page) => {
      page.step('Pick Logic', 'I')
      await page.point(tool('logic'))
      await page.click(tool('logic'))
      await wait(300)
      page.step('Press Draw the route')
      await page.focus(TOOL_PANEL)
      await page.look([960, 200], 1.35)
      await page.click(button('Draw the route'))
      page.step('Click where the ship should go')
      await page.look()
      await page.focus({ at: [570, 480], r: 340 })
      for (const at of [[330, 610], [560, 640], [760, 480], [800, 300]]) {
        await page.click(at)
        await wait(120)
      }
      await wait(400)
      page.step('Finish it', 'Enter')
      await page.key('Enter')
      await wait(1000)
      page.step('Loot and shops are here too')
      await page.focus(TOOL_PANEL)
      await page.look([960, 220], 1.35)
      await page.click(button('Loot'))
      await page.focus(TOOL_PANEL)
      await wait(1000)
      await page.click(button('Shops'))
      await page.focus(TOOL_PANEL)
      await wait(1400)
    },
    after: async (page) => {
      await page.click(button('Cargo ship'))
      await undo(page, 1)
    },
  },
  see: {
    shows: ['ViewPanel.vue', 'WeatherField.vue', ...BARS],
    // Walking starts where the camera is, so it has to be near the ground. Where the wheel goes depends on what is there.
    before: async (page) => {
      await go(page, 'junkyard')
      await page.until(`!document.body.innerText.includes('Loading nearby objects')`, { most: 120_000, what: 'the junkyard' })
      await page.calm()
      await page.move([560, 330], 200)
      await page.wheel(-120, 8)
      await wait(1000)
    },
    run: async (page) => {
      page.step('Open View')
      await page.point('[data-guide="view"]')
      await page.click('[data-guide="view"]')
      await wait(300)
      page.step('Choose the weather')
      await page.look([1000, 400], 1.3)
      await page.focus('#view-panel')
      await page.move('#view-panel select')
      await choose(page, '#view-panel select', 'Storm')
      await wait(700)
      await page.focus('#view-panel', { at: [420, 380], r: 400 })
      await wait(1000)
      page.step('Press Walk', 'G')
      await page.focus('[data-guide="walk"]')
      await page.key('Escape')
      await page.look()
      await page.click('[data-guide="walk"]')
      page.hidePointer()
      await page.focus()
      await wait(900)
      await page.drag([[640, 450], [640, 290]], { ms: 700 })
      page.step('Look around on foot', 'W')
      await page.key('w', { hold: 1800 })
      await wait(300)
      page.step('Step out of the body', 'G')
      await page.key('g')
      await wait(1800)
    },
    after: async (page) => {
      await page.click('[data-guide="view"]')
      await wait(300)
      await choose(page, '#view-panel select', 'Clear')
      await page.key('Escape')
      // The sky takes its time.
      await wait(12_000)
    },
  },
  show: {
    shows: ['ShowcasePanel.vue', 'ShowcaseStrip.vue', 'ShowcaseFrame.vue', ...BARS],
    before: (page) => go(page, 'harbor 2'),
    run: async (page) => {
      page.step('Pick Showcase', 'Y')
      await page.point(tool('showcase'))
      await page.click(tool('showcase'))
      await wait(700)
      page.step('Keep a view you like')
      await page.focus(button('Keep this view'), { at: [640, 340], r: 330 })
      await page.click(button('Keep this view'))
      await wait(500)
      await page.move([500, 250])
      await page.wheel(-120, 4)
      await wait(900)
      await page.click(button('Keep this view'))
      await wait(600)
      page.step('Make a folder')
      await page.look([330, 520], 1.4)
      await page.focus(SHOTS)
      await page.click(button('New folder'))
      await page.type('Store page', 60)
      await page.key('Enter')
      await wait(400)
      page.step('Drag shots into it')
      const [from, to] = [await page.find('.shots-panel .shot'), await page.find('.shots-panel [data-folder]:last-of-type')]
      await page.drag([from, [to[0], from[1]]], { ms: 1000 })
      await wait(1600)
    },
    after: (page) => undo(page, 5),
  },
  together: {
    shows: ['SharePanel.vue', 'ChatBox.vue', ...BARS],
    before: (page) => go(page, 'compound'),
    run: async (page, invite) => {
      page.step('Press Share')
      await page.point(button('Share'))
      await page.click(button('Share'))
      await wait(500)
      page.step('Make an invite link')
      await page.focus(SHARE)
      await page.look([240, 200], 1.35)
      await page.click(button('Make an invite link'))
      let link
      await page.skip(async () => {
        await page.until(`document.querySelector(${JSON.stringify(LINK)})`)
        // The address people see, not the one of this computer.
        link = await page.run(`
          const it = document.querySelector(${JSON.stringify(LINK)})
          const link = it.value
          const write = () => {
            if (!it.isConnected) return
            if (it.value === link) it.value = link.replace(/^[^#]+/, 'https://carbonmod.gg/tools/map-editor/')
            requestAnimationFrame(write)
          }
          write()
          return link`)
      })
      await page.focus(SHARE)
      await wait(600)
      await page.click(['button', 'Copy'])
      await wait(700)
      let friend
      await page.skip(async () => {
        friend = await invite(link)
        await page.front()
        await wait(1000)
      })
      page.step('Chat while you build')
      await page.focus(SHARE)
      await page.look([240, 330], 1.35)
      await wait(400)
      await friend()
      await page.focus(SHARE)
      await wait(1300)
      page.step('Click a name to go there')
      await page.click(['button', 'Guest 1'])
      await wait(300)
      await page.look()
      await page.focus()
      await wait(2800)
    },
    after: (page) => page.click(button('Stop sharing')),
  },
  safe: {
    shows: ['../check', 'VersionsWindow.vue', 'MainMenu.vue', ...BARS],
    before: (page) => go(page, 'powerplant'),
    run: async (page) => {
      page.step('Open Check')
      await page.point(panel('check'))
      await page.click(panel('check'))
      await page.skip(() => page.until(`/Select all|Nothing/.test(document.querySelector('[aria-label^="Close Map check"]').closest('[data-window]').innerText)`, { what: 'the check' }))
      page.step('See what is wrong, and go there')
      await page.focus(CHECK)
      await page.look([240, 200], 1.35)
      await page.move([CHECK + ' button', 'Go there'])
      await wait(1700)
      page.step('Open the Menu')
      await page.look()
      await page.focus('[data-guide="menu"]')
      await page.click('[data-guide="menu"]')
      await wait(400)
      page.step('Go back to an earlier version')
      await page.focus('#main-menu')
      await page.move(['#main-menu button', 'Earlier versions'])
      await wait(300)
      await page.click(['#main-menu button', 'Earlier versions'])
      await wait(300)
      await page.focus('dialog.versions')
      await page.look([640, 360], 1.3)
      await wait(2200)
    },
    after: (page) => page.key('Escape'),
  },
  track: {
    shows: ['NotesPanel.vue', 'MeasurePanel.vue', ...BARS],
    before: (page) => go(page, 'junkyard'),
    run: async (page) => {
      page.step('Pick Notes', 'Q')
      await page.point(tool('notes'))
      await page.click(tool('notes'))
      await wait(200)
      page.step('Click a place and write')
      await page.focus({ at: [620, 440], r: 170 })
      await page.click([620, 440])
      await page.until(`document.querySelector('input[aria-label="Title"]')`)
      await wait(300)
      await page.look([900, 240], 1.3)
      await page.focus(TOOL_PANEL, { at: [620, 440], r: 90 })
      await page.click('input[aria-label="Title"]')
      await page.type('More loot here', 60)
      await page.key('Enter')
      await wait(600)
      page.step('Pick Measure', 'D')
      await page.look()
      await page.focus(tool('measure'))
      await page.click(tool('measure'))
      await wait(200)
      page.step('Click two places')
      await page.focus(TOOL_PANEL, { at: [525, 430], r: 270 })
      await page.click([330, 480])
      await page.click([720, 380])
      await wait(300)
      await page.focus(TOOL_PANEL, { at: [525, 430], r: 270 })
      await wait(1800)
    },
    after: (page) => undo(page, 2),
  },
  find: {
    shows: ['CommandPalette.vue', 'WorldMap.vue', ...BARS],
    before: async (page) => {
      // The map is drawn the first time it's opened.
      await page.key('m')
      await wait(4000)
      await page.key('m')
      await wait(500)
      await go(page, 'harbor 2')
      await go(page, 'stables a')
    },
    run: async (page) => {
      page.step('Open Search', 'Ctrl K')
      await page.point('.find')
      await page.click('.find')
      await wait(300)
      page.step('Type what you look for')
      await page.focus('.palette')
      await page.look([640, 200], 1.3)
      await page.type('ha', 90)
      await wait(250)
      // The list has grown by now.
      await page.focus('.palette')
      await page.type('rbor 2', 90)
      await wait(800)
      page.step('Go there', 'Enter')
      await page.look()
      await page.focus()
      await page.key('Enter')
      await page.move([700, 470])
      await wait(1500)
      page.step('See the whole map', 'M')
      await page.key('m')
      await wait(2200)
    },
    after: (page) => page.key('m'),
  },
}
