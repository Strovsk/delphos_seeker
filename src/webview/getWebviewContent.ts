/**
 * Generates the HTML of the graph Webview.
 *
 * The document is practically empty on purpose: only the canvas container
 * (`#graph-root`, filled by PixiJS), a HUD and a placeholder that the bundle
 * hides as soon as the graph arrives. All the logic lives in
 * `dist/webview/graph.js` (compiled from `src/graph`, see esbuild.js), since
 * the CSP below forbids inline scripts.
 */
export function getWebviewContent(cspSource: string, scriptUri: string): string {
  return /* html */ `<!DOCTYPE html>
<html lang="pt-br">
<head>
  <meta charset="UTF-8" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src 'unsafe-inline'; img-src ${cspSource} data: blob:; script-src ${cspSource};"
  />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Delphos — Gravitational Graph</title>
  <style>
    html, body {
      height: 100%;
      margin: 0;
      overflow: hidden;
      background: var(--vscode-editor-background);
      color: var(--vscode-foreground);
      font-family: var(--vscode-font-family);
    }
    #graph-root {
      position: absolute;
      inset: 0;
    }
    #hud {
      position: absolute;
      top: 10px;
      left: 12px;
      right: 12px;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px 10px;
      font-size: 11px;
      opacity: 0.75;
      pointer-events: none;
      user-select: none;
      /* Above the placeholder: in the empty state it covers the whole
         screen, and without this the "Index all" button would be unclickable
         exactly when it is what the user needs. */
      z-index: 5;
    }
    #hud input {
      pointer-events: auto;
      font: inherit;
      font-size: 11px;
      width: 19rem;
      max-width: 38vw;
      color: var(--vscode-input-foreground, var(--vscode-foreground));
      background: var(--vscode-input-background, rgba(127, 127, 127, 0.12));
      border: 1px solid var(--vscode-input-border, transparent);
      border-radius: 3px;
      padding: 3px 8px;
    }
    #hud input::placeholder {
      color: var(--vscode-input-placeholderForeground, inherit);
      opacity: 0.7;
    }
    #hud input:focus {
      outline: 1px solid var(--vscode-focusBorder, #007fd4);
      outline-offset: -1px;
    }
    #hud select {
      pointer-events: auto;
      font: inherit;
      font-size: 11px;
      color: var(--vscode-dropdown-foreground, var(--vscode-foreground));
      background: var(--vscode-dropdown-background, rgba(127, 127, 127, 0.18));
      border: 1px solid var(--vscode-dropdown-border, transparent);
      border-radius: 3px;
      padding: 3px 6px;
      cursor: pointer;
    }
    #hud button {
      pointer-events: auto;
      font: inherit;
      font-size: 11px;
      color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
      background: var(--vscode-button-secondaryBackground, rgba(127, 127, 127, 0.18));
      border: none;
      border-radius: 3px;
      padding: 3px 9px;
      cursor: pointer;
    }
    #hud button:hover {
      background: var(--vscode-button-secondaryHoverBackground, rgba(127, 127, 127, 0.3));
    }
    #hud-status {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    #hud-hint {
      opacity: 0.6;
      white-space: nowrap;
    }
    /* In narrow panels the hint is the first to go: whoever already knows
       how to navigate does not need it, and the status must not wrap. */
    @media (max-width: 860px) {
      #hud-hint { display: none; }
    }
    /* Highlight shown while a file is dragged over the panel. */
    #dropzone {
      position: absolute;
      inset: 0;
      display: none;
      align-items: center;
      justify-content: center;
      background: color-mix(in srgb, var(--vscode-editor-background) 78%, transparent);
      border: 2px dashed var(--vscode-focusBorder, #007fd4);
      border-radius: 6px;
      font-size: 0.95rem;
      z-index: 3;
    }
    body.dragging #dropzone {
      display: flex;
    }
    #dropzone > div {
      text-align: center;
      line-height: 1.6;
    }
    .dropzone-note {
      font-size: 0.8em;
      opacity: 0.65;
    }

    /* Details card of the selected node. */
    #details {
      position: absolute;
      right: 14px;
      bottom: 14px;
      width: 22rem;
      max-width: calc(100% - 28px);
      max-height: 60%;
      overflow: auto;
      z-index: 4;
      padding: 12px 14px;
      border-radius: 6px;
      background: var(--vscode-editorWidget-background, rgba(40, 40, 40, 0.98));
      color: var(--vscode-editorWidget-foreground, var(--vscode-foreground));
      border: 1px solid var(--vscode-editorWidget-border, rgba(127, 127, 127, 0.35));
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
      font-size: 11px;
    }
    #details[hidden] {
      display: none;
    }
    #details-head {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin-bottom: 10px;
    }
    #details-kind {
      flex: none;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      margin-top: 4px;
      background: var(--vscode-charts-blue, #3794ff);
    }
    #details-title {
      flex: 1;
      font-size: 12px;
      font-weight: 600;
      word-break: break-all;
      line-height: 1.35;
    }
    #details-close {
      flex: none;
      font: inherit;
      line-height: 1;
      padding: 2px 6px;
      cursor: pointer;
      color: inherit;
      background: transparent;
      border: none;
      opacity: 0.6;
    }
    #details-close:hover {
      opacity: 1;
    }
    #details dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 4px 10px;
      margin: 0 0 12px 0;
    }
    #details dt {
      opacity: 0.6;
      white-space: nowrap;
    }
    #details dd {
      margin: 0;
      word-break: break-all;
      font-variant-numeric: tabular-nums;
    }
    #details-open {
      width: 100%;
      font: inherit;
      font-size: 11px;
      padding: 5px 9px;
      border: none;
      border-radius: 3px;
      cursor: pointer;
      color: var(--vscode-button-foreground, #fff);
      background: var(--vscode-button-background, #0e639c);
    }
    #details-open:hover {
      background: var(--vscode-button-hoverBackground, #1177bb);
    }
    #details-open[disabled] {
      opacity: 0.45;
      cursor: default;
    }

    #placeholder {
      position: absolute;
      inset: 0;
      /* Purely informative: it must not intercept any click. */
      pointer-events: none;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      background: var(--vscode-editor-background);
    }
    #placeholder[hidden] {
      display: none;
    }
    #placeholder h1 {
      font-size: 1.05rem;
      font-weight: 600;
      margin: 0 0 0.5rem 0;
    }
    #placeholder p {
      font-size: 0.85rem;
      opacity: 0.7;
      max-width: 30rem;
      margin: 0;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--vscode-charts-blue, #3794ff);
      margin: 0 auto 1rem auto;
    }
  </style>
</head>
<body>
  <div id="graph-root"></div>

  <div id="hud">
    <select id="view" title="View type">
      <option value="tree" selected>Tree</option>
      <option value="graph">Graph</option>
    </select>
    <input
      id="search"
      type="search"
      autocomplete="off"
      spellcheck="false"
      placeholder="filter by import chain: e.g. src/app/myPage/page"
    />
    <select id="shape" title="Node shape">
      <option value="circle">Circle</option>
      <option value="rect">Rectangle</option>
    </select>
    <span id="hud-status">loading…</span>
    <button id="btn-index-all" type="button" title="Scans the whole repository and keeps it in cache">Index all</button>
    <button id="btn-fit" type="button">Fit to screen</button>
    <button id="btn-reheat" type="button">Rearrange</button>
    <span id="hud-hint">wheel = zoom · drag = move · click a node = see details</span>
  </div>

  <div id="dropzone">
    <div>
      <strong>Hold Shift</strong> and drop the file here<br />
      <span class="dropzone-note">
        without Shift, VS Code opens the file in the editor instead of handing it to the panel
      </span>
    </div>
  </div>

  <aside id="details" hidden>
    <div id="details-head">
      <span id="details-kind"></span>
      <div id="details-title"></div>
      <button id="details-close" type="button" title="Close">&times;</button>
    </div>
    <dl id="details-fields"></dl>
    <button id="details-open" type="button">Open file</button>
  </aside>

  <div id="placeholder">
    <div>
      <div class="dot"></div>
      <h1 id="placeholder-title">Delphos</h1>
      <p id="placeholder-body">Right-click a file in the Explorer → "Delphos: Graph from this file". Or drag the file here while holding Shift.</p>
    </div>
  </div>

  <script src="${scriptUri}"></script>
</body>
</html>`;
}
