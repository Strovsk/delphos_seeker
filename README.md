# Delphos

VS Code extension that indexes a codebase and renders it as a graph of
**gravitational nodes**: nodes that attract and repel each other according
to their relationships, in the visual spirit of Obsidian's note graph.

For architectural decisions, project structure and roadmap, see
[`spec/arch/architecture.md`](./spec/arch/architecture.md).

## Running locally (step by step)

1. Open **this folder** (`delphos_seeker`) in VS Code. It must be exactly
   this folder as the workspace root, not a parent folder.
2. In the terminal, inside it:

   ```bash
   npm install
   npm run build:core # compiles the Rust core (needs cargo and gcc)
   npm run watch     # compiles in watch mode (esbuild), leave it running
   ```

3. Press **F5** (or go to *Run and Debug* → ▶ *Run Delphos Extension*). This
   **opens a second VS Code window**, with "[Extension Development Host]" in
   the title: it is a separate instance, running the extension from your
   local code.
4. **In that second window** (not in the original one), open the command
   palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type:

   ```
   Delphos: Open Gravitational Graph
   ```

   This opens the graph panel (for now, only the placeholder: the analyzer
   and the PixiJS rendering are still being implemented, see the roadmap).

## If the command does not show up in the palette

- Confirm that you are looking at the **"[Extension Development Host]"**
  window (it appears in the window title), and not at the original window
  where you edited the code, where the extension is not loaded.
- Confirm that F5 was pressed with this folder (`delphos_seeker`) open as
  the workspace root: `launch.json` uses `${workspaceFolder}`, which must
  point here.
- Check that `dist/extension.js` exists. If it does not (or if you never ran
  `npm install` / `npm run watch`/`build`), the extension has nothing to
  load:

  ```bash
  npm install
  npm run build
  ```

- In the Extension Development Host window, open **Help → Toggle Developer
  Tools → Console** (or the *Output* panel → select "Log (Extension Host)")
  and look for activation errors of the "delphos" extension.
- If you added new dependencies to `package.json` (e.g. when the indexer
  gained `pixi.js`/`web-tree-sitter`) after having run `npm install` once,
  run `npm install` again before the next F5.

## Other known issues

- If `git status`/`git add` hang, there may be an orphan `.git/index.lock`:
  delete the file by hand and try again.
- `npm run compile` runs the type check (`tsc -noEmit`); `npm run
  build`/`watch` (esbuild) does **not** type check. A type error does not
  stop the bundle from being generated, but it is worth running `npm run
  compile` now and then to catch those errors early.
