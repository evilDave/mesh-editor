# Deployment and Klipper integration options

Notes for future consideration. Apart from GitHub Pages, nothing here is implemented yet.

## Current state

- The app runs entirely in the browser: files load by drag-and-drop or the file picker, editable meshes are kept in `localStorage`, and output is copied to the clipboard.
- `/api/files` only preloads configs passed on the command line (`bin/mesh-editor.js`, `vite.config.ts`). The client fetches it relative to the page and ignores it if it fails, so a static host works.
- GitHub Pages: [.github/workflows/pages.yml](../.github/workflows/pages.yml) publishes `main` to https://evildave.github.io/mesh-editor/. Vite's `base` is `./`, so the same build also works at the CLI server's root.
- The clipboard needs HTTPS or localhost.
- `klipperConfig.ts` does not follow `[include]` lines.

## General distribution

| Option                                                             | Notes                                                                                                                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Static hosting (GitHub Pages, Cloudflare Pages, Netlify)           | Free, and config files never leave the browser. GitHub Pages is set up (see above).                                                                                |
| npm / `npx`                                                        | `package.json` already has `bin` and `files`. Needs a scoped package name, and react/three should move to `devDependencies` because they are bundled into `dist/`. |
| Single executable (Bun, Node single executable applications, Deno) | 50–110 MB each. Unsigned binaries trigger macOS Gatekeeper and Windows SmartScreen warnings.                                                                       |
| Tauri desktop app                                                  | Small, with native file dialogs, but needs the Rust toolchain. Only worth it for direct file write-back off the Pi.                                                |

## Preferred direction: serve it on the printer's Pi

### Serving

- Add a `location /mesh-editor/` block to Mainsail's existing nginx site, serving `~/mesh-editor/`. This puts it at Mainsail's address, where Moonraker is already reachable, so there are no cross-origin (CORS) issues and no extra port.
- Never install inside `~/mainsail/`, because Mainsail updates replace that folder.
- Publish a zipped `dist/` with a `release_info.json` inside to GitHub Releases, and let Moonraker keep it updated:

      [update_manager mesh-editor]
      type: web
      repo: <owner>/<repo>
      path: ~/mesh-editor

### Getting into Mainsail

- Mainsail has no plugin system. Custom sidebar links go in `~/printer_data/config/.theme/navi.json` (`title`, `href`, `target`, `icon` as an SVG path, `position`).
- Built-in pages are numbered in tens and Heightmap is 40, so position 41 puts the editor just below it.
- To replace Heightmap, hide it in Settings → Navigation and give the editor position 40.
- Mainsail's iframe webcam type can embed the editor as a dashboard panel. This is a hack.
- Forking Mainsail or proposing the editor upstream isn't worth it: Mainsail is Vue 2 and ECharts, the editor is React and three.js.
- Fluidd has no equivalent sidebar link feature, as far as we know.

### Reading via Moonraker

- `GET /printer/objects/query?bed_mesh&configfile&print_stats` returns:
  - every saved profile, parsed (`bed_mesh.profiles`: points and mesh settings);
  - the live mesh;
  - `configfile.save_config_pending`;
  - the print state.
- `GET /server/files/config/printer.cfg` returns the raw file. To follow includes, list `root=config` and expand `[include]` wildcards.
- A websocket subscription to `bed_mesh` would refresh the view after `BED_MESH_CALIBRATE`.

### Writing: Klipper behaviour to respect

- `SAVE_CONFIG` always writes profiles into the `#*#` block at the end of the main config file (`config_file` from `/printer/info`).
- `SAVE_CONFIG` refuses to save if a setting in the `#*#` block also appears in an included file.
- Klipper reads the `#*#` block once at startup and `SAVE_CONFIG` rebuilds it from memory. An edit made to the file without restarting Klipper is lost on the next `SAVE_CONFIG`.

### Option A: edit the file through Moonraker, then restart (web only)

1. Refuse if a print is running.
2. Warn or refuse if changes are pending, because restarting discards them.
3. Save a timestamped backup, named the way Klipper names its own backups.
4. Rewrite the profile inside the `#*#` block and upload with `POST /server/files/upload` (`root=config`).
5. Send `RESTART`.

### Option B: a Klipper add-on module

- Link a Python file into `~/klipper/klippy/extras/` and add the filename to Klipper's `.git/info/exclude`, so Moonraker doesn't report Klipper as modified.
- It would add a G-code command such as `MESH_EDITOR_SET PROFILE=… POINTS=…` that builds a `ZMesh` and stores it with `configfile.set`, the same way `ProfileManager.save_profile` does. Users then run `SAVE_CONFIG` as usual.
- It could also load an edited mesh live for a test print before saving. Klipper has no G-code that sets mesh points, so only an add-on can do this.
- Risks: it depends on Klipper internals, and G-code line length with large meshes is unchecked.
- Moonraker would update it through a `type: git_repo` entry with `managed_services: klipper`.

## Suggested order

1. Install script: download the release, add the nginx `location` block and the `update_manager` entry, and merge (never overwrite) an entry into `navi.json`.
2. Read through Moonraker, including following `[include]` lines.
3. Write using Option A with its safety checks.
4. Add the Option B module if live testing of edited meshes proves worthwhile.

## Open questions

- Option A only, or plan for Option B from the start?
- `/mesh-editor/` under Mainsail's address, or a separate port so Mainsail's nginx file stays untouched?
- Does Fluidd support matter?
- Moonraker logins: what should the app do when the API returns 401 for users who require one?
