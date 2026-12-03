# Mesh editor issues

Open issues, listed in the order we plan to work on them. Each one is fixed and committed on its own, then moved to
[archived-issues.md](archived-issues.md) with its commit hash. How to pick up, describe and close an issue is in
[../CLAUDE.md](../CLAUDE.md).

IDs are permanent, so the order can change without renumbering.

## Order

- [ ] **ME-28** Ghost surfaces z-fight with the surface they nearly match
- [ ] **ME-15** Make `useDisposable` safe when effects re-run
- [ ] **ME-16** Keep brush strokes cheap on large meshes
- [ ] **ME-17** Use the browser's locale for timestamps
- [ ] **ME-18** Undo shortcut fires inside selects and editable text
- [ ] **ME-19** Say in the UI that undo history is not kept across reloads
- [ ] **ME-20** Write a README
- [ ] **ME-26** Replace browser alerts and confirms with a reusable dialog
- [ ] **ME-27** Zoom towards the mouse cursor with the scroll wheel
- [ ] **ME-04** Test interpolation against Klipper's own output
- [ ] **ME-06** Follow `[include ...]` in config files
- [ ] **ME-08** Download printer.cfg with the edited mesh written in

Why this order: the README goes near the end so it describes the finished state. The interpolation tests (ME-04) were
moved to the end because they need Klipper's `bed_mesh.py`, which this repo doesn't contain. Following includes (ME-06)
was moved to the end because it only matters once configs are loaded straight from a Klipper instance, which the app
doesn't do yet. Downloading printer.cfg with the edited mesh written in (ME-08) was moved to the end for now.

## Details

### ME-04 Test interpolation against Klipper's own output

[src/lib/interpolate.ts](../src/lib/interpolate.ts) is a port of `ZMesh` from `klippy/extras/bed_mesh.py`, and it
produces what the user sees, but it has no tests. `meshStats.ts` and `library.ts` (`resolveMachine`,
`probeReachableArea`, `homeProbePoint`) have no tests either.

**Fix:** generate fixtures by running the real `bed_mesh.py` sampling (lagrange and bicubic, several pps values, a
mesh with fewer than 4 points falling back to lagrange), check them in, and compare to within 1e-9. Add unit tests
for the untested library functions.

### ME-06 Follow `[include ...]` in config files

Many setups keep `[stepper_x]`, `[probe]` and `[safe_z_home]` in included files. We ignore includes, so bed, probe
and home are missing, and the app quietly uses another file or the mesh bounds.

**Fix:** have the CLI and dev servers resolve includes relative to the including file, with globs, as Klipper does,
and send the merged text. For files dropped into the browser, warn when there are includes that could not be read.

### ME-08 Download printer.cfg with the edited mesh written in

At the moment the user copies the `[bed_mesh]` block from the data table and pastes it into the SAVE_CONFIG block
by hand.

**Fix:** offer a download of the source printer.cfg with the `#*# [bed_mesh <name>]` section replaced or added. Keep
everything else byte for byte, and create the SAVE_CONFIG block if the file has none. Write it as a pure function
with tests.

### ME-15 Make `useDisposable` safe when effects re-run

`useDisposable` in [src/components/MeshScene.tsx](../src/components/MeshScene.tsx) creates the object in `useMemo`
and disposes it in an effect. Under StrictMode, or when React drops a memo, the effect's cleanup can dispose an
object that is still being rendered. three.js re-uploads it, so this is hidden today.

**Fix:** tie creation and disposal to the same lifecycle, so a disposed object is never handed out.

### ME-16 Keep brush strokes cheap on large meshes

Every frame of a stroke updates React state. That re-renders App, builds new surface and grid-line geometries,
and recomputes stats and interpolation. This is fine at current mesh sizes.

**Fix (only if strokes feel slow on large expanded meshes):** update the vertex attributes in place during a
stroke, and commit to state less often or when the stroke ends. Measure before and after.

### ME-17 Use the browser's locale for timestamps

`formatTimestamp` in [src/lib/library.ts](../src/lib/library.ts) hard-codes `'en-AU'`.

**Fix:** pass `undefined` so the browser's locale is used.

### ME-18 Undo shortcut fires inside selects and editable text

The Ctrl/Cmd+Z handler in [src/hooks/useUndoShortcut.ts](../src/hooks/useUndoShortcut.ts) skips text and number
inputs but not `<select>`, other text-like inputs or `contenteditable` elements.

**Fix:** skip any editable target.

### ME-19 Say in the UI that undo history is not kept across reloads

Edits persist but undo history does not, which can surprise users.

**Fix:** add a short hint near the undo buttons. Or decide that it isn't needed and archive this issue as
won't-fix.

### ME-20 Write a README

Cover CLI usage, the dev workflow (`npm run dev`, `MESH_EDITOR_CFG`), the editing steps (tilt, extend, modify),
where edits are stored, and how to get a mesh back onto the printer.

### ME-26 Replace browser alerts and confirms with a reusable dialog

The app should never use `window.alert`, `window.confirm` or `window.prompt`. They block the page, can't be styled,
and look different in every browser. Today the only one is the `window.confirm` before deleting an editable mesh in
[src/components/EditableMeshes.tsx](../src/components/EditableMeshes.tsx).

**Fix:** add one dialog component that any part of the app can use for messages and confirmations (title, message,
buttons, Escape and Enter, focus kept inside while open), styled like the data table dialog. Replace the delete
confirmation with it, and turn on ESLint's `no-alert` rule so none come back. Update the browser-testing notes in
[../CLAUDE.md](../CLAUDE.md), which say to accept `window.confirm` dialogs.

### ME-27 Zoom towards the mouse cursor with the scroll wheel

In 3D, the scroll wheel zooms towards the orbit target (the mesh's centre, or wherever it was panned), not towards
what is under the mouse. To look closely at one corner you have to zoom, then pan, then zoom again. The 2D view has
no zoom at all.

**Fix:** zoom into and out from the point under the cursor, so that point stays under the mouse while the rest of
the view scales around it. In 3D, try `zoomToCursor` on the `OrbitControls` in
[src/components/MeshScene.tsx](../src/components/MeshScene.tsx) first, and check that it works with damping, the
view cube's camera moves and the reset view. Whether the 2D view should get wheel zoom too is for the user to decide
when picking this up.

### ME-28 Ghost surfaces z-fight with the surface they nearly match

In edit mode the original mesh is drawn as a translucent ghost over the mesh being edited (`originalGhost` in
[src/App.tsx](../src/App.tsx), drawn by the tinted branch of `Surface` in
[src/components/MeshScene.tsx](../src/components/MeshScene.tsx)). Where the two surfaces differ only slightly, such as
the fringe of a brush stroke or a mesh with a small tilt, the ghost passes or fails the depth test pixel by pixel. That
shows as jagged pale patches that flash while the camera moves or settles. The ghost's grid lines sit at the same lift
as the surface's. The A/B comparison ghosts use the same branch, so they may z-fight where A and B nearly match.

**Fix:** give the tinted surface's material a polygon offset (`polygonOffset` with positive factor and units) so it
sits just behind a coincident surface and only shows where it is really above it. Check the grid lines too, and that
the ghosts still read correctly in the A/B comparison and the tilt view.
