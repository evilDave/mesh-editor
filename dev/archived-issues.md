# Archived mesh editor issues

Issues from [issues.md](issues.md) that have been fixed, newest first, with the commit that fixed each. Issues closed
without a fix are in [discarded-issues.md](discarded-issues.md).

<!-- Format:
### ME-XX Title
Fixed in <commit>. One line on what was done.
-->

### ME-29 Zoom and pan the 2D view

Fixed in 8e2bcc5. The wheel zooms about the cursor up to 20×, the middle button always pans and the left and right
buttons pan when no tool uses them, and a home button in the 3D one's place returns to the fitted view. The view math
is in `lib/view2d.ts` with tests. Axis labels stay on the panel edges with finer steps when zoomed. The view is kept
when switching meshes and reset when switching to 3D.

### ME-27 Zoom towards the mouse cursor with the scroll wheel

Fixed in b3df658. Turned on `zoomToCursor` on the 3D `OrbitControls`, so the wheel and middle-button zoom keep the point
under the cursor in place. The orbit centre moves with the zoom. 2D zoom became ME-29.

### ME-26 Replace browser alerts and confirms with a reusable dialog

Fixed in 5ab7ad4. Added `Dialog` on the native `<dialog>` element, with `DialogProvider` and `useDialogs()` for
promise-based confirm and alert. The delete confirmation uses it, the data table dialog was moved onto it, and
`no-alert` is on. Enter presses the focused button, which is Delete in the delete confirmation.

### ME-20 Write a README

Fixed in d878e6f. Added README.md for printer owners, covering running the CLI, viewing, comparing and editing meshes,
where edits are stored and getting a mesh back onto the printer, with a short development section. No screenshots.

### ME-17 Use the browser's locale for timestamps

Fixed in 894e4d9. `formatTimestamp` passes `undefined` instead of `'en-AU'`, so dates follow the browser's locale.

### ME-28 Ghost surfaces z-fight with the surface they nearly match

Fixed in f247d2e. Ghost surfaces get a negative polygon offset, not the positive one the issue suggested, so they keep their
even tint where they match the surface and stay hidden where they are clearly below. WebGL doesn't offset lines, so the
ghost grid lines are unchanged; they looked fine with their existing lift.

### ME-15 Make `useDisposable` safe when effects re-run

Fixed in 8ec4dcc. When the effect re-runs for an object it already disposed, as StrictMode does in development, the hook
builds a new one, with the comment citing the React docs and facebook/react#34259. A disposed object can still be drawn
for one frame after a subtree mounts, in development only. A layout effect didn't avoid that, so the hook keeps
`useEffect`.

### ME-14 Only build the grids the current view needs

Fixed in 5f3513a. The interpolated grids for the shown, A, B and averaged meshes are built only in the "mesh" surface mode.
The issue's "only probe points shown" turned out to mean the "probed" surface mode. Making brush frames cheaper in
"mesh" mode is left to ME-16.

### ME-13 Simplify the 2D overlay conditions

Fixed in e0b7269. App.tsx derives one `overlay2d` value (kind, surface, probed grid, colour range) for the 2D diff or
average map, and the Heatmap2D props, legends and point key read from it instead of checking two flags each.

### ME-12 Split App.tsx into hooks and components

Fixed in a801bd0. Each concern has its own hook in `src/hooks` (files, selection, comparison, editable meshes, machine
and bed settings, test print, undo shortcut), and the edit steps, toolbar, compare keys and hover readout are their own
components. Editable-mesh actions take the bed as an argument and return new meshes' keys, which breaks the dependency
loop with the selection and machine.

### ME-11 Record undo steps through one helper

Fixed in 451bf5e. A `pushUndo(target)` helper in App.tsx replaces the five copies of the `setHistories` call. The reducer
the issue suggested was left for ME-12, which moves this state into its own hook.

### ME-25 Drop compatibility with old stored data

Fixed in cb43d44. `MachineInfo.home` and `zeroReference` are required, and editable meshes without current tracking or
machine data are skipped instead of repaired. The old shared easing distance is no longer carried over. Checks against
broken or hand-edited files stay.

### ME-24 Know the bed's real size, separate from the travel limits

Fixed in 68bf8f2. The machine has travel (the stepper limits, used for the probe reachable area) and a bed, which the
user sets under Machine and which is stored per travel limits. A test print's G-code with a different
`printable_area`/`bed_shape` offers its bed, and a declined one isn't offered again. The test print is simplified and
kept in IndexedDB across reloads.

### ME-23 Overlay a test print's first layer from G-code

Fixed in bcdef79. A Test print panel loads a G-code file and reads only its first layer, following Klipper's coordinate
and extrusion modes, arcs and G92. It is drawn as a mask over the shown mesh in 3D and 2D, and on the bed where it
reaches past the mesh, with a note on how much lies outside. Kept in memory only, as the user chose at the time.

### ME-10 Tell the user when saving to browser storage fails

Fixed in 5178f92. `saveEditables` returns whether it worked, and a notice pointing to Export stays up while there are
editable meshes and the last save failed.

### ME-09 Export and import editable meshes as JSON

Fixed in ce418b8. The selected editable mesh has an Export button, and the panel header has Import…. There is no
"export all", at the user's choice. Imports go through the same path as loading storage, get new ids and unique
names, and that path now skips meshes whose points don't match their counts.

### ME-07 Recognise more probe sections

Fixed in 7193d15. Added `dockable_probe`, `load_cell_probe`, `idm` and eddy-ng's `probe_eddy_ng <name>`. Named
sections now match on their first word, so `probe_eddy_current_foo` is no longer taken for a probe. Every supported
section has a test with an inline config.

### ME-05 Honour `[bed_mesh] zero_reference_position`

Fixed in 10e84da. The issue assumed Klipper offsets a mesh when loading it. It actually offsets the mesh when it
calibrates and saves the offset points, so the heights shown were already right. The reference is now read and shown
in the machine info with the mesh's height there, with a note when that isn't 0. It is also the default "Flat plane
at" position. `relative_reference_index` is not read, as current Klipper no longer supports it.

### ME-22 Error when the 3D scene is removed

Fixed in 68e6f68. The cause was pmndrs/drei#2867: `<Html>` changed its target element during its first render, leaving
two React roots on one label. Rather than keeping the canvas mounted, every label now uses a fixed label layer as its
portal. This also restored the X axis "0" tick label, whose content had been wiped.

### ME-21 Fix the lint findings

Fixed in c6737c9. `npm run lint` is clean. The 3D brush spot could reappear after the brush was switched off; that
is fixed too. useDisposable and the three.js uniform updates are exempted with comments saying why.

### ME-03 Add ESLint (with react-hooks) and Prettier

Fixed in 5691198 (setup) and fa42701 (formatting). ESLint 10 with typescript-eslint, @eslint-react, react-hooks and
Vitest rules, and Prettier (single quotes, width 120). The lint findings it reported are ME-21.

### ME-02 `--port` is not validated

Fixed in cd24bef. `--port` must be a whole number from 1 to 65535, and bad values or unknown options print the
usage text instead of a confusing error or stack trace.

### ME-01 CLI server crashes on a malformed URL

Fixed in 7661562. `serveStatic` answers 400 when the path cannot be decoded, and its caller now catches any other
error and answers 500, so a bad request can no longer end the process.
