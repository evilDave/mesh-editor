# Mesh editor: notes for agents

A Vite + React 19 + three.js (@react-three/fiber, drei) app that visualises, compares and edits Klipper bed meshes
from printer.cfg files. `bin/mesh-editor.js` is a small CLI server that serves the built app and the config files.
Run every command below from this directory.

## "Work on the next mesh-editor issue"

Issues live in [dev/issues.md](dev/issues.md). The **Order** list is the plan; the next issue is the first one in
it. Fixed issues are in [dev/archived-issues.md](dev/archived-issues.md) and issues closed without a fix are in
[dev/discarded-issues.md](dev/discarded-issues.md), both newest first.

1. Read the issue's entry under **Details**, then the code it names. Check that the problem still exists, since
   earlier fixes sometimes change or solve it.
2. Describe it to the user: what is wrong and where (with file links), the proposed fix, roughly how big or risky
   it is, and anything the user needs to decide. Mention it if the issue has changed or is already solved.
3. **Stop and wait.** Do not change code until the user chooses one of these:
   - **Fix:** fix it and run the checks below, then stop for review (step 4).
   - **Discard:** remove it from issues.md as when archiving, and commit that. No review needed. The user also says
     whether to keep a record; ask if they don't. If so, move it to the top of discarded-issues.md, using the format
     in its comment: the reason, the original details, and anything found while looking into it. If not, it is
     simply deleted.
   - **Later:** move it to the end of the Order list, update "Why this order" if it mentions it, and commit that.
     No review needed.
4. **Stop for review (Fix only). Never commit a fix without the user's go-ahead.** When the work looks done, leave
   everything uncommitted and tell the user:
   - what changed and why, file by file, with links;
   - anything that turned out differently from the plan in step 2;
   - what to check: the steps to try in the browser if the UI changed (which config, what to click, what they
     should see), and which parts of the diff most need a careful read.

   The user then checks it in the browser and reads the source changes. If they ask for changes, make them and
   stop for review again. Only when they give the go-ahead, make the issue's commit and then the separate archive
   commit (see below). The go-ahead for one issue does not carry over to the next.

## Rules for fixing an issue

- One issue per commit, with only that issue's changes. Write the message as
  `mesh-editor: <what changed, as a sentence> (ME-XX).`. Explain the why in the body when it isn't obvious.
- Then archive it in a follow-up commit, `mesh-editor: archive ME-XX, fixed in <hash>.`:
  - Add an entry at the top of archived-issues.md, using the format in its comment.
  - Remove the issue from the Order list and from Details in issues.md.
  - Fix any sentence in "Why this order" that mentions it.
- If you find a different bug while working, don't fix it as part of the current issue. Tell the user and offer to
  add it as a new issue. New IDs are the highest ID in any of the three files or in the git log plus one (issues
  discarded without a record are only in the git log), and IDs are never reused.
- Refactors must not change behaviour. When a lint rule is wrong for some code, disable it on that line with a
  comment saying why, rather than turning it off in the config.

## Checks (all must pass before saying an issue is done)

```sh
npm run lint          # must report nothing, warnings included
npm run format:check  # npm run format fixes it
npm run typecheck
npm test
npm run build
```

## UI conventions

- **Disable, don't hide, within a view.** A button that can be enabled in the current view (a single mesh, an
  editable mesh, a difference, an average) stays in place and is disabled when it can't act, so the layout doesn't
  jump. A button that can never be enabled in a view may be hidden there to keep the toolbar tidy. For example, only
  one of Make editable / Duplicate / Make average editable is shown at a time, and Data table only with an editable
  mesh.

## Things that are easy to get wrong

- **No browser dialogs:** `window.alert`, `confirm` and `prompt` are banned by `no-alert`. Use `useDialogs()` from
  [src/components/Dialog.tsx](src/components/Dialog.tsx), or `Dialog` itself for a dialog with its own content.

- **TypeScript is installed twice.** typescript-eslint cannot use TypeScript 7 yet, so `typescript` in package.json
  is an alias for `@typescript/typescript6`, and TypeScript 7 is `@typescript/native`, which provides `tsc`. Keep
  both until typescript-eslint supports 7 (see typescript-eslint issue #10940).
- **Lint setup** ([eslint.config.js](eslint.config.js)): ESLint 10 with typescript-eslint recommended,
  `@eslint-react` (not eslint-plugin-react, which doesn't support ESLint 10), and `eslint-plugin-react-hooks`.
  react-hooks owns the hooks rules, so @eslint-react's copies are turned off. `useDisposable` is listed under
  `exhaustive-deps` `additionalHooks`. Vitest rules apply to test files. Prettier uses single quotes and width 120.
- **3D labels:** every drei `<Html>` in [src/components/MeshScene.tsx](src/components/MeshScene.tsx) must go through
  `SceneHtml`, which attaches it to a fixed label layer. A plain `<Html>` brings back pmndrs/drei#2867, which wipes
  label content and makes the scene throw `removeChild` when it unmounts.
- **Expected console warning:** `THREE.Clock: This module has been deprecated` comes from @react-three/fiber 9.8.x and
  is harmless. It goes away when fiber 10 is released.
- **Dependencies:** the user is happy to update to the latest versions when needed. Node is 20.19 on this machine.
  The user decided not to pin or upgrade Node for now.

## Running and testing in a browser

- `npm run dev` serves the app at http://localhost:5173 with nothing preloaded, like the online version. Vite allows
  only one dev server per project, and the user often has one running, so don't start another or kill theirs.
- For your own testing, run `npm run build`, then `node bin/mesh-editor.js -p <free port> --no-open samples`, and
  stop it afterwards.
- To drive the app, install `playwright-core` in your scratchpad, never in this project, and launch the system
  Chrome:

  ```js
  chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  ```

  Collect `pageerror` events and console errors. Deleting an editable mesh asks first in the app's own dialog
  (`dialog.message-dialog`), so click its Delete button. Useful selectors: `.mesh-item`, the "Make editable" and
  "2D"/"3D" buttons, `[title="Delete editable mesh"]`, `[title="Remove file"]`, `.scene-labels .scene-label`.

- To check whether a bug already existed, stash your changes, rebuild and rerun the same script, then pop the stash
  and rebuild.
