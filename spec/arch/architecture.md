# Delphos: Architecture

## Overview

VS Code extension that indexes a multi-language codebase and renders it as a
graph of **gravitational nodes**: nodes that attract and repel each other
according to their relationships, in the visual spirit of Obsidian's note
graph.

## Where the code lives

Implementation in this repository (`github.com/Strovsk/delphos_seeker`).

## Architectural decisions

- **Parsing**: **tree-sitter**, through `web-tree-sitter` (`.wasm` parsers)
  instead of the native `tree-sitter` binding. It avoids recompiling per
  platform/architecture on every Node/Electron version change in VS Code, a
  common problem in extensions that use native bindings. The `.wasm` files
  of each grammar come from the ready-made `tree-sitter-wasms` package
  (instead of compiling the grammar from source with `tree-sitter-cli`, an
  explicit decision: less setup, no local Emscripten/Docker required). **A
  trade-off that has already come due**: `web-tree-sitter` had to be pinned
  to `^0.25.10`, not the newest version (`0.26.x`); see "Incident: ABI
  mismatch" under Status.
- **Multi-language**: each language is an isolated module
  (`indexer/languages/<lang>/`) that implements the common `LanguageModule`
  interface (`extractImports`, `resolveImport`, `detectNodes`). Today:
  **TypeScript** and **Python** complete (module resolution + extraction via
  tree-sitter, both implemented). **Go**: placeholder structure, marked as
  future.
- **Incremental reparsing**: `IncrementalCache` keeps a hash of each file's
  content; if the content did not change, it reuses the already parsed tree
  instead of running tree-sitter again. `FileWatcher` (based on
  `vscode.workspace.createFileSystemWatcher`) triggers reindexing when a
  file changes.
- **"Gateway" nodes (cross-language)**: besides file nodes, the indexer
  detects points of contact with other services/repositories (HTTP calls,
  API clients, e.g. `fetch(...)`, `axios.get(...)` in TS,
  `requests.get(...)` in Python). Each language has its own
  `detectors/GatewayDetector.ts` + `gateway.scm` query, but the result is
  normalized to the same node format. `GatewayEnricher` matches the raw
  detected target against the rules in `graph.config.json` (regex →
  company/repository) and attaches `metadata.company`/`metadata.repository`.
  There is a third node kind, a sibling of this one, "link", which detects
  literal URLs by regex instead of by call pattern and does not depend on
  any language. See "External link nodes" below.
- **Rendering engine**: **PixiJS** (WebGL) in the Webview for drawing +
  **d3-force** for physics, instead of reimplementing the simulation from
  scratch. d3-force won over `force-graph` because the latter is a closed
  solution (it brings its own canvas, its own hit-testing and its own loop),
  which would collide with PixiJS; d3-force only computes the positions and
  leaves the drawing to us. The look recalls Obsidian's graph, but it is not
  the same code (Obsidian is proprietary/closed-source).
- **A node's "gravity" is its degree**: each node has a `degree` (how many
  edges touch it), which governs both the drawn radius and the repulsion
  force (`strength = -24 - degree * 3`). In practice, widely imported files
  become massive bodies that organize a cluster around themselves, and that
  is where the project's "gravitational node" comes from.

## Project structure

```
delphos_seeker/
├── package.json
├── tsconfig.json
├── esbuild.js               # 2 entry points: extension (Node) and webview (browser)
├── graph.config.json         # regex patterns -> company/repository (see below)
├── spec/
│   └── arch/                  # architecture documentation (this file)
├── .vscode/ (launch.json, tasks.json)
│
├── indexer/                   # the whole indexing pipeline (runs in the extension host)
│   ├── core/
│   │   ├── FileScanner.ts      # scans the repo, respects .gitignore (simplified version)
│   │   ├── LanguageRegistry.ts # maps extension -> LanguageModule
│   │   ├── ParserPool.ts       # web-tree-sitter: Parser/Language per grammarId (tree-sitter-wasms)
│   │   └── IncrementalCache.ts # content hash + old tree for incremental reparsing
│   │
│   ├── languages/
│   │   ├── LanguageModule.ts    # common interface (extractImports, resolveImport, detectNodes)
│   │   ├── scmUtils.ts           # helpers for extractors: Query cache, range, stripQuotes
│   │   ├── typescript/          # complete (module resolution + extraction via tree-sitter)
│   │   ├── python/               # complete (same)
│   │   └── go/                    # [future] placeholder structure only
│   │
│   ├── config/
│   │   ├── GraphConfig.ts        # reads/validates graph.config.json
│   │   └── GatewayMappingResolver.ts
│   │
│   ├── graph/
│   │   ├── GraphBuilder.ts       # builds nodes (file, gateway) and edges (imports, contains)
│   │   ├── GraphStore.ts          # in-memory structure, serializable
│   │   ├── types.ts                # GraphNode/GraphEdge, single source of truth
│   │   └── enrichers/GatewayEnricher.ts
│   │
│   ├── watcher/FileWatcher.ts
│   └── Indexer.ts                 # orchestrates everything, public API
│
└── src/                        # the VS Code extension itself
    ├── extension.ts             # activate()/deactivate(), registers commands
    ├── panel/GraphPanel.ts       # opens the Webview, calls Indexer, does postMessage
    ├── webview/getWebviewContent.ts  # HTML + CSP + HUD (no inline script)
    ├── graph/                     # renderer PixiJS (runs INSIDE the Webview/browser)
    │   ├── index.ts                # bootstrap: postMessage <-> renderGraph()
    │   ├── GraphRenderer.ts         # PixiJS: layers, sprites, loop, interaction
    │   ├── ForceLayout.ts           # wrapper d3-force (simulation, adjacency, bounds)
    │   ├── FlowFilter.ts            # search: BFS through the import chain
    │   ├── Viewport.ts              # camera: pan/zoom and screen <-> world conversion
    │   ├── theme.ts                 # reads the --vscode-* CSS vars and converts to 0xRRGGBB
    │   └── types.ts                 # re-exports indexer/graph/types.ts
    └── parser/                    # @deprecated, shim for indexer/ (compat)
```

## Call tree panel

`src/callsPanel/` (host) and `src/calls/` (Webview, React) form the main panel, with three views: Tree, Layers and
Gravity. The PixiJS graph (`src/panel/` and `src/graph/`) remains available through its own commands, for imports,
gateways, links and tags.

- `CallsPanel` follows the active file in the editor, answers the Webview's requests (`src/calls/protocol.ts`) and
  keeps the preferences in `globalState`. The panel's column stays locked, so files do not open on top of it.
- `CallProject` keeps the project open in the Rust core (`openProject`, `flows`) and reports what changed on disk
  (`filesChanged`). Gravity uses `index`, requested only when that view is opened.
- `gitChanges.ts` reads the changed files through the `vscode.git` extension.
- The look is black and white, with thin strokes. Flows are told apart by shape (`FlowMark`), not by color.
- The interface texts live in `src/calls/en.json`.

## Data flow

```
FileScanner ──▶ LanguageRegistry ──▶ ParserPool ──▶ tree-sitter AST
                                                          │
                                    ┌─────────────────────┴─────────────────────┐
                                    │                                           │
                          module.extractImports()                   module.detectNodes()
                                    │                                           │
                            ImportSpec[] (raw)                      NodeSpec[] (e.g. gateway)
                                    │                                           │
                          module.resolveImport()                    GraphBuilder.addDetectedNode()
                                    │                                           │
                             resolved file path                      GatewayEnricher (company/repo)
                                    │                                           │
                          GraphBuilder.addImportEdge()                         │
                                    └─────────────────────┬─────────────────────┘
                                                           ▼
                                              GraphStore { nodes, edges }
                                                           │
                                                postMessage (GraphPanel)
                                                           ▼
                                                       PixiJS (Webview)
```

## Rendering: performance decisions

The first real graph indexed had **4,051 nodes and 9,048 edges**, which
already rules out several naive approaches. The choices made in
`GraphRenderer`:

- **A single animation loop.** d3-force's internal timer stays off
  (`simulation.stop()` right after construction) and the renderer's
  `requestAnimationFrame` is what calls `simulation.tick()`. Besides
  avoiding two concurrent loops, this allows rendering **only when something
  changed**: a still graph consumes no GPU. That is why the PixiJS
  `Application` is created with `autoStart: false` and `render()` is manual.
- **Hit-testing through d3's quadtree, not through PixiJS.** Marking
  thousands of sprites as interactive would force Pixi to test them on every
  mouse event. Instead, all input is listened to on the `<canvas>` through
  the DOM, the position is converted to world space and `simulation.find()`
  resolves the node in O(log n). The sprites remain "dumb" objects.
- **One texture for all nodes.** A white circle is generated once
  (`renderer.generateTexture`) and each node is a tinted (`tint`) `Sprite`
  scaled by its radius, so the 4 thousand nodes fit in a single draw call.
- **Edges as a `DRAW_MODES.LINES` `Mesh`, not as `Graphics`.** See the
  performance incident below: it was the difference between 2fps and a
  usable graph. A fixed `Float32Array` (2 vertices per edge) is rewritten in
  place on every tick and sent to the GPU in a single upload. `LINES` also
  keeps the hairline thickness at any zoom, which is exactly the look of
  Obsidian's graph.
- **`forceCollide` turned off above 1,500 nodes.** It is the most expensive
  force (its own quadtree + pair-by-pair resolution per tick) and the least
  relevant one in large graphs, where the zoom is low and each node takes a
  few pixels.
- **Pooled labels, outside `world`.** Each PixiJS `Text` carries its own
  canvas texture, so there is a cap of 140 live labels, recycled between the
  nodes; `text.text` is only rewritten when the slot changes node (rewriting
  regenerates the texture). They live directly on the stage, in screen
  coordinates, so the font size does not vary with the zoom, and they
  disappear below a minimum zoom. When there are more visible nodes than
  labels, the ones with the highest degree take priority.
- **Pan/zoom is only a container transform.** Moving the camera redraws
  nothing: `Viewport` changes `position`/`scale` of the `world` container
  and one `render()` is enough.

## Search by import chain

The bar in the HUD finds the **import flow** starting from the files that
match the typed text. Typing `src/app/myPage/page` marks that file, the
components it imports, the actions those components import, and so on: the
whole chain, with no depth limit.

`FlowFilter.filterByImportFlow()` is a pure function over the
`SerializedGraph`: it finds the nodes whose path contains the text
(comparing with the relative label and the absolute path, normalizing `\` to
`/`) and runs a BFS following the edges **in the `source` → `target`
direction**, which is the "A imports B" direction. `contains` edges are
walked too, so the gateways detected inside the files of the chain come
along.

**Search marks; it neither filters nor rebuilds the scene.** This is version
2 of the behavior. The first one reindexed the scene into a hierarchical
subgraph on every search (see the history below), and that was abandoned by
explicit request: switching layouts on every keystroke was too disruptive.
Today `GraphRenderer.applyFilter()` only:

1. runs the usual BFS (`filterByImportFlow`) to find the root(s) and the
   reached chain;
2. stores the ids in `searchHighlight: { rootIds, reachedIds }`;
3. repaints: `baseTint()` colors the root red and the rest of the chain
   yellow (`theme.searchMatch`), `applyHighlight()` fades the nodes outside
   it (alpha 0.25, not hidden) and `drawHighlightedEdges()` draws the edges
   inside the chain in the highlight mesh (same yellow as hover,
   `theme.edgeHighlight`).

None of this touches `computeVisibleGraph()` or calls `buildScene()`: the
view already on screen (graph or tree, with the layout already running)
stays exactly the same. `clearFilter()` is the inverse: it only resets
`searchHighlight` and repaints.

Decisions worth recording:

- **The traversal only goes forward.** Whoever *imports* the searched file
  is not included. "What does this depend on?" and "what breaks if I touch
  this?" are different questions, and mixing them would return half the
  repository for any widely shared file. Reverse search is a small addition
  (inverting the adjacency map) if it is ever missed.
- **A search with no result keeps the current mark.** Erasing everything on
  each keystroke that does not match anything yet would be worse than
  keeping the last valid mark and saying so in the HUD.
- **Hover and search coexist.** `drawHighlightedEdges()` adds up the two
  sources of highlighted edges (the ones touching the node under the cursor
  + the ones inside the search chain) in the same mesh; only hover dims the
  rest of the graph (`EDGE_ALPHA_DIMMED`). Search never hides anything, it
  only adds color on top of what is already drawn.
- The 250 ms typing debounce still exists: repainting thousands of sprites
  on every keystroke has a cost, though much smaller than rebuilding a new
  simulation. Enter applies right away; Esc clears.

### History: why search used to change the layout (and no longer does)

In the first version, an active search reindexed the scene into the subgraph
found and turned on `ForceLayout`'s `hierarchical` mode. The goal was to
read the order of the calls (`app.tsx` → `component.tsx` → `action.ts`)
without free physics getting in the way: each node got a `depth` (distance
in hops to the root, from the BFS), `stackIntoLayers()` stacked each layer
at `depth * levelGap` locking the Y axis through `fy`, and the simulation
kept running only on X (dragging a node moved only X, through
`pinNode()`/`releaseNode()`).

That behavior was disconnected from search (see the section above), but the
mode itself **was not removed**. It is now only turned on by the tree view,
and there always together with `staticLayout` (X locked too, no force
attached; see "Tree view" below). In practice, `hierarchical` and
`staticLayout` always have the same value today (`this.view === "tree"`, see
`GraphRenderer.hierarchicalRequested()`/`staticRequested()`). The "simulated
hierarchical" mode (X still with force, Y locked) described in this history
has no UI path left that reaches it, although the `ForceLayout` API still
supports the combination.

## Tree view

A second `select` in the HUD ("Tree" / "Graph") chooses between two views
orthogonal to node shape and to search, a decision that lives in
`GraphRenderer.view` (`ViewMode`, `"graph" | "tree"`), separate from
`activeQuery` (search) and `shape` (circle/rectangle):

- **Graph**: the usual free physics; an active search only adds color on
  top, it never changes the layout (see "Search by import chain").
- **Tree** (default): rectangles, from top to bottom, **with no force
  acting**. It was requested as "no gravity effect": it is not the usual
  hierarchical mode (which still simulates X), it is a purely mechanical
  layout, where each node gets a layer × column position and stays there.

**How the static layout works** (`ForceLayoutOptions.staticLayout`, in
`ForceLayout`): it is a special case of the hierarchical one that also locks
X (`fx = x`, besides the usual `fy = y`) and **attaches no force**: no link,
no repulsion, no collision. `tick()` never moves anything, because there is
nothing to move. Consequences worth recording:

- The links have to be resolved from id to node reference **by hand**
  (`nodeById.get(...)`), because that is normally the job of `forceLink`,
  which is never attached in static mode and therefore would never run to
  make that substitution.
- `simulation.alpha(0)` is set explicitly after building the simulation.
  Without it, the renderer's `tick()` would spend a few frames redrawing for
  nothing: the positions no longer change (everything locked in `fx`/`fy`,
  with no force to move them anyway), but alpha would still decay on every
  call until crossing `alphaMin`.
- Hit-testing (`simulation.find()`, d3's quadtree) keeps working normally:
  it is built from the `x`/`y` of the nodes, not from the forces. Dragging a
  node also keeps working: it locks Y to the layer and follows the mouse on
  X, just like the search's hierarchical mode.

**Where the tree root comes from**: `GraphRenderer.computeVisibleGraph()`
decides. It anchors on `treeRootId`, passed once when the renderer is built
(`initialTreeRootId`), usually the `entryFilePath` that came from the
indexing (see the protocol). With no known root (whole workspace graph, with
no "from a file" indexing behind it), it falls back to
`FlowFilter.findEntryPoints()`: files nobody imports, with a cap of 24
automatic roots (`TREE_MAX_AUTO_ROOTS`) so it does not become a forest of
hundreds of tiny trees. **Search no longer takes part in that decision**
(see "Search by import chain" above); it marks the tree already in the scene
and never changes the root or rebuilds the subgraph. The traversal itself
("forward" BFS) is the same one used by the text search: `FlowFilter` gained
`filterFromRootIds` (roots by id, not by text) next to `filterByImportFlow`,
both over a common core (`traverseForward`).

The tree forces the rectangle shape (`effectiveShape`), but without
overwriting the user's preference in the shape select: it is only disabled
while the tree is active, and applies again when switching to "Graph".
`treeRootId` is fixed when the renderer is built and does not change
afterwards: changing files (context menu, or reindexing) already creates a
new `GraphRenderer` (`renderGraph()` in `index.ts` destroys the old one), so
there is no such thing as "re-anchoring without reloading the graph".

### 90° elbow edges (tree only)

Explicit request: in the tree, edges stop being a straight line between the
centers of the two boxes and become an orthogonal elbow, which goes down
from the bottom border of the source box, bends horizontally halfway and
goes down to the top border of the target box. Only the tree got this; the
free graph and the search mark keep straight lines, because there is no box
with a predictable border to anchor the bend (the free graph may use
circles, and even with rectangles the nodes there move by physics, so the
elbow would keep "breaking" on every tick).

How it works, in `GraphRenderer`:

- `edgeSegments` (1 for straight, `EDGE_SEGMENTS_ELBOW` = 3 for the elbow)
  is decided in `buildScene()` by `staticRequested()`. In other words, today
  it is always equal to "are we in the tree?", by the same `hierarchical ==
  staticLayout` equivalence explained above.
- PixiJS's `DRAW_MODES.LINES` treats each **pair of vertices** as an
  independent segment (it is not a connected polyline), so a 3-segment elbow
  takes 3× the space of a straight line in the buffer. Hence
  `createEdgeMesh()` gained a `segments` parameter that multiplies the
  allocated capacity (`linkCapacity * segments`).
- `writeElbow()` writes the 3 segments (12 floats, 6 vertices) from an
  offset: vertical from the border of the source box to halfway, horizontal
  at the halfway point, vertical to the border of the target box. The ends
  leave/enter through the border (`± RECT_HEIGHT / 2`), not through the
  center; otherwise the line would cross the rectangle under the text.
  `writeSegment()` decides between straight and elbow according to
  `this.edgeSegments`, and it is what `drawEdges()`/`drawHighlightedEdges()`
  call, so the hover/search highlight inherits the elbow for free, with no
  duplicated logic.

## External link nodes

Third `GraphNodeKind`, next to `file` and `gateway`: `link`. It came from a
different question than the gateway one. Gateway asks "is this a call to
another service?" (code pattern: `fetch(...)`, `axios.get(...)`,
`requests.get(...)`); link asks "is there a literal URL in the text of this
file?", without caring whether it is a call, a comment, a configuration
constant or a link in a documentation string. That is why it is not named
"api call": not every captured URL is one.

- **Detection is regex, not AST, and is therefore cross-language for free.**
  `UrlLinkScanner.scanForLinks()` runs over the raw `sourceText` of any
  file, regardless of `LanguageModule`. There is no
  `detectors/LinkDetector.ts` per language (nor does there need to be),
  unlike `GatewayDetector`. The pattern
  `/\b(?:https?|wss?|ftp):\/\/[^\s'"\`<>)\]]+/g` is anchored to the scheme
  (`://`) on purpose: that is what tells a URL from an ordinary file path,
  without having to understand the language's grammar to know whether that
  text is a string.
- **Second form of match: `path`, for when the scheme lives in a variable.**
  Found in practice: ``
  `${GRAYLOG_HOST}/api/views/search/sync?timeout=${3000}` `` never matches
  the `scheme` pattern, because the source text contains no `://` anywhere:
  the host only exists at runtime. Anchoring the regex better to the scheme
  does not solve this; the scheme simply is not in the text. `PATH_PATTERN`
  (`/\/?[A-Za-z0-9_][\w.-]*(?:\/[A-Za-z0-9_][\w.-]*){2,}\/?/g`) covers this
  case by matching any text shaped like `some/thing/other-thing` (≥3
  segments, ≥2 slashes), exactly what is left of a URL when the host was
  erased by being interpolated. `scanForLinks()` runs both patterns in
  sequence over the same `sourceText`, with `PATH_PATTERN` avoiding any
  range already claimed by the usual `excludeRanges` *and* by the `scheme`
  matches already accepted in this same pass (otherwise the
  "example.com/a/b" inside a full URL would become a second "path" node for
  the same occurrence).
  Explicit and accepted decision: this shape also describes a local file
  path, a front-end route, or (rarer, but real: seen in the test) a chain of
  math divisions without spaces (`a/b/c`). There is no way to tell that
  apart from the text alone, and the project's decision was not to try:
  accept the ambiguity instead of demanding a certainty the regex cannot
  give. What exists is `DetectedLink.matchKind: "scheme" | "path"`, kept in
  `metadata.matchKind` on the node: `"scheme"` is certain (a real URL,
  literal scheme in the text), `"path"` is "probably an external link, but
  we do not know exactly from where". The mark shows up in the details card
  (generic metadata rendering, no dedicated UI) instead of presenting both
  confidences as if they were the same thing. If a later occurrence of the
  same normalized URL appears with a literal scheme somewhere else,
  `GraphBuilder.addLinkNode()` promotes the node from `"path"` to
  `"scheme"`: confidence never goes down, only up. Verified cross-language
  without writing anything new per language: the same
  `${GRAYLOG_HOST}/api/views/search/sync` in TS (template literal) and its
  Python equivalent (f-string) deduplicate into the same
  `link:/api/views/search/sync` node and add up in `occurrenceCount`,
  confirming that the mechanism is still pure raw text, not interpolation
  syntax.
- **The real risk was duplicating what the imports already capture**, and
  the fix is a position filter, not a grammar one. A Deno-style ESM import
  (`import { z } from "https://deno.land/x/zod/mod.ts"`) has a URL inside an
  import string; without care, it would become *two* nodes: a `link` (from
  the regex) and, if the resolver knew how to resolve URLs, a representation
  through the import as well. In practice today's `TsModuleResolver` returns
  `null` for non-relative specifiers without an alias, so that specific case
  did not duplicate, but the general principle (a gateway URL also appears
  as a string literal) was not that lucky. The solution was not to teach
  `UrlLinkScanner` about imports or gateways: that would reopen per-language
  work, the opposite of what this mechanism aims for. Instead,
  `scanForLinks(sourceText, excludeRanges)` receives the ranges already
  produced by `extractImports()` (`ImportSpec.range`, whether or not the
  import was resolved) and by `detectNodes()` (`NodeSpec.range`, the gateway
  targets) and discards any match whose position overlaps one of them
  (`rangesOverlap`, a half-open interval comparison). `Indexer.ts` is what
  builds that list and calls the scanner: the exclusion lives next to the
  orchestration, not inside any `LanguageModule`. Verified empirically with
  a standalone harness running the real pipeline: the `string_fragment`
  ranges that `imports.scm`/`gateway.scm` capture (through `rangeFromNode`)
  match exactly what the regex would match (quotes excluded), so the filter
  is exact, not a per-line approximation.
- **Dedup by normalized URL, not by occurrence.** Unlike the gateway node
  (one node per `file:line:column`, because each call is a distinct event
  worth seeing separately), a link is the same destination no matter how
  many times or where it appears. `GraphBuilder.addLinkNode()` keeps
  `linkNodesByUrl: Map<string, string>` and the node id is
  `link:${normalized}`. The normalization (`normalizeLinkUrl()`) uses the
  global `URL` constructor (available through `lib: ["ES2022", "DOM"]` in
  `tsconfig.json`, with no new dependency) to reduce it to `protocol//host +
  path` without a trailing slash, discarding query string and fragment:
  `?utm_source=...` or `#section-2` should not create sibling nodes of the
  same link. For a `path` match (no scheme/host), `new URL(rawUrl)` throws
  and `normalizeLinkUrl()` takes the fallback: it uses the raw text as the
  key, only trimming the trailing slash, the same reasoning as the scheme
  case, now with no protocol/host to normalize. `metadata.occurrenceCount`
  counts every raw occurrence, including repetitions in the same file; the
  `contains` edges (file → link) are deduplicated separately through
  `linkEdgeKeys`, so two hits of the same URL in the same file do not create
  a duplicate edge, but five different files linking to the same URL create
  five edges. That is how the graph shows "this is referenced from several
  places".
- **`GatewayEnricher` generalized, not duplicated.** The regex →
  `company`/`repository` resolution from `graph.config.json` that already
  existed for gateways now applies to links too, with no new config key: the
  logic became the private helper `enrichNodesOfKind(store, resolver,
  kind)`, and `enrichLinkNodes()` is just `enrichNodesOfKind(store,
  resolver, "link")`. A link to `https://github.com/acme/billing/...` gets
  `metadata.company`/`metadata.repository` the same way a
  `fetch("https://api.acme.com/billing/...")` call would.
- **Its own color (`theme.linkNode`, purple: `--vscode-charts-purple`) and a
  latent bug fixed for free.** The Webview's details card
  (`src/graph/index.ts`) decided the type color and label with a binary
  ternary `kind === "gateway" ? ... : "file"`. It worked while only two
  kinds existed, but it would silently label any `link` node as "file". It
  became `KIND_COLOR`/`KIND_LABEL`, `Record<GraphNodeKind, string>`: besides
  fixing the bug, TypeScript now refuses to compile if a new kind is left
  out of the Record.

## Sharpness when zooming

Node textures are drawn once and then stretched by the zoom. When they were
generated at the node's logical size, zooming in meant stretching a few
pixels, which is why the nodes looked ugly when zoomed. The fix is to
generate them with a high `resolution` (4× for the circle, 8× for the box):
the texture is born with pixels to spare for the maximum zoom and never
needs to be enlarged. The circle went from 128×128 to 512×512 physical
pixels.

The text in rectangle mode had the same problem, since it is scaled together
with the box: `syncLabelResolution()` follows the zoom **in steps** (1x, 2x,
3x…), because changing `Text.resolution` regenerates the label canvas and
doing that on every fraction of scroll would be expensive.

Mipmaps are not an option: `generateTexture` returns a `BaseRenderTexture`,
which forces `MIPMAP_MODES.OFF` in the constructor and silently ignores the
request (checked at runtime: I asked for `POW2` and read `0` back). The cost
is a little shimmer when zoomed far out, where nodes are already dots of a
few pixels.

## Node shape: circle or rectangle

A `select` in the HUD switches between two views that answer different
questions:

- **Circle**: the gravitational view. The radius encodes the degree, so one
  glance shows who is widely imported. The label is the full relative path,
  written below the node.
- **Rectangle**: the diagram view. Boxes with rounded corners, all the same
  size, with **only the file name** inside. It loses the size hint and gains
  flow readability.

Details that cost one iteration each:

- **The box is a single-texture sprite, not one `Graphics` per node.** The
  translucent background and the opaque border are embedded in the texture,
  which lets `tint` color both at once and keeps all nodes in a single draw
  call, the same reason the circle is a sprite. The price is that the box
  has a fixed width; a name that does not fit is cut with an ellipsis,
  measured by `TextMetrics.measureText` (which computes the width without
  creating a texture; testing through `text.text` in a loop would regenerate
  the label canvas on every attempt).
- **The box text follows the zoom**, unlike the circle mode label, which has
  a fixed screen size. The text belongs to the rectangle: if it did not grow
  along, it would overflow when zooming out and get tiny when zooming in.
- **`boxLabel()` only cuts the path of file nodes.** A gateway's label is a
  description (`GET /api/rows`), not a path; cutting at the last slash
  reduced it to "rows".
- **The collision radius is not the drawing radius.** In rectangle mode it
  is half the box width. In circle mode *inside a chain* it is half the
  **label** width: the circles have a radius of a few pixels, but the path
  written below takes more than a hundred, and without this the names in the
  same layer come out written on top of each other (it happened).
- Hit-testing becomes rectangular in box mode: the quadtree searches by half
  the diagonal and the exact test comes afterwards.

## Input: dragging a file, and the full index cache

Indexing the whole repository every time the panel opens is too expensive to
be the default: the test repository has 4,051 files. So the panel **does not
index anything on its own**. It opens in one of two states:

- a full index exists in cache → loads it right away;
- it does not exist → shows the invitation to drag a file.

**Choosing a file** triggers `Indexer.indexFromFile(entry)`, a new and much
cheaper path: instead of scanning the disk, it runs a breadth-first search
**through the import chain itself** starting from the dropped file.
`FileScanner` takes no part: the import graph is what discovers the files.
Only what is reachable from the entry is touched.

### Dragging requires Shift, so it is not the main path

Dragging into a Webview is a fragile interaction in VS Code: **during a drag
the workbench turns off the Webview's `pointer-events`**, so the editor
receives the drop and opens the file. Only with **Shift** held does the
Webview receive the event again; that is what
[microsoft/vscode#209211](https://github.com/microsoft/vscode/pull/209211)
introduced (literal title: *"Pressing Shift re-enables webview during Drag
and Drop Events"*, merged in June 2024).

Since this is impossible to discover alone, Shift is written on screen, both
in the highlight shown during the drag and in the empty state. And the
**main** path became the context menu:

- `explorer/context` and `editor/title/context` → "Delphos: Graph from this
  file" (receives the `Uri` for free, without depending on any of this);
- command palette → "Graph from the active file" and "Index the whole
  workspace".

About reading the drop itself: the Webview is isolated and **has no access
to the real path of a `File` from the operating system**. What works is a
drag coming from inside VS Code, which fills the `dataTransfer` with the
URI. `extractDroppedUri` tries, in this order: `resourceurls` (VS Code's own
format, URI-encoded), `text/uri-list` (standard) and `text/plain`. A drag
that brings no URI ends in a message explaining what to do, instead of
failing silently.

The **cache** (`GraphCache`) writes the result of `indexWorkspace()` to a
JSON file inside `globalStorageUri`, one file per project (named after an
FNV-1a hash of the path). It lives in a file and not in `workspaceState`
because `Memento` is made for small pieces of state and a real graph easily
exceeds a few MB. The envelope carries a version and `projectRoot`: a cache
from another project or an earlier format is discarded, because it would be
displayed as if it belonged to this workspace. Partial graphs (coming from a
drop) are **not** cached: they would overwrite the full index with a slice
of a single chain.

## Details card

Clicking a node **selects** it, it does not open the file: clicking by
accident in a dense graph is easy, and stealing the editor because of that
is hostile. The selection opens a card in the bottom right corner with type,
number of connections, path, line and the indexer metadata (a gateway's
company/repository, for example), plus an "Open file" button, which is the
only path to `node:open`.

Hover still works as a preview of the same highlight; `focusIndex()`
resolves both: the node under the cursor has priority and, failing that, the
selected one applies. Clicking empty space clears the selection, which is
how the card is closed without having to aim at the "×".

All content goes in through `textContent`, never `innerHTML`: label, path
and metadata come from the user's indexed code, and building HTML with that
would be an injection waiting to happen.

## Webview ↔ extension protocol

```
Webview → extension         extension → Webview
  webview:ready               index:start    (label: source of the indexing)
  file:drop  (uri)            index:progress (phase, processed, total, currentFile)
  index:all                   graph:update   (payload: SerializedGraph, entryFilePath?)
  node:open                   index:error
                              graph:empty    (nothing in cache: invitation to drop)
```

`entryFilePath` only exists when the graph came from `indexFile` (dragging a
file or the context menu): it is the absolute path of the file that
originated the indexing. When the graph comes from whole workspace indexing
or is restored from cache, it does not exist. It is the default root of the
tree view (see the "Tree view" section).

`index:progress` feeds the "Preparing the graph (1,275/4,051)…" message. The
total counts **only the files with a `LanguageModule`**, not everything
`FileScanner` found; otherwise the counter would stop well before the end
and look stuck. The `Indexer` reports every 25 files and at that same moment
yields to the event loop (`setImmediate`): parsing is synchronous and,
without that breather, VS Code freezes and the progress messages would only
reach the Webview at the end, which means they would not exist.

`webview:ready` is not ceremony: a `postMessage` sent before the Webview's
`<script>` runs is simply lost. `GraphPanel` keeps the last graph in
`latestGraph` and sends it (again) when the Webview announces itself, which
also makes the panel recover on its own when it is shown again.

`node:open` carries `filePath` + `line`/`column`. The positions come from
tree-sitter, which counts from zero, the same base as `vscode.Position`, so
there is no conversion in between.

## `graph.config.json`

It lives at the root of the **project being indexed**
(`GraphConfig.load(projectRoot)` reads `<projectRoot>/graph.config.json`).
The example already committed at the root of `delphos_seeker` serves both as
a template and as real data for when the extension indexes itself. Format:

```json
{
  "gateways": [
    { "pattern": "regex with optional (?<repository>...)", "company": "acme", "repositoryGroup": "repository" }
  ]
}
```

## Status

**Structural scaffold complete**: the whole directory tree above exists,
with the type contracts (`LanguageModule`, `GraphNode`/`GraphEdge`) and a
good part of the logic that does not depend on external dependencies already
really implemented (not a stub):

- `FileScanner` (scan + simplified .gitignore)
- `IncrementalCache` (content hash)
- `LanguageRegistry`, `GraphStore`, `GraphBuilder`, `GatewayEnricher`
- `GraphConfig` / `GatewayMappingResolver` (reading/validation/regex match)
- `ParserPool`: really uses `web-tree-sitter` (`Parser.init()`,
  `Language.load()` through
  `tree-sitter-wasms/out/tree-sitter-<grammarId>.wasm`, `Language`/`Parser`
  cache per grammarId). Each `LanguageModule` decides the file's `grammarId`
  (`TypeScriptLanguageModule` uses "tsx" for `.tsx` and "typescript" for
  `.ts`). It ran for real in the user's VS Code and hit a real ABI incident
  (see below), **fixed and confirmed**: the full indexing produced 4,051
  nodes and 9,048 edges.
- `TsAliasResolver` / `TsModuleResolver` (TS import resolution: relative +
  tsconfig aliases; node_modules missing)
- `PyModuleResolver` (Python import resolution: relative + absolute inside
  the project; site-packages/venv missing)
- `FileWatcher` (through `vscode.workspace.createFileSystemWatcher`)
- `TsImportExtractor` / `PyImportExtractor` / `typescript` and `python`
  `detectors/GatewayDetector`: all of them really run now. They compile the
  matching `.scm` query against `tree.language` (through
  `scmUtils.createQueryGetter`, cached per `Language`) and convert the
  captures (`query.captures(tree.rootNode)`) into
  `ImportSpec[]`/`NodeSpec[]`, using `Node.startPosition`/`endPosition` for
  the `CodeRange`. The `.scm` queries are embedded in the bundle at build
  time (esbuild `loader: {".scm": "text"}`, see `indexer/scm.d.ts`), so they
  do not depend on reading a file from disk at runtime.
- `GraphPanel` orchestrates the flow end to end: calls the `Indexer`, keeps
  the graph, talks to the Webview through the protocol above and opens the
  clicked node's file in the editor.
- `GraphRenderer` / `ForceLayout` / `Viewport` / `theme`: rendering with
  PixiJS + d3-force is implemented, together with zoom, pan, node dragging
  (pinning `fx`/`fy` and reheating the simulation), neighbor highlight on
  hover and click opening the file. **Clean type check across the project;
  running it for real is still missing** (it depends on `npm install` for
  `d3-force`, see Environment notes).

**Still an explicit TODO in the code**:

- Go support: the structure exists, the logic does not
- Import resolution through `node_modules` (TS) and site-packages/venv
  (Python)

The `.scm` queries (grammar node/field names) were written from general
knowledge of the tree-sitter-javascript/typescript/python grammars, not
verified line by line against the real `.wasm`. If one does not compile
against the installed grammar, `new Query(...)` throws a descriptive error
pointing at the problem (through `describeError` in `GraphPanel`, see the
incident below).

## Incident: ABI mismatch between `web-tree-sitter` and `tree-sitter-wasms`

Real debugging history, because it is worth recording:

1. The user's first attempt: `web-tree-sitter@0.22.6` still installed (old
   version, nested `Parser.Language.load(...)` API) against the `ParserPool`
   written for the new API (`import { Parser, Language } from
   "web-tree-sitter"`) → `Parser.init()` broke with `Cannot read properties
   of undefined (reading 'init')`, because `Parser` came back `undefined`
   from the require. Fixed by actually running `npm install`.
2. Second attempt: `npm install` worked (`web-tree-sitter@0.26.12` +
   `tree-sitter-wasms@0.1.13` installed), but `Delphos: failed to index ()`,
   an **empty** message. I reproduced it by running a standalone Node script
   directly in the user's environment (through a remote bridge, without
   needing VS Code) calling `Parser.init()` → `Language.load(wasmPath)` with
   the same arguments as `ParserPool`. The real error (with the full stack,
   somewhat hidden by the empty message in the VS Code notification) was:

   ```
   Error
       at failIf (.../web-tree-sitter/web-tree-sitter.cjs:442)
       at getDylinkMetadata (.../web-tree-sitter.cjs:459)
       at Object.loadWebAssemblyModule (.../web-tree-sitter.cjs:783)
       at Language.load (.../web-tree-sitter.cjs:3177)
   ```

   Cause: since `0.26.1`, `web-tree-sitter` expects each `.wasm` grammar to
   be a WASM "side module" with a `dylink.0` section (Emscripten's dynamic
   linking architecture, to share the runtime between grammars). The
   `typescript` `.wasm` that ships in `tree-sitter-wasms@0.1.13` was built
   with an older `tree-sitter-cli`, without that section → `Language.load`
   rejects the file, and `web-tree-sitter`'s internal `new Error(message)`
   is called **without** the `message` argument in that specific code path,
   hence the empty notification (their bug, not ours). Confirmed as a known
   problem and not a bug of ours through
   [tree-sitter/tree-sitter#5171](https://github.com/tree-sitter/tree-sitter/issues/5171),
   whose recommendation is to pin `web-tree-sitter` to `^0.25.10` (still
   compatible with grammar `.wasm` files in the old format).
3. Fix applied: `web-tree-sitter` downgraded from `^0.26.0` to `^0.25.10` in
   `package.json`. The API (named `Parser`/`Language`/`Query`,
   `Tree.language`) is already the same in `0.25.x`, so no
   `ParserPool`/extractor code had to change, only the pinned version. I
   also made `GraphPanel` more defensive (`describeError`) so it does not
   show an empty notification again if another error without `.message`
   appears: it falls back to `.stack`/`.name`/`String(error)`.

**Tip for debugging this without reopening VS Code on every attempt**: a
standalone Node script running `Parser.init()` + `Language.load(...)`
directly in the terminal, inside the project folder (so `require` finds
`node_modules`), reproduces the same code path as `ParserPool` without
needing F5, which is much faster to iterate on.

**Outcome**: with `web-tree-sitter@0.25.10` installed, the indexing ran to
the end (4,051 nodes, 9,048 edges). Incident closed.

## Incident: blank screen (PixiJS + CSP) and 2fps on the edges

When running the renderer for the first time, the panel "loaded forever". I
reproduced the Webview bundle in a headless Chromium, with the same CSP, a
stubbed `acquireVsCodeApi` and a synthetic graph of 4,051 nodes / 9,048
edges. It is the same trick as in the previous incident: testing outside VS
Code is much faster than pressing F5 on every attempt. Two distinct problems
showed up.

**1. `unsafe-eval` (the cause of the blank screen).** PixiJS builds the
function that synchronizes shader uniforms with `new Function(...)`. The
Webview's CSP does not allow `unsafe-eval`, so the `Application` constructor
died with:

```
Current environment does not allow unsafe-eval,
please use @pixi/unsafe-eval module to enable support.
```

Since this happens before any pixel, the symptom was a silent panel. Fix:
the `@pixi/unsafe-eval` dependency and `install({ ShaderSystem })` at the
top of `GraphRenderer.ts`, before any `Application`. The alternative was
adding `'unsafe-eval'` to our CSP, which was rejected: the extension indexes
third-party code, and keeping `default-src 'none'` without eval is a defense
worth the cost of a 2 KB dependency.

Along with the fix, `handleGraph` now wraps `renderGraph` in a try/catch
that shows the error in place of the placeholder. A rendering failure should
never again look like "loading forever".

**2. The edges cost 2fps.** With rendering unblocked, the graph ran at 2fps.
I isolated it by measuring three shapes of the same graph:

| nodes | edges | fps |
|---:|---:|---:|
| 4,051 | 9,048 | 2 |
| 4,051 | 200 | 14 |
| 300 | 9,048 | 1 |

In other words, the cost came from the **edges**, not from the number of
nodes. Reason: each `moveTo`/`lineTo` pair in a PixiJS `Graphics` becomes an
independent `Polygon`, so `clear()` + redraw on every frame allocated ~9
thousand objects per frame and rebuilt all the geometry. It was replaced by
a `Mesh` with `DRAW_MODES.LINES` over a fixed-capacity `Float32Array`,
rewritten in place. The hover highlight became a second mesh that draws only
the incident edges, controlled by `mesh.size`.

After that, JS per frame dropped to ~27 ms with 4,051 nodes (measured by
instrumenting `requestAnimationFrame`), which leaves comfortable room for
30–40fps. The fps seen in the test container is still low because WebGL
there is software (swiftshader) and rasterizing 9 thousand lines dominates;
on a real GPU that cost disappears.

**A UX detail along the way**: building the renderer blocks the thread for a
moment, and the browser does not repaint during that time, so the "Drawing N
nodes…" message never showed up. Solved by delaying `renderGraph` by two
`requestAnimationFrame` calls.

## Environment notes

- `web-tree-sitter`/`tree-sitter-wasms` are `external` in esbuild (not
  bundled), so they depend on `node_modules` being present next to
  `dist/extension.js`. This already works naturally when running through F5
  (the Extension Development Host uses the project folder directly). For
  packaging with `vsce package`, `.vscodeignore` was already adjusted not to
  exclude `node_modules/web-tree-sitter/**` and
  `node_modules/tree-sitter-wasms/**` (the rest of `node_modules` stays out
  of the `.vsix`, as before).
- ~~The `.scm` files (tree-sitter queries) have to be read at runtime~~:
  solved, they become text embedded in the bundle through esbuild's `loader:
  {".scm": "text"}` (they no longer depend on `indexer/**` being present in
  the `.vsix`).
- ~~`npm install` pending~~: solved, `@pixi/unsafe-eval`, `d3-force` and
  `@types/d3-force` are installed in the real repository's `node_modules`
  (through a remote bridge). `npm run compile` and `npm run build` run clean
  there. This sandbox environment (where most of the editing happens) still
  has no access to the npm registry, so the type check/build of each change
  is always verified in the real repository, through the remote bridge, not
  here.
- A `_to_delete/` folder was left at the root of the repo with transfer and
  diagnostic files used during development through the remote bridge (the
  bridge cannot delete files). It can be removed by hand at any time.
- There was an orphan `.git/index.lock` in `delphos_seeker`, left by an
  earlier `git status` check through the remote bridge (the bridge cannot
  delete files). If it has not been removed by hand yet, git commands will
  hang until it is deleted.
- There has been no initial commit of the files in the repo yet.

## Roadmap (next steps)

1. ~~Add `web-tree-sitter` + the TypeScript and Python `.wasm` files,
   implement `ParserPool.parse()`.~~ ✅ done.
2. ~~Implement `TsImportExtractor`/`PyImportExtractor` and each language's
   `GatewayDetector` running the `.scm` queries.~~ ✅ done and validated in
   the user's VS Code (4,051 nodes, 9,048 edges).
3. ~~Add `pixi.js` + a force-directed lib and implement `renderGraph()`.~~ ✅
   implemented and verified in a headless Chromium with a synthetic graph of
   4,051 nodes: it draws, highlights neighbors on hover and emits
   `node:open` on click.
4. ~~Graph interactivity: zoom, pan, node dragging, clicking a node opens
   the matching file in the editor.~~ ✅ implemented together with item 3,
   plus neighbor highlight on hover.
5. ~~Drag and drop a file to index from it, full index cache and node
   details card.~~ ✅ done.
6. ~~Search bar filtering by the import chain.~~ ✅ done (`FlowFilter` +
   `GraphRenderer.applyFilter`), with a hierarchical layout and
   circle/rectangle switching.
7. ~~Tree view: rectangles without physics, from top to bottom, starting
   from the selected file.~~ ✅ done: "Tree"/"Graph" select in the HUD, tree
   as the default (`ForceLayoutOptions.staticLayout`,
   `FlowFilter.filterFromRootIds`/`findEntryPoints`).
8. ~~90° elbow edges in the tree, and search becoming a color mark instead
   of reindexing/changing the layout.~~ ✅ done:
   `writeElbow()`/`edgeSegments` in `GraphRenderer` (tree only) and
   `searchHighlight`/`applyFilter()` rewritten so they no longer call
   `buildScene()` (see "Search by import chain" and "90° elbow edges").
9. ~~"Link" nodes: detect literal URLs by regex (cross-language, no AST),
   excluding what imports/gateways already capture, with dedup by normalized
   URL.~~ ✅ done: `UrlLinkScanner` + `GraphBuilder.addLinkNode()` +
   `GatewayEnricher.enrichLinkNodes()` (see "External link nodes").
10. Incremental reindexing wired to `FileWatcher` (the class exists, but
    nobody instantiates it yet; today the graph is only built when the panel
    opens).
11. Import resolution through `node_modules` (TS) and site-packages/venv
    (Python).
12. Go support (`GoImportExtractor`, `GoModuleResolver` through `go.mod`).
