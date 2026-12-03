# Mesh editor issues

Open issues, listed in the order we plan to work on them. Each one is fixed and committed on its own.
When an issue is done, tick it here, then move it to [archived-issues.md](archived-issues.md) with its commit hash.

IDs are permanent, so the order can change without renumbering.

## Order

- [ ] **ME-01** CLI server crashes on a malformed URL
- [ ] **ME-02** `--port` is not validated
- [ ] **ME-03** Add ESLint (with react-hooks) and Prettier
- [ ] **ME-04** Test interpolation against Klipper's own output
- [ ] **ME-05** Honour `[bed_mesh] zero_reference_position`
- [ ] **ME-06** Follow `[include ...]` in config files
- [ ] **ME-07** Recognise more probe sections
- [ ] **ME-08** Download printer.cfg with the edited mesh written in
- [ ] **ME-09** Export and import editable meshes as JSON
- [ ] **ME-10** Tell the user when saving to browser storage fails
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

Why this order: the two server bugs are one-line fixes. Lint and formatting go in before the larger changes so
those diffs stay readable. Interpolation tests come before the Klipper accuracy work, so any change there is checked
against Klipper. Exporting printer.cfg (ME-08) removes the riskiest manual step for users. Restructuring App.tsx
waits until the features that touch it are in. The README goes last so it describes the finished state.

## Details

### ME-01 CLI server crashes on a malformed URL

`serveStatic` in [bin/mesh-editor.js](../bin/mesh-editor.js) calls `decodeURIComponent` inside an async function,
and the caller never catches the rejection. A request such as `GET /%` throws a `URIError`, and Node ends the
process on the unhandled rejection.

**Fix:** catch the decode error and answer 400, and add `.catch()` where `serveStatic(...)` is called.

### ME-02 `--port` is not validated

`-p abc` becomes `NaN`, and Node's resulting error is confusing.

**Fix:** require an integer from 1 to 65535, and print the usage text otherwise.

### ME-03 Add ESLint (with react-hooks) and Prettier

There is no lint or formatting setup, and formatting is inconsistent in places (`() => { }`). The hand-managed
"latest" refs (`latest`, `stepEditRef`, `rolesRef`) are what `react-hooks/exhaustive-deps` exists to check.

**Fix:** add the configs and `lint`/`format` scripts, and apply the formatting in one commit with no other changes.

### ME-04 Test interpolation against Klipper's own output

[src/lib/interpolate.ts](../src/lib/interpolate.ts) is a port of `ZMesh` from `klippy/extras/bed_mesh.py`, and it
produces what the user sees, but it has no tests. `meshStats.ts` and `library.ts` (`resolveMachine`,
`probeReachableArea`, `homeProbePoint`) have no tests either.

**Fix:** generate fixtures by running the real `bed_mesh.py` sampling (lagrange and bicubic, several pps values, a
mesh with fewer than 4 points falling back to lagrange), check them in, and compare to within 1e-9. Add unit tests
for the untested library functions.

### ME-05 Honour `[bed_mesh] zero_reference_position`

When `zero_reference_position` is set, Klipper offsets the loaded mesh so that point sits at Z 0. We don't read it,
so the "flat at home" plane, the home marker and comparisons between meshes made with different references are all
wrong for printers that use it. (Older configs call it `relative_reference_index`.)

**Fix:** parse it, show it as part of the machine info, and use it as the reference point when it is present.

### ME-06 Follow `[include ...]` in config files

Many setups keep `[stepper_x]`, `[probe]` and `[safe_z_home]` in included files. We ignore includes, so bed, probe
and home are missing, and the app quietly uses another file or the mesh bounds.

**Fix:** have the CLI and dev servers resolve includes relative to the including file, with globs, as Klipper does,
and send the merged text. For files dropped into the browser, warn when there are includes that could not be read.

### ME-07 Recognise more probe sections

`PROBE_SECTIONS` in [src/lib/klipperConfig.ts](../src/lib/klipperConfig.ts) misses some common probes, such as
`dockable_probe` and eddy-current variants with other names.

**Fix:** extend the list, and add a test that uses a fixture for each.

### ME-08 Download printer.cfg with the edited mesh written in

At the moment the user copies the `[bed_mesh]` block from the data table and pastes it into the SAVE_CONFIG block
by hand.

**Fix:** offer a download of the source printer.cfg with the `#*# [bed_mesh <name>]` section replaced or added. Keep
everything else byte for byte, and create the SAVE_CONFIG block if the file has none. Write it as a pure function
with tests.

### ME-09 Export and import editable meshes as JSON

Editable meshes are only in `localStorage`, which belongs to one origin. Clearing site data, using another browser,
or the CLI moving to another port when 5317 is busy loses them.

**Fix:** export all or one editable mesh to a JSON file, and import one through the same path that loads storage
(`withTracking`), so older files still load.

### ME-10 Tell the user when saving to browser storage fails

`saveEditables` ignores the error when storage is full or unavailable, so the user thinks their edits are saved.

**Fix:** return success or failure, and show a notice that stays until a save works, pointing to the export.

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
