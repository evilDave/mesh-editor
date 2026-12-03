# Mesh editor issues

Open issues, listed in the order we plan to work on them. Each one is fixed and committed on its own, then moved to
[archived-issues.md](archived-issues.md) with its commit hash. How to pick up, describe and close an issue is in
[../CLAUDE.md](../CLAUDE.md).

IDs are permanent, so the order can change without renumbering.

## Order

- [ ] **ME-24** Know the bed's real size, separate from the travel limits
- [ ] **ME-11** Record undo steps through one helper
- [ ] **ME-12** Split App.tsx into hooks and components
- [ ] **ME-13** Simplify the 2D overlay conditions
- [ ] **ME-14** Only build the grids the current view needs
- [ ] **ME-15** Make `useDisposable` safe when effects re-run
- [ ] **ME-16** Keep brush strokes cheap on large meshes
- [ ] **ME-17** Use the browser's locale for timestamps
- [ ] **ME-18** Undo shortcut fires inside selects and editable text
- [ ] **ME-19** Say in the UI that undo history is not kept across reloads
- [ ] **ME-20** Write a README
- [ ] **ME-04** Test interpolation against Klipper's own output
- [ ] **ME-06** Follow `[include ...]` in config files
- [ ] **ME-08** Download printer.cfg with the edited mesh written in

Why this order: the bed size (ME-24) comes first because the test-print overlay showed the bed is drawn too wide, and it
touches App.tsx. Restructuring App.tsx waits until the features that touch it are in. The README goes near the end so it
describes the finished state. The interpolation tests (ME-04) were moved to the end because they need Klipper's
`bed_mesh.py`, which this repo doesn't contain. Following includes (ME-06) was moved to the end because it only matters
once configs are loaded straight from a Klipper instance, which the app doesn't do yet. Downloading printer.cfg with the
edited mesh written in (ME-08) was moved to the end for now.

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

### ME-11 Record undo steps through one helper

`setHistories((p) => ({ ...p, [id]: recordEdit(p[id] ?? EMPTY_HISTORY, snapshotOf(target)) }))` is repeated in
`dab`, `expandShown`, `recordSettingsEdit`, `clearShownEdits` and `revertShownToMeasured` in
[src/App.tsx](../src/App.tsx).

**Fix:** use a single `pushUndo(target)` helper. Consider a reducer so that an undo step and the change it records
are applied together.

### ME-12 Split App.tsx into hooks and components

App.tsx is about 920 lines and holds file loading, comparison and averaging, editable meshes, undo, tilt and extend
handling, and the layout.

**Fix:** pull out `useEditableMeshes()` (state, persistence, undo, brush dabs, and the tilt, extend and clear
handlers) and `useComparison()` (roles, multi, averaging, and the grids and stats derived from them). Make the
hover readout and the compare keys into their own components. Behaviour must not change.

### ME-13 Simplify the 2D overlay conditions

The 2D `Heatmap2D` props check `showDiffMap || showAverageMap ? null : …` six times.

**Fix:** derive one overlay mode (or one bundle of edit props) and pass that down.

### ME-14 Only build the grids the current view needs

`useMeshGrids` always builds the interpolated grid, even when only probe points are shown, and it rebuilds it on
every brush frame for the mesh being edited.

**Fix:** build each grid only when the view uses it.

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

The Ctrl/Cmd+Z handler in App.tsx skips text and number inputs but not `<select>`, other text-like inputs or
`contenteditable` elements.

**Fix:** skip any editable target.

### ME-19 Say in the UI that undo history is not kept across reloads

Edits persist but undo history does not, which can surprise users.

**Fix:** add a short hint near the undo buttons. Or decide that it isn't needed and archive this issue as
won't-fix.

### ME-20 Write a README

Cover CLI usage, the dev workflow (`npm run dev`, `MESH_EDITOR_CFG`), the editing steps (tilt, extend, modify),
where edits are stored, and how to get a mesh back onto the printer.

### ME-24 Know the bed's real size, separate from the travel limits

The bed is taken from `[stepper_x]`/`[stepper_y]` `position_min`/`position_max`, which are how far the toolhead can
travel, not where the plate is. On the sample printer that is X 0–248, but the plate is 232 wide, so the outline, the
bed overlay, the tilt presets and Extend's "expand to the bed" all use a bed that is too wide. Klipper has no setting
for the plate, and an unknown section in printer.cfg stops Klipper starting, so it can't go in the config. Slicers do
record it: OrcaSlicer and PrusaSlicer write `; printable_area = 0x0,232x0,232x228,0x228` (or `bed_shape`) at the end of
the G-code.

**Fix:**

- Keep the travel limits for what depends on travel (the probe reachable area), and add a separate bed rectangle for
  the outline, bed overlay, tilt and expansion.
- Let the user set the bed (X/Y min and max) in the app, saved in browser storage per printer. Until it is set, use
  the travel limits as now, and say next to the setting that loading a test print's G-code can fill it in.
- When a loaded test print's G-code has a `printable_area` or `bed_shape` that differs from the bed in use, show a
  message offering to use it, and remember the choice for later.
- Keep the loaded test print in browser storage so it survives a reload (ME-23 kept it in memory only). Simplify its
  paths first, dropping points that barely change the line, so it stays small; and cope with storage failing as
  ME-10 does for editable meshes.
