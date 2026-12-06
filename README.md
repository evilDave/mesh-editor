# Mesh editor

A web app for viewing, comparing and editing Klipper bed meshes. It reads the `[bed_mesh <name>]` profiles that
`SAVE_CONFIG` writes to the end of printer.cfg, and shows them in 3D or as a 2D heat map. You can compare two
meshes, average several, and edit a copy of a mesh: tilt it, extend it to the bed edges and adjust it by hand. The
result is a `[bed_mesh]` block to paste back into printer.cfg.

Everything runs in the browser. Config files are never uploaded anywhere.

## Trying it online

The latest version is at **https://evildave.github.io/mesh-editor/**. Open your printer.cfg with **Open file…** or
drop it onto the Meshes panel. [samples/printer.cfg](samples/printer.cfg) has a few meshes to try if you don't have
one to hand.

## Running it locally

Running it locally lets it load your config files on start and pick up a new `SAVE_CONFIG` on reload. You need Node.js 20.19 or later (22.12 or later on Node 22). From this directory:

```sh
npm install
npm run build
node bin/mesh-editor.js ~/printer_data/config/printer.cfg
```

This starts a small local server and opens the app in your browser. You can give it several files, or folders:

```text
Usage: mesh-editor [options] [printer.cfg | folder ...]

Options:
  -p, --port <port>  Port to listen on (default 5317, increments if busy)
      --no-open      Do not open a browser
  -h, --help         Show this help
```

A folder loads every `.cfg` file directly inside it. Files are read again each time you reload the page, so a new
`SAVE_CONFIG` shows up without restarting the server. With no files or folders, nothing is preloaded, as online.

You can also drop config files onto the Meshes panel, or use **Open file…**. A file opened this way is read once;
open it again to pick up changes. It is kept in the browser and opened again on your next visit, until you remove it
with its × button or **Clear files**. Opening a file that is already open, unchanged, does nothing.

`[include ...]` lines are not followed yet. If your bed size, probe or homing settings are in an included file, also
load that file: the app looks for each setting in the mesh's own file first, then in the other loaded files.

## Looking at meshes

Each loaded file lists its meshes. Click one to show it. The info panel below gives its probed heights, the mesh
settings, and the machine details it was matched with (bed, probe offsets, home position).

- **3D / 2D** switches between the surface and a top-down heat map. In 3D, drag to orbit, right-drag to pan, and
  scroll or middle-drag to zoom. Click the view cube to look from a side or corner, and its house button to go back
  to the starting view.
- **Display** chooses whether the surface follows the interpolated mesh or just the probed points, the Z
  exaggeration, where the flat reference plane sits, and overlays such as probe points, the mesh area and the area
  the probe can reach.
- **Bed:** Klipper only knows how far the toolhead travels, not how big the bed is, so the bed starts as the travel
  limits from `[stepper_x]` and `[stepper_y]`. Use **Set bed…** in the info panel to give its real size.
- **Test print** shows the first layer of a sliced G-code file on the mesh, to see where a print sits on the bed.

## Comparing and averaging

The **Difference / Average** switch at the top of the Meshes panel picks how meshes are compared.

- **Difference:** mark one mesh **A** and another **B** to see B − A. If their grids differ, B is interpolated onto
  A's grid over the area both cover.
- **Average:** use **+** to add meshes to an average. Where only some meshes reach a point, the average uses just
  those. The info panel also shows how the most recently added mesh differs from the average of the others, which
  helps to spot a mesh that has drifted.

**Clear** deselects everything.

## Editing a mesh

Meshes loaded from config files are never changed. To edit one, show it on its own and click **Make editable**
(**Duplicate** for a mesh that is already editable, **Make average editable** for an average). The copy appears
under **Editable meshes**, where you can rename it, export it as JSON, or import one exported earlier.

The editing steps apply in this order:

1. **Tilt** rotates the whole mesh about a line on the bed. Drag the ends of the yellow line to place it, and the
   handle at the far edge to set the amount. In 3D, hold Shift to draw a new line, since a plain drag orbits.
2. **Extend:** **Expand mesh** adds points out to the bed edges at the measured spacing, for a mesh that couldn't
   be probed right to the edges. Choose how the added points continue the measured surface, and use **Revert to
   measured** to take them off again.
3. **Modify** is a brush for adjusting the surface by hand. Hold the left button to push the mesh down and the
   right button to pull it up; Ctrl (⌘ on macOS) swaps them. Size, strength and falloff are adjustable, and
   **Clear edits** puts points back.

Tilting and brushing work on the mesh shown on its own, not while comparing. Each step's panel explains more when
you hover over its hints.

**Undo** and **Redo** (Ctrl/⌘+Z and Ctrl/⌘+Shift+Z) cover all three steps. The undo history is cleared when the page
is reloaded; the edits themselves are kept.

## Where edits are stored

Editable meshes and bed sizes are kept in the browser's `localStorage`, and opened files and the test print in its
IndexedDB. They
belong to that browser and that address: another browser, a private window, or the app served on a different port
starts empty, and so does the online version: edits made there are not seen by a local copy, nor the other way
round. Clearing the site's data deletes them, so use **Export** to keep a copy of a mesh you care about.

## Putting a mesh back on the printer

1. Show the editable mesh on its own and click **Data table**.
2. Click **Copy** to copy the `[bed_mesh <name>]` section. (Copying needs the page to be served from localhost or
   over HTTPS.)
3. In printer.cfg, paste it into the `#*# <---------------------- SAVE_CONFIG ---------------------->` block at the
   end of the file, replacing any section with the same name.
4. Restart Klipper (`FIRMWARE_RESTART`), then load the mesh with `BED_MESH_PROFILE LOAD=<name>`.

Klipper reads the SAVE_CONFIG block only at startup and rebuilds it from memory on the next `SAVE_CONFIG`. If you
edit the file while Klipper is running, restart before anything runs `SAVE_CONFIG`, or the paste is lost.

## Development

```sh
npm run dev           # Vite dev server at http://localhost:5173
npm run lint
npm run format:check  # npm run format fixes it
npm run typecheck
npm test
npm run build
```

`npm run dev` and `npm start` (the built app, through the CLI server) preload nothing, like the online version: open
or drop files in the app. To preload configs into the dev server anyway, set `MESH_EDITOR_CFG` to files or folders,
separated by `:` (`;` on Windows):

```sh
MESH_EDITOR_CFG=$HOME/printer_data/config:other/printer.cfg npx vite
```

Every push to `main` is built, checked and published to GitHub Pages by
[.github/workflows/pages.yml](.github/workflows/pages.yml). The build uses relative asset paths, so the same `dist/`
works at the CLI server's root and under `/mesh-editor/`.

The code is in `src/` (React, three.js through @react-three/fiber) and the CLI server is in `bin/` and `server/`.
Notes for working on it, including the issue workflow, are in [CLAUDE.md](CLAUDE.md), and open issues are in
[dev/issues.md](dev/issues.md).

## License

GNU GPLv3, the same as Klipper: see [LICENSE](LICENSE). Mesh interpolation in
[src/lib/interpolate.ts](src/lib/interpolate.ts) is ported from Klipper's `klippy/extras/bed_mesh.py`.
