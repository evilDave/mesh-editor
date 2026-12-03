# Discarded mesh editor issues

Issues from [issues.md](issues.md) that were closed without a fix, newest first. Each keeps its original details and
what was found while looking into it, so the work isn't lost if it comes back.

<!-- Format:
### ME-XX Title
Discarded on <date>. One line on why.

#### Original details
The issue's entry from issues.md, as it was.

#### Findings
What was checked or measured, and what it showed.
-->

### ME-16 Keep brush strokes cheap on large meshes

Discarded on 2026-12-03. Measuring showed that strokes are slow, but not for the reason this issue gives, so its fix
would have targeted the wrong thing.

#### Original details

Every frame of a stroke updates React state. That re-renders App, builds new surface and grid-line geometries,
and recomputes stats and interpolation. This is fine at current mesh sizes.

**Fix (only if strokes feel slow on large expanded meshes):** update the vertex attributes in place during a
stroke, and commit to state less often or when the stroke ends. Measure before and after.

#### Findings

Measured with a production build in headless Chrome (swiftshader), holding the brush on a 17×17 bicubic mesh from
`samples/printer.cfg`, both as measured and expanded to 21×22.

- **Strokes are expensive at either size.** Main-thread script time was about 100% of wall time during a 3 s stroke,
  against 0–20% while just hovering. Swiftshader renders too slowly for frame times to mean anything, so this was
  measured with the DevTools Protocol's `Performance.getMetrics` and a CPU profile.
- **The work this issue names is cheap.** Rebuilding the surface and grid-line geometry, normals, stats and
  interpolation took only a few hundred ms over the whole 3 s stroke.
- **Over 90% of the time was shader recompilation.** The profile was dominated by `getProgramInfoLog`. Hooking
  `shaderSource` and `deleteProgram` showed about 195 programs compiled and deleted in 3 s, roughly 15 per frame, all of
  them `LineMaterial` from drei's `<Line>` (plain, `USE_DASH` and `USE_LINE_COLOR_ALPHA` variants).
- **The cause is a bug in drei's `Line`.** In `node_modules/@react-three/drei/core/Line.js`, the cleanup effect runs
  whenever the line geometry is rebuilt (deps `[lineGeom]`, which changes with `points`). It disposes the material as
  well as the old geometry, though the line keeps using that material. three.js then frees the shader program and
  compiles it again on the next draw. drei 10.7.9 (the latest release at the time) and 11.0.0-alpha.7 both have it.
- **Our lines pass new `points` on almost every render.** Most `<Line>`s in `src/components/MeshScene.tsx` build their
  points inline (`rectOutline(...)`, the Z-axis lines and ticks), so they change on every MeshScene render. Every stroke
  frame re-renders MeshScene, and hover updates probably do too. The bed overlay, ghost-point stems and diff links
  really do change with the mesh.

The fix proposed at the time: a `SceneLine` component built on three-stdlib's `Line2`/`LineSegments2` and
`LineMaterial` that creates its material once, disposes it only on unmount, and replaces only the geometry when the
points change. It would replace all 15 `<Line>`s, with drei's `Line` banned through ESLint's `no-restricted-imports`
and a note in `../CLAUDE.md` like the `SceneHtml` one. After that, measure again to see whether the remaining
per-frame work (geometry rebuilds and React renders) is worth the in-place vertex update this issue proposed. Reporting
the bug to drei was also suggested.
