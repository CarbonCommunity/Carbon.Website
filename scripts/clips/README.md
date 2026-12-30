# Clips of the Map Editor

"What you can do here" on the start screen shows a clip of the real editor for each feature, with its steps next to it. The Tutorials window of the editor and the page `/tools/map-editor/tutorials` show the same ones. These scripts record them.

```bash
npm run clips:check            # which clips are old, and what changed
npm run clips                  # records the old ones again
npm run clips -- shape paint   # records these
```

It needs Windows with a graphics card, Edge or Chrome, `ffmpeg`, and Rust installed. It finds Rust through Steam, or set `RUST` to its folder. It builds the site, starts it together with the relay, and closes both at the end. With `EDITOR_URL` it uses an editor that runs already, and the relay has to run on port 8787 then.

| File | What |
| --- | --- |
| `scenes.mjs` | What happens in each clip, its steps, and which files of the editor it shows |
| `check.mjs` | Compares those files and the shared styles with what they were when the clip was recorded |
| `record.mjs` | Opens the editor, makes the same map every time and plays the scenes |
| `browser.mjs` | Real mouse and key events in a browser without a window |
| `film.mjs` | Gets closer to where something happens, makes the rest dark, draws the pointer and writes the video |
| `made-from.json` | What the clips were made from. Written by `record.mjs`. |
| `monument.json` | The monument in the clip about your own monuments, as an exported prefab |

The videos go to `site/public/map-editor`, and the steps with their times to `app/tools/map-editor/ui/feature-clips.ts`.

After a change to the editor:

1. Run `npm run clips:check`. It only compares files, so it also names clips that would look the same again.
2. Leave those. A clip is only recorded again when a change is more than a detail and can be seen in it.
3. If a clip shows something that works differently now, change its scene and steps in `scenes.mjs`. If a tool does more or less than before, also change what `features.ts` says.
4. Record those clips with `npm run clips -- shape paint` and look at the videos.
