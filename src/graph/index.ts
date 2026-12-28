import type { LayoutNode } from "./ForceLayout";
import { GraphRenderer, type NodeShape, type ViewMode } from "./GraphRenderer";
import { nodeTags } from "./frameworkTags";
import type { GraphNodeKind, SerializedGraph } from "./types";
import { FRAMEWORK_IDS, FRAMEWORK_LABELS, type FrameworkId } from "../../indexer/frameworks/FrameworkClassifier";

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
  detectedFramework?: FrameworkId;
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
 * Framework in use, detected or chosen in the select: color by role
 * (`component` green, `action` yellow...). `undefined` is "None": color by
 * `kind`, as before this layer existed. Kept outside the renderer for the same
 * reason as `nodeShape`/`currentView`: a reindex creates a new renderer, and
 * the user's preference must not be lost with it.
 */
let activeFramework: FrameworkId | undefined;
let detectedFramework: FrameworkId | undefined;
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
  renderer.setFramework(activeFramework);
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
  const roles = node.metadata?.frameworkRoles as Partial<Record<FrameworkId, string>> | undefined;
  setDetailField(fields, "tags", nodeTags(node.kind, roles, activeFramework).join(" "));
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
    // Already summarized in the "tags" field above (only the role of the active
    // framework, formatted as `#framework_role`); showing the raw object again
    // here would be redundant.
    if (key === "frameworkRoles") continue;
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

function handleGraph(
  graph: SerializedGraph,
  entryFilePath: string | undefined,
  detected: FrameworkId | undefined
): void {
  const container = element("graph-root");
  if (!container) return;

  lastEntryFilePath = entryFilePath;
  detectedFramework = detected;
  syncFramework();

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
  resetTagFilterUI();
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
      if (message.graph) handleGraph(message.graph, message.entryFilePath, message.detectedFramework);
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

const frameworkSelect = element<HTMLSelectElement>("framework");

function syncFramework(): void {
  if (!frameworkSelect) return;
  const automatic = frameworkSelect.querySelector<HTMLOptionElement>('option[value="auto"]');
  if (automatic) {
    const label = detectedFramework ? FRAMEWORK_LABELS[detectedFramework] : "not recognized";
    automatic.textContent = `Automatic (${label})`;
  }
  const value = frameworkSelect.value;
  activeFramework = value === "auto" ? detectedFramework : FRAMEWORK_IDS.find((id) => id === value);
}

frameworkSelect?.addEventListener("change", () => {
  syncFramework();
  renderer?.setFramework(activeFramework);
  // The details card (if open) shows the tag of the active framework. Without
  // this it would be stuck at the value from when the node was selected, and
  // would no longer match the color that just changed on screen.
  if (detailed) showDetails(detailed);
});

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
 * Collapsible panel in the top right corner.
 *
 * Designed to grow: the tag filter below is the first section, but the
 * header/arrow/animation serve any new feature that lands here later. There is
 * nothing tag-specific in this block.
 */
const controlPanel = element("control-panel");
const controlPanelHeader = element("control-panel-header");
const controlPanelToggle = element<HTMLButtonElement>("control-panel-toggle");
let controlPanelCollapsed = false;

function setControlPanelCollapsed(collapsed: boolean): void {
  controlPanelCollapsed = collapsed;
  controlPanel?.classList.toggle("collapsed", collapsed);
  if (controlPanelToggle) {
    controlPanelToggle.textContent = collapsed ? "▴" : "▾";
    controlPanelToggle.setAttribute("aria-expanded", String(!collapsed));
  }
}

controlPanelHeader?.addEventListener("click", () => setControlPanelCollapsed(!controlPanelCollapsed));

/**
 * Filter by tags (first feature of the panel).
 *
 * Each node already carries tags in the same format as the details card
 * (`nodeTags`: `#kind` + `#framework_role` when a framework is active, see
 * `frameworkTags.ts`). Here they become a multi-selection filter with
 * autocomplete, in the spirit of Obsidian's tag search. Default semantics:
 * **OR** between the chosen tags, fading (not hiding) whatever is left out; the
 * two switches below invert each of those choices.
 */
let selectedTags: string[] = [];
let tagMatchAll = false; // OR by default; "match all" turns on AND.
let tagHideRest = false; // fades by default; "hide the rest" really hides.
let activeSuggestionIndex = -1;

function availableTagOptions(query: string): string[] {
  if (!renderer) return [];
  const needle = query.trim().replace(/^#/, "").toLowerCase();
  return renderer
    .availableTags()
    .filter((tag) => !selectedTags.includes(tag))
    .filter((tag) => !needle || tag.toLowerCase().includes(needle))
    .slice(0, 8);
}

function renderTagChips(): void {
  const chips = element("tag-chips");
  if (!chips) return;

  chips.textContent = "";
  for (const tag of selectedTags) {
    const chip = document.createElement("span");
    chip.className = "tag-chip";

    const label = document.createElement("span");
    label.textContent = tag;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.title = `Remove ${tag}`;
    remove.textContent = "×";
    remove.addEventListener("click", () => removeTag(tag));

    chip.append(label, remove);
    chips.append(chip);
  }
}

function hideSuggestions(): void {
  const list = element("tag-suggestions");
  if (list) list.hidden = true;
  activeSuggestionIndex = -1;
}

function renderSuggestions(query: string): void {
  const list = element("tag-suggestions");
  if (!list) return;

  const options = availableTagOptions(query);
  activeSuggestionIndex = options.length > 0 ? 0 : -1;
  list.textContent = "";

  if (options.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = renderer ? "no tag found" : "loading…";
    list.append(empty);
    list.hidden = false;
    return;
  }

  options.forEach((tag, index) => {
    const item = document.createElement("li");
    item.textContent = tag;
    if (index === activeSuggestionIndex) item.classList.add("active");
    // `mousedown`, not `click`: it fires before the input's `blur`, which would
    // hide the list before the click gets registered.
    item.addEventListener("mousedown", (event) => {
      event.preventDefault();
      addTag(tag);
    });
    list.append(item);
  });

  list.hidden = false;
}

function applyTagFilterFromState(): void {
  if (!renderer) return;
  if (selectedTags.length === 0) {
    renderer.clearTagFilter();
    return;
  }
  renderer.applyTagFilter(selectedTags, { matchAll: tagMatchAll, hideNonMatching: tagHideRest });
}

function addTag(tag: string): void {
  const input = element<HTMLInputElement>("tag-input");

  if (!selectedTags.includes(tag)) {
    selectedTags = [...selectedTags, tag];
    renderTagChips();
    applyTagFilterFromState();
  }

  if (input) {
    input.value = "";
    input.focus();
  }
  renderSuggestions("");
}

function removeTag(tag: string): void {
  selectedTags = selectedTags.filter((entry) => entry !== tag);
  renderTagChips();
  applyTagFilterFromState();
}

/**
 * Clears the filter UI when the graph changes: the tags of a previous indexing
 * run have no reason to survive a new one.
 */
function resetTagFilterUI(): void {
  selectedTags = [];
  renderTagChips();
  hideSuggestions();
  const input = element<HTMLInputElement>("tag-input");
  if (input) input.value = "";
}

const tagInput = element<HTMLInputElement>("tag-input");

tagInput?.addEventListener("input", () => renderSuggestions(tagInput.value));
tagInput?.addEventListener("focus", () => renderSuggestions(tagInput.value));
tagInput?.addEventListener("blur", () => {
  // Small delay: a click on a suggestion fires blur before the `mousedown`
  // handler runs; if the list disappeared right away it would never arrive.
  window.setTimeout(() => hideSuggestions(), 120);
});

tagInput?.addEventListener("keydown", (event: KeyboardEvent) => {
  const list = element("tag-suggestions");
  const items = list ? Array.from(list.querySelectorAll<HTMLLIElement>("li:not(.empty)")) : [];

  if (event.key === "ArrowDown") {
    event.preventDefault();
    if (items.length === 0) return;
    activeSuggestionIndex = (activeSuggestionIndex + 1) % items.length;
    items.forEach((item, index) => item.classList.toggle("active", index === activeSuggestionIndex));
    return;
  }

  if (event.key === "ArrowUp") {
    event.preventDefault();
    if (items.length === 0) return;
    activeSuggestionIndex = (activeSuggestionIndex - 1 + items.length) % items.length;
    items.forEach((item, index) => item.classList.toggle("active", index === activeSuggestionIndex));
    return;
  }

  if (event.key === "Enter") {
    event.preventDefault();
    if (activeSuggestionIndex >= 0 && items[activeSuggestionIndex]) {
      addTag(items[activeSuggestionIndex].textContent ?? "");
      return;
    }
    const typed = tagInput.value.trim();
    if (typed) addTag(typed.startsWith("#") ? typed : `#${typed}`);
    return;
  }

  if (event.key === "Escape") {
    hideSuggestions();
    return;
  }

  // Backspace with an empty field removes the last chip, the same shortcut
  // multi-selection tag fields usually have (Obsidian itself included).
  if (event.key === "Backspace" && tagInput.value === "" && selectedTags.length > 0) {
    removeTag(selectedTags[selectedTags.length - 1]);
  }
});

element<HTMLInputElement>("tag-match-all")?.addEventListener("change", (event) => {
  tagMatchAll = (event.currentTarget as HTMLInputElement).checked;
  applyTagFilterFromState();
});

element<HTMLInputElement>("tag-hide-rest")?.addEventListener("change", (event) => {
  tagHideRest = (event.currentTarget as HTMLInputElement).checked;
  applyTagFilterFromState();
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
