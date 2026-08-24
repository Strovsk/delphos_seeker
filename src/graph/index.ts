import type { LayoutNode } from "./ForceLayout";
import { GraphRenderer, type NodeShape, type ViewMode } from "./GraphRenderer";
import type { GraphNodeKind, SerializedGraph } from "./types";

/**
 * Entry point of the bundle that runs **inside the Webview**.
 *
 * Responsibilities:
 *   1. tell the extension that the Webview has loaded (`webview:ready`).
 *      Without this there would be a race: `GraphPanel` could post the graph
 *      before this script exists and the message would be lost;
 *   2. receive `graph:update` and instantiate the `GraphRenderer`;
 *   3. accept a dragged file and request indexing from it;
 *   4. show the details card of the selected node and, from there, request
 *      `node:open` when the user presses "Open file".
 *
 * The rendering itself (PixiJS + d3-force) lives in `GraphRenderer` and
 * `ForceLayout`.
 */

interface VsCodeApi {
  postMessage(message: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

interface InboundMessage {
  type?: string;
  graph?: SerializedGraph;
  message?: string;
  phase?: "scanning" | "parsing";
  processed?: number;
  total?: number;
  label?: string;
  source?: string;
  /**
   * File that originated the indexing (see GraphPanel): default root of the
   * tree view.
   */
  entryFilePath?: string;
}

/**
 * How to bring a file into the panel.
 *
 * The context menu comes first on purpose: during a drag VS Code turns off the
 * Webview's `pointer-events`, so the workbench gets the drop and opens the file
 * in the editor. Only with Shift held does the Webview receive the event again
 * (microsoft/vscode#209211), a trick nobody discovers alone, which is why it is
 * written on screen.
 */
const DROP_HINT =
  'Right-click a file in the Explorer → "Delphos: Graph from this file". ' +
  "Or drag the file here while holding Shift.";

function formatCount(value: number): string {
  return value.toLocaleString("pt-BR");
}

const vscode = acquireVsCodeApi();

let renderer: GraphRenderer | undefined;
/** HUD text for the full graph, restored when the search is cleared. */
let baseStatus = "";
/**
 * Shape chosen in the select. Kept outside the renderer because a reindex
 * creates a new renderer, and the user's preference must not be lost with it.
 */
let nodeShape: NodeShape = "circle";
/**
 * View chosen in the select. "tree" is the requested default: when the panel
 * opens, the first thing shown is the static diagram, not the gravitational
 * graph. Kept outside the renderer for the same reason as `nodeShape`.
 */
let currentView: ViewMode = "tree";
/**
 * File that originated the current graph (see the protocol in GraphPanel):
 * default root of the tree view when (re)creating the renderer.
 */
let lastEntryFilePath: string | undefined;

/**
 * Creates (or recreates) the graph inside `container`. Exported because the
 * bundle is generated as an IIFE with the global `DelphosGraph`, so
 * `DelphosGraph.renderGraph(...)` can be called from the DevTools console when
 * debugging.
 */
export function renderGraph(container: HTMLElement, graph: SerializedGraph): GraphRenderer {
  renderer?.destroy();

  renderer = new GraphRenderer(container, graph, {
    onSelectNode: (node) => showDetails(node),
    initialView: currentView,
    initialTreeRootId: resolveTreeRootId(graph),
  });

  renderer.setNodeShape(nodeShape);
  return renderer;
}

/**
 * Finds, in the loaded graph, the node that matches the file that originated
 * the indexing. It is the one that anchors the tree view when it opens. With no
 * known `entryFilePath` (whole workspace, or restored from cache), returns
 * `undefined` and the tree falls back to the entry points of the graph.
 */
function resolveTreeRootId(graph: SerializedGraph): string | undefined {
  if (!lastEntryFilePath) return undefined;
  return graph.nodes.find((node) => node.filePath === lastEntryFilePath)?.id;
}

function element<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function setStatus(text: string): void {
  const status = element("hud-status");
  if (status) status.textContent = text;
}

function setPlaceholder(title: string, body: string, visible: boolean): void {
  const placeholder = element("placeholder");
  if (!placeholder) return;

  placeholder.hidden = !visible;
  if (!visible) return;

  const heading = element("placeholder-title");
  const paragraph = element("placeholder-body");
  if (heading) heading.textContent = title;
  if (paragraph) paragraph.textContent = body;
}

/**
 * Node shown in the card now, kept so the "Open file" button knows what to
 * open.
 */
let detailed: LayoutNode | undefined;

function setDetailField(list: HTMLElement, term: string, value: string): void {
  const dt = document.createElement("dt");
  dt.textContent = term;
  const dd = document.createElement("dd");
  dd.textContent = value;
  list.append(dt, dd);
}

/**
 * Color and label of the circle/"type" text in the details card, by
 * `GraphNodeKind`. Same colors as `theme.ts` (fallback hardcoded here because
 * this part of the HUD does not go through PixiJS's custom properties).
 */
const KIND_COLOR: Record<GraphNodeKind, string> = {
  file: "var(--vscode-charts-blue, #3794ff)",
  gateway: "var(--vscode-charts-orange, #d18616)",
  link: "var(--vscode-charts-purple, #b180d7)",
};

const KIND_LABEL: Record<GraphNodeKind, string> = {
  file: "file",
  gateway: "gateway",
  link: "link",
};

/**
 * Fills (or hides) the card in the bottom right corner.
 *
 * Everything goes in through `textContent`, never `innerHTML`: label, path and
 * metadata come from the user's indexed code, and building HTML with that would
 * be an injection waiting to happen.
 */
function showDetails(node: LayoutNode | undefined): void {
  const card = element("details");
  const fields = element("details-fields");
  const title = element("details-title");
  const kind = element("details-kind");
  const open = element<HTMLButtonElement>("details-open");
  if (!card || !fields || !title || !kind || !open) return;

  detailed = node;

  if (!node) {
    card.hidden = true;
    return;
  }

  card.hidden = false;
  title.textContent = node.label;
  kind.style.background = KIND_COLOR[node.kind] ?? KIND_COLOR.file;

  fields.textContent = "";
  setDetailField(fields, "type", KIND_LABEL[node.kind] ?? "file");
  setDetailField(fields, "connections", formatCount(node.degree));

  if (node.filePath) setDetailField(fields, "path", node.filePath);
  if (node.startLine !== undefined) {
    // tree-sitter counts from zero; the reader expects the editor's numbering,
    // which starts at 1.
    setDetailField(fields, "line", String(node.startLine + 1));
  }

  for (const [key, value] of Object.entries(node.metadata ?? {})) {
    // Internal flags of the flow filter are not metadata of the code.
    if (key.startsWith("delphos")) continue;
    if (value === undefined || value === null) continue;
    setDetailField(fields, key, typeof value === "string" ? value : JSON.stringify(value));
  }

  open.disabled = !node.filePath;
  open.textContent = node.filePath ? "Open file" : "No associated file";
}

element("details-close")?.addEventListener("click", () => {
  renderer?.clearSelection();
  showDetails(undefined);
});

element("details-open")?.addEventListener("click", () => {
  if (!detailed?.filePath) return;
  vscode.postMessage({
    type: "node:open",
    filePath: detailed.filePath,
    line: detailed.startLine,
    column: detailed.startColumn,
  });
});

function handleGraph(graph: SerializedGraph, entryFilePath: string | undefined): void {
  const container = element("graph-root");
  if (!container) return;

  lastEntryFilePath = entryFilePath;

  const nodeCount = formatCount(graph.nodes.length);
  const edgeCount = formatCount(graph.edges.length);

  if (graph.nodes.length === 0) {
    setPlaceholder(
      "Nothing to draw",
      "Indexing finished without finding TypeScript or Python files in this workspace.",
      true
    );
    setStatus("0 nodes");
    return;
  }

  showDetails(undefined);
  setPlaceholder("Delphos", `Drawing ${nodeCount} nodes…`, true);
  baseStatus = `${nodeCount} nodes · ${edgeCount} edges`;
  setStatus(baseStatus);

  // Building the renderer blocks the thread for a moment (creating the sprites
  // and taking the first simulation steps). Two rAFs guarantee that the
  // "Drawing…" above gets painted before that. Without them, the browser only
  // repaints when everything is done and the message never shows up.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      // The try/catch is not decorative: if the renderer fails (as happened
      // with PixiJS's unsafe-eval), without it the panel stays black and silent
      // and the symptom becomes "loads forever", which tells nobody anything.
      try {
        renderGraph(container, graph);
        setPlaceholder("", "", false);
      } catch (error) {
        console.error("Delphos: failed to render the graph", error);
        setPlaceholder(
          "Could not render",
          error instanceof Error ? error.message || String(error) : String(error),
          true
        );
        setStatus("render error");
      }
    })
  );
}

window.addEventListener("message", (event: MessageEvent) => {
  const message = event.data as InboundMessage;

  switch (message?.type) {
    case "graph:update":
      if (message.graph) handleGraph(message.graph, message.entryFilePath);
      break;

    case "graph:empty":
      setPlaceholder("Delphos", DROP_HINT, true);
      setStatus("ready");
      break;

    case "index:start":
      setPlaceholder("Delphos", "Preparing the graph…", true);
      setStatus(message.label ? `indexing ${message.label}…` : "indexing…");
      break;

    case "index:progress": {
      const processed = message.processed ?? 0;
      const total = message.total ?? 0;

      if (message.phase === "scanning" || total === 0) {
        setPlaceholder("Delphos", "Preparing the graph…", true);
        setStatus("scanning the workspace…");
        break;
      }

      setPlaceholder(
        "Delphos",
        `Preparing the graph (${formatCount(processed)}/${formatCount(total)})…`,
        true
      );
      setStatus(`${Math.floor((processed / total) * 100)}% · ${formatCount(total)} files`);
      break;
    }

    case "index:error":
      setPlaceholder(
        "Could not index",
        message.message ?? "Unknown error. See the extension console.",
        true
      );
      setStatus("error");
      break;

    default:
      break;
  }
});

element("btn-index-all")?.addEventListener("click", () => {
  vscode.postMessage({ type: "index:all" });
});
element("btn-fit")?.addEventListener("click", () => renderer?.fit());
element("btn-reheat")?.addEventListener("click", () => renderer?.reheat());

/**
 * Search by import chain.
 *
 * It does not rebuild the scene: it only marks the root and the reached nodes
 * in yellow, over the view already on display (see
 * `GraphRenderer.applyFilter`). The debounce still exists because repainting
 * thousands of sprites on every keystroke has a cost, though much smaller than
 * that of a new simulation. Enter applies right away, Esc clears.
 */
const SEARCH_DEBOUNCE_MS = 250;
let searchTimer: number | undefined;

function runSearch(query: string): void {
  if (!renderer) return;

  const trimmed = query.trim();

  if (!trimmed) {
    renderer.clearFilter();
    setStatus(baseStatus);
    return;
  }

  const outcome = renderer.applyFilter(trimmed);

  if (outcome.matchCount === 0) {
    setStatus(`no file matches "${trimmed}"`);
    return;
  }

  const root = outcome.matchCount === 1 ? "1 file" : `${formatCount(outcome.matchCount)} files`;
  setStatus(
    `${root} → ${formatCount(outcome.reachedCount)} nodes marked · ${outcome.maxDepth} ${
      outcome.maxDepth === 1 ? "level" : "levels"
    }`
  );
}

const shapeSelect = element<HTMLSelectElement>("shape");

shapeSelect?.addEventListener("change", () => {
  nodeShape = shapeSelect.value === "rect" ? "rect" : "circle";
  renderer?.setNodeShape(nodeShape);
});

const viewSelect = element<HTMLSelectElement>("view");

/**
 * The tree always draws rectangles, so the shape select is disabled there:
 * changing the shape would do nothing visible, and leaving it active would only
 * confuse.
 */
function syncShapeSelectAvailability(): void {
  if (!shapeSelect) return;
  shapeSelect.disabled = currentView === "tree";
  shapeSelect.title = shapeSelect.disabled
    ? "The tree view always uses rectangles"
    : "Node shape";
}

viewSelect?.addEventListener("change", () => {
  currentView = viewSelect.value === "graph" ? "graph" : "tree";
  renderer?.setViewMode(currentView);
  syncShapeSelectAvailability();
});

syncShapeSelectAvailability();

const search = element<HTMLInputElement>("search");

search?.addEventListener("input", () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => runSearch(search.value), SEARCH_DEBOUNCE_MS);
});

search?.addEventListener("keydown", (event: KeyboardEvent) => {
  if (event.key === "Enter") {
    window.clearTimeout(searchTimer);
    runSearch(search.value);
    return;
  }
  if (event.key === "Escape") {
    window.clearTimeout(searchTimer);
    search.value = "";
    runSearch("");
  }
});

/**
 * Drag and drop of a file into the panel.
 *
 * The Webview is isolated: there is no access to the real path of a `File` from
 * the operating system. What works is a drag coming from inside VS Code
 * (Explorer or editor tab), which fills the `dataTransfer` with the resource
 * URI. Hence the order of attempts below: `resourceurls` is VS Code's own
 * format, `text/uri-list` is the standard, and plain text is the last resort.
 */
function extractDroppedUri(transfer: DataTransfer | null): string | undefined {
  if (!transfer) return undefined;

  const resourceUrls = transfer.getData("resourceurls");
  if (resourceUrls) {
    try {
      const parsed = JSON.parse(resourceUrls) as string[];
      const first = parsed.find((entry) => typeof entry === "string" && entry.length > 0);
      if (first) return decodeURIComponent(first);
    } catch {
      /* unexpected format: falls through to the next attempts */
    }
  }

  for (const format of ["text/uri-list", "text/plain"]) {
    const raw = transfer.getData(format);
    if (!raw) continue;
    const line = raw
      .split(/\r?\n/)
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith("file:"));
    if (line) return line;
  }

  return undefined;
}

let dragDepth = 0;

window.addEventListener("dragenter", (event: DragEvent) => {
  event.preventDefault();
  // `dragenter`/`dragleave` also fire when crossing child elements; without
  // counting the depth, the highlight would flicker while dragging.
  dragDepth += 1;
  document.body.classList.add("dragging");
});

window.addEventListener("dragover", (event: DragEvent) => {
  // Without the preventDefault here the browser silently refuses the drop.
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
});

window.addEventListener("dragleave", (event: DragEvent) => {
  event.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) document.body.classList.remove("dragging");
});

window.addEventListener("drop", (event: DragEvent) => {
  event.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("dragging");

  const uri = extractDroppedUri(event.dataTransfer);

  if (!uri) {
    setPlaceholder(
      "Could not read the file",
      "The drop did not include the file path. This happens with files from outside " +
        "the editor, which the Webview is not allowed to resolve. " +
        DROP_HINT,
      true
    );
    setStatus("file not recognized");
    return;
  }

  vscode.postMessage({ type: "file:drop", uri });
});

vscode.postMessage({ type: "webview:ready" });
