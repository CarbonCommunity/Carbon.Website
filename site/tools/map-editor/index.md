---
layout: app
title: Map Editor
description: Make and change Rust maps in your browser. Shape the land, paint biomes, let new maps place your own monuments, draw roads, and set up cargo ship routes, Bradleys and wiring for Carbon servers.
---

<script setup>
import { defineAsyncComponent, onMounted, ref } from 'vue'

const load = () => import('@/tools/map-editor/MapEditor.vue')
const MapEditor = defineAsyncComponent(load)
const isLoaded = ref(false)
onMounted(() => load().then(() => (isLoaded.value = true)))
</script>

<ClientOnly v-if="isLoaded">
<MapEditor />
</ClientOnly>

<div v-else class="intro prose">

# Map Editor

Make a Rust map or change one you have. Shape the land, paint the ground and its biomes, place any prefab of the game, draw roads, rails and rivers, and save the result as a `.map` file your server can load. The editor can also make a whole island from a size and a seed, with monuments, roads and everything else on it. [Your own monuments](#add-your-own-monuments) go on it by themselves: build one once, and every new map finds a place for it.

Walk around in your map to see how big things are, and open the doors you placed.

Fires burn, smoke rises and windmills turn as they do in the game. **Effects and movement** under **View** (Shift F) stops all of it.

Pick the **Weather** under **View**, next to the time of day: overcast, rain, a storm, fog or dust. It snows in the arctic, and while you walk around you hear the rain and the thunder. It only changes what you see, and isn't saved in the map.

Select a crate, a vending machine or anything with sockets to see what it holds, sells or is wired to, and change it right there. It starts with what the game puts in it. To get at one thing in a group, double click it.

To see only what plugins can spawn and destroy, pick **Entities** in the list at the right of **Prefabs**. The others are a part of the map that stays.

On a Carbon server, a map can also bring its own route for the cargo ship, places for Bradleys to patrol, wires between switches, doors and lights, loot, shops, and points where players start. [Custom maps](/owners/custom-maps) says how to load it.

Your maps stay on your computer. Nothing is uploaded.

The [tutorials](/tools/map-editor/tutorials) show each part of the editor in a short clip. In the editor they are under **Tutorials** on the left.

## Make a new map by your own rules

Pick a size, a seed and a kind of land at the start, then **Create map**. For more say in it, open **Rules and monuments** first. It needs Rust's folder open.

- Switch rules on or off, or change them: how many monuments there are, how far apart they stand, on which biomes and ground, and how close together cliffs, rocks and wrecks are.
- Under **What it places**, leave out single prefabs, or change how many there are. Monuments also have their own tiers and biomes there. The Excavator is only in the desert until you switch on other biomes for it.
- Every change has an arrow beside it that brings back what the game has, for one value, one prefab or a whole rule. **Reset all** does it for everything.
- Save your rules under a name, or as a file for somebody else.

These rules are about what is in the map file. Ore, trees, animals and loot that a server spawns while it runs aren't part of it.

### Add your own monuments

Build a monument once, and new maps place it by themselves, the way they place the game's own ones. Each map finds a fitting spot for it, evens out the land around it, and brings the roads you want to it.

1. Build the monument on any map, select everything in it, and save it as a prefab. Tick **With the land around it** to keep the shape and paint of the ground too.
2. In **Rules and monuments**, pick it under **Add one of your prefabs**.
3. Pick which monuments it is placed like, and how many you want. With **In place of**, it stands where one of the game's monuments would have been. Roads, rails and power lines can come in from each side.
4. **Height** puts it above the land, or below it with a minus: 50 floats, -30 is underground. The land and the roads stay where they are.

### Bring prefabs and monuments from RustEdit

Under **Prefabs**, **Your own**, choose **Import**, or drop the ZIP file there that a monument came in. This works for both kinds of RustEdit:

- `.prefab` files. Choose them together with the files of the same name next to them, like `.heights` and `.splat0`, as those are the land around it. Lists of loot and shops are in files of their own, `.lprof` and `.vprof`.
- `.asset` files of RustEdit 2, which have everything in them.

Objects, land, wires, loot and shops come along, and the editor tells you if something didn't. Prefabs that their maker locked stay closed.

To bring in only a list of loot or a shop, use **Import** under **Logic**, in **Loot** or **Shops**.

### Use Rust's own generator

The [app for Windows](#use-it-without-internet) can also let Rust make the map. Pick a branch of Rust under **Made by**. Without changes to the rules, you get the map a server on that branch makes from the same size and seed. You see the island grow while Rust works on it, which takes about a minute.

This uses the same server as **Test in game**. The first time, the app downloads it: about 3 GB, and 9 GB on the disk for each branch.

### Compare two maps

**Compare two maps** at the start shows what is different between two map files: the land, the monuments that moved, are missing or are new, and how many there are of each object. In the app for Windows you can also pick two branches of Rust. It makes the same size and seed on both, so you see what an update changes.

## Edit prefabs and monuments

Open one of your own prefabs by itself to change it: select it on the map and pick **Edit prefab**, or use the pencil beside it under **Prefabs**, **Your own**. It stands on a small island with its land and nothing else. Move, add and delete things, shape and paint the land, or wire it up, and press **Save** (Ctrl S). **Back to the map** takes you back to where you were.

- The ones on your map change too, in one step you can undo. What you moved, added or deleted in one of them on the map stays the way you left it.
- Click the name at the top to change it, and to pick whether the land around it comes along and how far. The white circle on the ground shows where its land ends.
- Ctrl Shift S saves it as a new prefab. The first one and those on your map stay as they are.

Rust's own monuments can't be changed, so select one and pick **Edit a copy**. Rust's folder has to be open for that. Once you save it, it is one of your own prefabs and takes the place of the monument on your map, unless you switch that off. Its guards don't come along, and its puzzles aren't wired. The panel says what else is missing.

A prefab that was saved with its land brings it along when you move or turn it on the map, like the game's monuments do. **Bring its land along** switches that off.

To find them again, look in the **Hierarchy** (H). What you put on the map is at the top, apart from what the map came with: monuments with a name of your own, your prefabs, and everything else you placed. Click a line to go there.

## Build bases

**Build** (A) works like the building plan and the hammer in the game. It needs Rust's folder open.

1. Right click the map to open the round menu, and click a block. While you walk around (G), hold the right button instead. A click takes the block, and letting go changes nothing.
2. Press Q and E to go through all materials and skins. R turns the block.
3. Click to put it down. The preview is blue where the block fits, and red where the game wouldn't let you, with the reason beside it. Shift and the wheel raise or lower the first foundation.

**Hammer** changes blocks that are there: click one to give it the material you picked, or right click it to turn it or take it away.

While you walk around, press 1 for the building plan and 2 for the hammer, or turn the mouse wheel.

**Upkeep per day** shows what a tool cupboard asks for to keep the base you select, or the one you built on last. It goes by the game's own rules, for up to four players.

### Use bases from CopyPaste and Rust

- **Load a copied base** opens a `.json` file of the CopyPaste plugin, or a `.data` file of Rust's own copypaste commands. It becomes one of your own prefabs, ready to be placed, with its doors, codes and wires.
- **Save for CopyPaste** writes the base you select as such a file. Put it into `carbon/data/copypaste` on your server and type `/paste` with its name.
- **New base by itself** opens an empty island to build on. What you save there is one of your own prefabs too.

A map can't hold what is in boxes. From a CopyPaste file it is kept for saving the base again, from a file of Rust it isn't. Pictures on signs aren't in Rust's files either. The materials of blocks on a map need Carbon's edge build for now. On other servers these blocks are twigs.

## Edit a map with others

1. Open your map and pick **Share** at the top.
2. Pick **Make an invite link** and send the link to up to eight people.
3. Keep the page open. The others are connected to your computer, and the link works until you stop sharing.

You see each other as players on the map, where each of you is looking from or walking, with your names above. Press **Sign in with Steam** in **Share** to go by your Steam name and look the way you do in the game. [What it's used for](/steam). The others need Rust's folder open to see it, and see a plain figure without it. Pick a name in the list to go there.

Write to everyone under **Chat** in the same panel. While it is closed, **Share** at the top shows how many new messages there are. Messages aren't kept: people who join later don't see the earlier ones, and they are gone once you stop sharing or leave.

Everyone can change everything, and Ctrl Z only takes back what you did yourself. When two people change the same thing at once, the last change stays. If the connection ends, everyone keeps a copy of the map.

The map goes directly from your computer to theirs, so the people you share with can see your IP address, and you theirs. A small relay run by Carbon helps the computers find each other and never sees the map. To learn its own address, your browser asks a public server of Cloudflare or Google. Some company and mobile networks don't allow direct connections. Joining doesn't work there.

## Pin notes to the map

Open **Notes** on the left, or press Q, and click a place to pin a note there: what is still to do, why something stands where it does, or a question for somebody else. Give it a title, a text and a color. A right click on the map has **Pin a note here** too.

The pins are small so they don’t cover the map. Point at one to read it, click it to change it, and drag it to move it. The list in the panel, the search (Ctrl K) and the **Hierarchy** take you to each of them, and they show on the whole map (M). Shift Q hides them. They are never in the pictures and videos of **Showcase**.

Notes are saved in the map file, and everyone who edits the map with you sees them. The game doesn't show them to players, but anyone who has the file can read them in the editor. Delete what shouldn't get out before you put the map on a server.

## Make pictures and a video for a store page

Open **Showcase** on the left, or press Y. The bright frame is what the picture will show. Your shots and scenes are in the strip along the bottom, and the settings are at the right. Everything is saved in the map file, so it is there again when you or somebody else opens it. Servers ignore it.

**Pictures**

1. Move the camera until the frame shows what you want, and press **Keep this view**. Do that for every picture you want.
2. Click a shot to go back to it and change it. If you move the camera away from it, the panel offers **Set to this view** and **Go back**.
3. Press **Make the picture**, look at the result and press **Download**. With several, **Download all** puts all of them into your Downloads folder at once. The arrow next to the button makes only the shots you picked, or those of one folder.

**Video**

1. Press **Video** in the strip. Look at what the scene is about, press **New scene** and pick a move, such as **Fly in** or **Go around**. For your own, pick **My own move**, go to the next view and add it with **+**. The camera goes through all keyframes in one smooth move.
2. Add more scenes the same way, and drag them into the order they should play in. The box on a scene leaves it out of the video, and it stays in the map.
3. Watch it with **Play all**. Then press **Make the video**. You get one MP4 file without sound, with a cut or a fade between the scenes. The arrow next to the button makes a video of one folder.

**Folders**

Press **New folder** to sort your shots, such as one folder for the store page and one for your Discord. Pictures and video each have their own folders. Drag shots into a folder, or pick several with Ctrl or Shift and click, and move them together. Drag a folder by its name to put it somewhere else, click the name to fold it, and double click it to rename it. Deleting a folder keeps its shots, unless you pick **Delete it with its shots**. Scenes in no folder play first, then folder by folder.

A right click on a shot, a scene or a folder shows everything you can do with it.

**Settings of one shot or scene**

The first tab, **This shot** or **This scene**, has everything that is saved with the one you picked: its name and folder, the field of view and the **tilt**, the time of day, the weather, its look and its watermark. Changes there are saved right away and leave the others alone. A scene also has its keyframes and its length there. With nothing picked, the tab says **New shot**, and what you set goes into the next one.

**Pause wind and motion** makes trees, water, clouds, fire and smoke stand still. Slide **Moment** to pick how they look, over 30 seconds.

**Settings for all**

**For all** has the look, the watermark and the outro that all shots and scenes share. To give one of them its own look or watermark, pick it and press **Its own** in its tab. **Same as all** takes that back, and **Use for all** gives it to all of them.

- **Look:** how much **vignette**, **motion blur** and **depth of field** there is, down to 0% for none. Depth of field keeps what is in the middle of the frame sharp, or a distance you set. **Near blur** is for what is closer than that and **Far blur** for what is behind it. It shows around things close to the camera, and fades out in wide views, which would look like miniatures with it. **Show what is sharp** colors what is too close in blue and too far in orange, draws a green line where it is sharpest and says how many metres away that is. The colors are never in your pictures and videos. Motion blur is only in videos.
- **Watermark:** your name or logo in a corner of the pictures and the video.
- **Outro:** comes at the end of the video, with a title, a line of text and your logo.

Your next map starts with the same watermark and outro.

**Vertical videos**

For TikTok, YouTube Shorts and Instagram Reels, set **Shape** to **Vertical** under **File**. The same scenes work in every shape, so you can make the wide video, switch, and make the vertical one too.

- Look through the scenes again after switching. A vertical picture shows much less to the sides: go farther away, or raise the field of view, and press **Set to this view**.
- Tall things fill it best, such as monuments, cliffs and towers. **Go around** and **Rise** suit it better than **Pan**.
- Keep what matters inside the dashed line. The apps cover the rest with names, captions and buttons. The watermark and the outro keep clear of it by themselves. Paid ads can cover more, up to the lower third.
- Keep it short, with scenes of 2 to 4 seconds, and begin with the best one.

**File**

**File** has the size, up to 4K, and PNG or JPG for pictures, or the shape, the size and the frame rate for the video.

**Quality** is about your computer, not the map. **High** uses the finest models of the game, also far away, with textures as sharp as they show, and a lot of memory. **Low** is for computers with little of it. Trees far away are real models in all of them. If not everything fits into the memory, things far away get a little simpler. In each of them, everything a scene shows is loaded before its first frame, so nothing pops in. Deep in tunnels and bunkers the world above is left out, as nobody can see it, so those are ready much sooner. A video takes longer to make than it plays. Open Rust's folder first, or the pictures only show the land and plain shapes.

## Show Steam skins

Select one thing you placed, such as a box or a door, and type the number of a Steam skin into **Skin ID**. The map then shows that skin.

In the app for Windows, press **Browse** beside the number to choose from the skins on Steam's Workshop. The app finds the skins Steam already has on your computer, and downloads the others. The first download also gets SteamCMD, Steam's own download tool, which takes 180 MB. You don't have to sign in.

Skins that were accepted into the game are in Rust's own files, so they always show. In the browser, others only show if Steam already has them on your computer. Press **Choose folder** below the number once and pick `steamapps\workshop\content\252490`, in the folder Steam installs Rust to.

### Skins in shops

What a vending machine sells can have a skin too. Under **For sale**, each item has two fields:

- **Skin** is the skin ID of what it sells. Blueprints have none.
- **for skin** is the skin ID of what players pay with. With one, the machine only takes items with that skin. Leave it empty to take any.

A shop can sell the same item with a skin and without, each for its own price. This needs Carbon's edge build for now.

## Put pictures on signs

Signs and picture frames can have your own pictures on them when the server starts, such as rules, shop names or directions.

1. Place a sign or a frame and select it. Select several to give all of them the same picture.
2. Under **Picture**, click the empty field and choose a file, or drop one on it. PNG, JPG and WebP work.
3. Pick how it fits: **Fill** covers the sign and cuts off what sticks out, **Whole** shows all of the picture, and **Stretch** pulls it into the shape of the sign.

You see it on the map right away. Neon signs that go through several pictures have a number for each of them.

The pictures are saved in the map file, in the size the game has for each sign, so nothing has to be uploaded anywhere else. The same picture on many signs of one size is only in there once. Turn on **Locked** if players shouldn't paint over it.

This needs a Carbon server. [Custom maps](/owners/custom-maps#what-carbon-adds) says which builds of Carbon have it.

## Let an AI work on your map

In the [app for Windows](#use-it-without-internet), an AI program on your computer can work on the map you have open, such as Claude Code or another one that connects to MCP servers. It shapes and paints the land, draws roads, rivers and train tracks, finds and places prefabs, wires up doors and lights, fills crates and shops, and takes pictures to see how it came out.

1. Open a map, then **Menu**, **AI**, and turn on **Let an AI work on this map**.
2. For Claude Code, press **Copy the command**, paste it into a terminal and press Enter. You only do this once. Other programs take what **Copy the settings** gives you.
3. Start the AI program and ask for something, like "Put a snowy mountain in the north, with a forest at its foot, and show me".

You can go on working while it does. Each of its steps can be undone with Ctrl Z like your own, and it can't undo yours. When you ask it to save, it writes a copy into the folder `Carbon Suite` in your documents, unless you tell it to save into your file.

It needs Rust's folder open to place prefabs and wire them up. Wires, loot, shops and patrols only work on a server with Carbon.

Only programs on this computer that have the key can connect, and the copied texts contain that key. **Make a new key** locks out everything that had the old one.

Scripts can do the same without an AI. **Copy the path** gives you a small program that does one command at a time:

```powershell
& "C:\path\to\map-ai.cmd" help
& "C:\path\to\map-ai.cmd" sculpt_land mode=raise points=[[0,0]] radius=80 by=20
```

## Use it without internet

The editor is also in [Carbon Suite](/tools/#carbon-suite), the app for Windows with all tools of this site. There it works without internet, remembers Rust's folder even in Program Files, and can test a map in the game.

If you have the older Carbon Map Editor app, it gets no more updates. Close it and open Carbon Suite: it takes your maps and settings along the first time.

<noscript>

The editor runs in your browser and needs JavaScript.

</noscript>

</div>

<style scoped>
.intro {
  max-width: 46rem;
  margin: 0 auto;
  padding: 56px 24px;
}
</style>
