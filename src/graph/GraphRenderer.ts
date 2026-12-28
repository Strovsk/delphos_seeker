import { install as installUnsafeEvalPatch } from "@pixi/unsafe-eval";
import {
  Application,
  Buffer as PixiBuffer,
  Container,
  DRAW_MODES,
  Geometry,
  Graphics,
  Mesh,
  MeshMaterial,
  ShaderSystem,
  Sprite,
  Text,
  TextMetrics,
  TextStyle,
  Texture,
} from "pixi.js";
import {
  FLOW_ROOT_FLAG,
  filterByImportFlow,
  filterFromRootIds,
  findEntryPoints,
  type FlowFilterOutcome,
} from "./FlowFilter";
import { ForceLayout, type LayoutNode } from "./ForceLayout";
import { frameworkRoleColor } from "./frameworkRoleColors";
import { nodeTags } from "./frameworkTags";
import { readTheme, type GraphTheme } from "./theme";
import { Viewport } from "./Viewport";
import type { FrameworkId } from "../../indexer/frameworks/FrameworkClassifier";
import type { SerializedGraph } from "./types";

/**
 * **Required before instantiating any `Application`.**
 *
 * By default PixiJS builds the function that synchronizes shader uniforms with
 * `new Function(...)`. The CSP of the VS Code Webview does not allow
 * `unsafe-eval`, so the renderer constructor dies with "Current environment
 * does not allow unsafe-eval" and, since that happens before any pixel is
 * drawn, the symptom is a screen that stays blank forever.
 *
 * `@pixi/unsafe-eval` replaces that path with an interpreted version (no eval).
 * The alternative would be adding `'unsafe-eval'` to our CSP, which was
 * rejected: the extension indexes third-party code, and `default-src 'none'`
 * without eval is a defense worth keeping.
 */
installUnsafeEvalPatch({ ShaderSystem });

export interface GraphRendererCallbacks {
  /**
   * Click (without dragging) on a node, or on empty space (`undefined`).
   *
   * A click **selects**, it does not open: opening the file is an action of the
   * details card. Clicking a node in a dense graph is easy to do by accident,
   * and stealing the editor because of that is hostile.
   */
  onSelectNode?: (node: LayoutNode | undefined) => void;
  /**
   * Initial view. "tree" is the requested default: a diagram of rectangles
   * without physics, from top to bottom.
   */
  initialView?: ViewMode;
  /**
   * Node that anchors the tree when there is no active search, usually the file
   * that originated the indexing (`indexFromFile`). Without it, the tree uses
   * the entry points of the graph (see `FlowFilter.findEntryPoints`).
   */
  initialTreeRootId?: string;
}

/**
 * "graph" is the usual gravitational view (force + the chosen node shape).
 * "tree" is the static diagram: always rectangles, always stacked by depth from
 * a root, with no force acting (see `ForceLayoutOptions.staticLayout`).
 */
export type ViewMode = "graph" | "tree";

/**
 * Radius, in pixels, of the white circle generated only once and reused as the
 * texture of every node. Large enough for the biggest node not to look jagged
 * when zooming in.
 */
const NODE_TEXTURE_RADIUS = 64;

/**
 * Cap on labels drawn at the same time. Each PixiJS `Text` carries its own
 * canvas texture, so drawing thousands would be expensive in draw calls; the
 * pool below recycles a fixed number of them.
 */
const MAX_LABELS = 140;

/**
 * Below this zoom the labels are hidden: they would be unreadable and only
 * clutter the overview of the graph.
 */
const LABEL_MIN_SCALE = 0.55;

/**
 * Slack (in screen pixels) added to the node radius in hit-testing, so small
 * nodes do not demand surgical mouse precision.
 */
const HIT_SLOP = 6;

/**
 * Maximum movement, in pixels, between pointerdown and pointerup for the
 * gesture to still count as a click and not a drag.
 */
const CLICK_SLOP = 4;

const MAX_NODE_RADIUS = 22;

/**
 * Opacity of the edges at rest and when dimmed by the highlight of a node under
 * the cursor.
 */
const EDGE_ALPHA = 0.2;
const EDGE_ALPHA_DIMMED = 0.05;
const EDGE_ALPHA_CHAIN = 0.5;

/**
 * Node shape. "circle" is the gravitational view (size tells a story: the
 * bigger, the more imported). "rect" is the diagram view: boxes of equal size
 * with the file name inside.
 */
export type NodeShape = "circle" | "rect";

/** Box dimensions in rectangle mode, in world units. */
const RECT_WIDTH = 132;
const RECT_HEIGHT = 30;
const RECT_CORNER = 8;
/** Inner margin reserved for the text inside the box. */
const RECT_TEXT_PADDING = 14;

const LABEL_FONT_SIZE = 11;

/**
 * Resolution of the node textures.
 *
 * The texture is drawn once and then stretched by the zoom. If generated at the
 * node's logical size, zooming in means stretching a few pixels and the result
 * is a blur: that was the cause of the ugly nodes when zoomed. By multiplying
 * the resolution, the texture is born with pixels to spare for the maximum zoom
 * and never needs to be enlarged.
 *
 * Mipmaps are not an option here: `generateTexture` returns a
 * `BaseRenderTexture`, which forces `MIPMAP_MODES.OFF` in the constructor and
 * silently ignores the request (checked at runtime). In practice this costs a
 * little shimmer when zoomed far out, where nodes are already dots of a few
 * pixels.
 */
const NODE_TEXTURE_RESOLUTION = 4;
const RECT_TEXTURE_RESOLUTION = 8;

/**
 * Thickness of the interaction ring (hover/selection/search), in pixels of the
 * circle's source texture (`NODE_TEXTURE_RADIUS`). Proportional to the node
 * radius, not an absolute world value: the ring sprite uses the same scale as
 * the fill sprite (`node.radius / NODE_TEXTURE_RADIUS`), so a fixed thickness
 * in texture pixels guarantees a similar relative visual weight on small and
 * large nodes, instead of vanishing on one and dominating the other.
 */
const RING_STROKE_CIRCLE_PX = 10;
/**
 * Ring thickness in rectangle mode, directly in world units: the box does not
 * scale with the node degree, so there is no proportion to keep.
 */
const RING_STROKE_RECT = 4;

/**
 * Cap on label resolution. Since the text in rectangle mode is scaled together
 * with the box, it also blurs when zoomed in; the resolution follows the zoom
 * in steps so the texture is not regenerated on every fraction of scroll.
 */
const MAX_LABEL_RESOLUTION = 4;

/**
 * Vertical distance between layers when the chain is shown as a hierarchy. It
 * has to fit the box height and still let the edge breathe.
 */
const LEVEL_GAP = 128;

/**
 * Horizontal space between neighboring boxes in the tree view. Larger than in
 * the simulated hierarchical mode because here there is no repulsion to push
 * apart boxes that the column arithmetic placed too close.
 */
const TREE_COLUMN_SPACING = RECT_WIDTH + 24;

/**
 * Cap on automatic roots in the tree view when there is neither a selected file
 * nor an active search (see `FlowFilter.findEntryPoints`). Without a cap, a
 * whole workspace graph with no clear starting point would become a forest of
 * hundreds of tiny trees.
 */
const TREE_MAX_AUTO_ROOTS = 24;

/**
 * Number of line segments per edge. A straight line is 1 segment (2 vertices);
 * the 90° elbow of the tree view is 3 (vertical → horizontal → vertical, see
 * `writeElbow`). Only the static layout uses the elbow; the search chain (now
 * just a mark, see `searchHighlight`) and the free graph keep straight lines.
 */
const EDGE_SEGMENTS_STRAIGHT = 1;
const EDGE_SEGMENTS_ELBOW = 3;

/**
 * Renders the graph with PixiJS (WebGL) and handles all the interaction.
 *
 * Decisions worth recording:
 *
 * - **A single animation loop.** d3-force's internal timer stays off; this
 *   renderer calls `layout.tick()` inside its own `requestAnimationFrame`.
 *   Besides avoiding two concurrent loops, this allows rendering *only when
 *   something changed* (`needsRender`), instead of burning GPU at 60fps on a
 *   still graph.
 * - **Hit-testing through d3's quadtree, not through PixiJS.** Keeping
 *   thousands of interactive sprites would force Pixi to test each one on every
 *   event; `simulation.find()` solves the same thing in O(log n) and lets the
 *   sprites be "dumb", fully batched objects.
 * - **One texture for all nodes.** A white circle is generated once and each
 *   node is a tinted (`tint`) and scaled `Sprite`, so all nodes fit in a single
 *   draw call.
 * - **Edges as a `DRAW_MODES.LINES` `Mesh`, not as `Graphics`.** This was the
 *   difference between 2fps and a usable graph. Each `moveTo`/`lineTo` pair in
 *   a `Graphics` becomes a separate `Polygon`, so redrawing 9 thousand edges
 *   per frame allocated 9 thousand objects and rebuilt all the geometry on
 *   every frame. The `Mesh` uses a fixed `Float32Array` (2 vertices per edge)
 *   rewritten in place and sent to the GPU in a single upload, with no
 *   allocation and no per-shape processing. As a bonus, `LINES` keeps the
 *   hairline thickness at any zoom, which is exactly the look of the Obsidian
 *   graph.
 * - **Labels outside `world`.** They live on the stage, in screen coordinates,
 *   so the font size does not vary with the zoom.
 * - **The view ("graph"/"tree") is orthogonal to node shape and to search.**
 *   `computeVisibleGraph()` decides the subgraph (tree root > whole graph;
 *   search no longer takes part, see the next item) and `buildScene()` decides
 *   how to draw it (force vs. static layout, see
 *   `ForceLayoutOptions.staticLayout`). Mixing the two decisions in a single
 *   function is how the former search-only `hierarchical` became a tangle once
 *   it gained a second reason to exist.
 * - **Search marks, it does not filter.** `applyFilter()`/`clearFilter()` no
 *   longer touch `computeVisibleGraph()` nor call `buildScene()`: they only
 *   fill/clear `searchHighlight` and repaint nodes and edges already in the
 *   scene. The chosen view (graph or tree, with the layout already running)
 *   stays exactly as it was; it only gains color.
 */
export class GraphRenderer {
  private readonly app: Application;
  private readonly world = new Container();
  private readonly edgeLayer = new Container();
  private readonly nodeLayer = new Container();
  /**
   * Interaction rings, in their own layer above `nodeLayer`, so the ring is
   * always drawn over the node fill, never under it.
   */
  private readonly ringLayer = new Container();
  private readonly labelLayer = new Container();

  // These depend on the graph in the scene: they are recreated by
  // `buildScene()` whenever a filter changes the displayed subgraph.
  private edgePositions!: Float32Array;
  private edgeBuffer!: PixiBuffer;
  private edgeMesh!: Mesh<MeshMaterial>;
  private highlightPositions!: Float32Array;
  private highlightBuffer!: PixiBuffer;
  private highlightMesh!: Mesh<MeshMaterial>;

  private readonly viewport: Viewport;
  private layout!: ForceLayout;
  /**
   * The whole graph, unfiltered, kept so the search can be redone or cleared
   * without a new indexing run.
   */
  private readonly fullGraph: SerializedGraph;
  private activeQuery = "";
  /**
   * Nodes marked by the current search (root + reached chain), or `undefined`
   * with no active search. Unlike the former `activeQuery`, this does not
   * influence which subgraph is in the scene, only the color of nodes and edges
   * already drawn (see `baseTint`/`applyHighlight`/`drawHighlightedEdges`).
   */
  private searchHighlight: { rootIds: Set<string>; reachedIds: Set<string> } | undefined;
  /**
   * Framework chosen in the HUD's third select, or `undefined` with none
   * selected ("None"). Purely a repaint preference:
   * `node.metadata.frameworkRoles` was already computed for the three
   * frameworks during indexing (see `FrameworkRegistry`), so changing this
   * never reprocesses anything, it only changes the color `baseTint()` returns
   * (same pattern as `searchHighlight`/`applyHighlight`).
   */
  private activeFramework: FrameworkId | undefined;
  /**
   * Tag filter of the collapsible panel in the top right corner:
   * multi-selection with OR semantics (`matchAll: false`, default) or AND
   * (`matchAll: true`), and two ways to apply it: fading the nodes outside the
   * filter (`hideNonMatching: false`, default, same scheme as
   * `searchHighlight`) or really hiding them (`hideNonMatching: true`). In both
   * cases the scene is never rebuilt: only `sprite.alpha`/`sprite.visible`
   * change (see `applyHighlight`), and hit-testing/edges/labels treat a hidden
   * node as if it did not exist (`nodeVisible`), without taking it out of the
   * underlying simulation.
   */
  private tagFilter: { tags: Set<string>; matchAll: boolean; hideNonMatching: boolean } | undefined;
  /**
   * What is in the scene now: the whole graph or the anchored subgraph of the
   * tree. Kept so that changing the node shape does not require recomputing the
   * view.
   */
  private currentGraph: SerializedGraph;
  /**
   * Segments per edge in the current scene: 1 (straight) or 3 (90° elbow),
   * decided in `buildScene()` by `staticRequested()`. See
   * `EDGE_SEGMENTS_STRAIGHT`/`EDGE_SEGMENTS_ELBOW`.
   */
  private edgeSegments: number = EDGE_SEGMENTS_STRAIGHT;
  private readonly theme: GraphTheme;
  private readonly callbacks: GraphRendererCallbacks;

  /** "graph" (gravitational) or "tree" (static diagram). See `ViewMode`. */
  private view: ViewMode;
  /**
   * Node that anchors the tree when there is no active search. Fixed at
   * construction: the only way to change it is loading a new graph (which
   * already creates a new `GraphRenderer`, see `renderGraph` in `index.ts`).
   */
  private readonly treeRootId: string | undefined;

  private readonly circleTexture: Texture;
  private readonly rectTexture: Texture;
  /**
   * Interaction ring textures: only the border (no fill), aligned to the
   * outside of the same outline as the fill sprite (see
   * `createCircleRingTexture`/`createRectRingTexture`). Color and opacity are
   * decided per node in `ringTint()`; the texture itself is neutral (white),
   * like the fill ones.
   */
  private readonly circleRingTexture: Texture;
  private readonly rectRingTexture: Texture;
  private readonly labelStyle: TextStyle;
  private shape: NodeShape = "circle";
  private sprites: Sprite[] = [];
  /**
   * One ring sprite per node, parallel to `sprites` (same index). Kept separate
   * from the fill on purpose: that is what allows coloring the border without
   * touching the fill's `tint` (see
   * `spec/proposals/interaction-color-layer.md`). Invisible (`alpha: 0`) on
   * every node without hover/selection/search.
   */
  private ringSprites: Sprite[] = [];
  private readonly labelSlots = new Map<number, Text>();
  private readonly labelPool: Text[] = [];

  private readonly host: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly resizeObserver: ResizeObserver;

  private hovered: LayoutNode | undefined;
  private selected: LayoutNode | undefined;
  private labelResolution = 1;
  private dragging: LayoutNode | undefined;
  private pointerDownNode: LayoutNode | undefined;
  private panning = false;
  private pointerStart = { x: 0, y: 0 };
  private lastPointer = { x: 0, y: 0 };

  private needsPositionSync = true;
  private needsLabelSync = true;
  private needsRender = true;
  private alive = true;

  constructor(host: HTMLElement, graph: SerializedGraph, callbacks: GraphRendererCallbacks = {}) {
    this.host = host;
    this.callbacks = callbacks;
    this.theme = readTheme();
    this.fullGraph = graph;
    // "tree" is the requested default: when the panel opens, the first thing
    // you see is the static diagram, not the gravitational graph.
    this.view = callbacks.initialView ?? "tree";
    this.treeRootId = callbacks.initialTreeRootId;
    this.currentGraph = graph;

    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);

    this.app = new Application({
      width,
      height,
      backgroundColor: this.theme.background,
      backgroundAlpha: this.theme.backgroundAlpha,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
      // The loop is ours (see the class comment).
      autoStart: false,
    });

    this.canvas = this.app.view as unknown as HTMLCanvasElement;
    this.canvas.style.display = "block";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.style.touchAction = "none";
    host.appendChild(this.canvas);

    this.world.addChild(this.edgeLayer);
    this.world.addChild(this.nodeLayer);
    this.world.addChild(this.ringLayer);
    this.app.stage.addChild(this.world);
    // labelLayer goes directly on the stage: screen coordinates, no zoom.
    this.app.stage.addChild(this.labelLayer);

    this.viewport = new Viewport(this.world);
    this.circleTexture = this.createCircleTexture();
    this.rectTexture = this.createRectTexture();
    this.circleRingTexture = this.createCircleRingTexture();
    this.rectRingTexture = this.createRectRingTexture();
    this.labelStyle = new TextStyle({
      fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Ubuntu, sans-serif",
      fontSize: LABEL_FONT_SIZE,
      fill: this.theme.label,
    });

    // The first scene already respects the initial view: if it is "tree", it
    // starts directly in the anchored diagram (selected file or entry points),
    // instead of building the whole graph and switching scenes a moment later.
    this.currentGraph = this.computeVisibleGraph();
    this.buildScene(this.currentGraph);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(host);
    this.attachInput();

    requestAnimationFrame(this.frame);
  }

  // ---------------------------------------------------------------- API

  /**
   * Marks the import chain starting from the files that match `query` (see
   * FlowFilter): paints the root and the reached nodes, without rebuilding the
   * scene. The view on display (graph or tree, with the layout already running)
   * does not change, only the color.
   *
   * The search used to reindex the scene into a hierarchical subgraph; that was
   * abandoned on purpose. Switching layouts on every keystroke was disruptive,
   * and marking by color already answers "where is the chain?" without taking
   * the rest of the graph off the screen.
   */
  applyFilter(query: string): FlowFilterOutcome {
    const outcome = filterByImportFlow(this.fullGraph, query);

    // With no result, the current mark is kept on purpose: erasing everything
    // on each keystroke that does not match anything yet would be worse than
    // keeping the last valid mark and saying so in the HUD.
    if (outcome.matchCount > 0) {
      this.activeQuery = query;
      const rootIds = new Set<string>();
      const reachedIds = new Set<string>();
      for (const node of outcome.graph.nodes) {
        reachedIds.add(node.id);
        if (node.metadata?.[FLOW_ROOT_FLAG] === true) rootIds.add(node.id);
      }
      this.searchHighlight = { rootIds, reachedIds };
      this.applyHighlight();
      this.drawEdges();
      this.needsRender = true;
    }

    return outcome;
  }

  /**
   * Switches the node shape between circle and rectangle. Rebuilds the scene
   * because the texture, the sprite scale, the collision radius and the label
   * content all change together.
   *
   * In the tree view the preference is only stored, not applied: there the
   * shape is always a rectangle (see `effectiveShape`), but the chosen value
   * has to survive for when the user goes back to "Graph".
   */
  setNodeShape(shape: NodeShape): void {
    if (shape === this.shape) return;
    this.shape = shape;
    if (this.view === "graph") this.setGraph(this.currentGraph);
  }

  /**
   * Switches between the gravitational view and the static tree. See
   * `ViewMode`.
   */
  setViewMode(view: ViewMode): void {
    if (view === this.view) return;
    this.view = view;
    this.setGraph(this.computeVisibleGraph());
  }

  /**
   * Switches the active framework in the HUD (or `undefined` for "None"). It
   * only repaints: `node.metadata.frameworkRoles` has been computed since
   * indexing for the three frameworks (see `FrameworkRegistry`), so there is no
   * scene to rebuild and no data to fetch again, the same pattern as
   * `applyFilter`/`clearFilter` for the search mark.
   */
  setFramework(framework: FrameworkId | undefined): void {
    if (framework === this.activeFramework) return;
    this.activeFramework = framework;
    this.applyHighlight();
    this.needsRender = true;
  }

  /**
   * Clears the search mark (color back to normal). It does not touch the scene:
   * there is nothing to undo there, since the search never touched it.
   */
  clearFilter(): void {
    if (!this.activeQuery) return;
    this.activeQuery = "";
    this.searchHighlight = undefined;
    this.applyHighlight();
    this.drawEdges();
    this.needsRender = true;
  }

  /**
   * Every tag present in the loaded graph, in the same scope shown today in the
   * details card (`nodeTags`): `#file`/`#gateway`/`#link` always, and
   * `#<framework>_<role>` only for the framework active in the HUD now, not for
   * all of them at once. Source of the filter panel's autocomplete.
   */
  availableTags(): string[] {
    const tags = new Set<string>();
    for (const node of this.fullGraph.nodes) {
      const roles = node.metadata?.frameworkRoles as Partial<Record<FrameworkId, string>> | undefined;
      for (const tag of nodeTags(node.kind, roles, this.activeFramework)) tags.add(tag);
    }
    return Array.from(tags).sort();
  }

  /**
   * Applies the panel's tag filter. Same spirit as `applyFilter` (search): it
   * does not rebuild the scene, it only repaints what is already drawn. The
   * difference is that here the user chooses, through the "hide the rest"
   * switch, between fading the nodes outside the filter or really hiding them
   * (see `tagFilter`/`nodeVisible`).
   */
  applyTagFilter(tags: string[], options: { matchAll: boolean; hideNonMatching: boolean }): void {
    if (tags.length === 0) {
      this.clearTagFilter();
      return;
    }
    this.tagFilter = {
      tags: new Set(tags),
      matchAll: options.matchAll,
      hideNonMatching: options.hideNonMatching,
    };
    this.applyHighlight();
    this.drawEdges();
    this.needsLabelSync = true;
    this.needsRender = true;
  }

  /**
   * Clears the tag filter: every node shows up again, with no color or alpha
   * coming from it.
   */
  clearTagFilter(): void {
    if (!this.tagFilter) return;
    this.tagFilter = undefined;
    this.applyHighlight();
    this.drawEdges();
    this.needsLabelSync = true;
    this.needsRender = true;
  }

  /**
   * `true` if the node matches the tag filter active now (or if there is no
   * filter, in which case every node "matches"). AND/OR is decided by
   * `tagFilter.matchAll`.
   */
  private nodeMatchesTagFilter(node: LayoutNode): boolean {
    if (!this.tagFilter) return true;
    const roles = node.metadata?.frameworkRoles as Partial<Record<FrameworkId, string>> | undefined;
    const nodeTagList = nodeTags(node.kind, roles, this.activeFramework);
    const wanted = this.tagFilter.tags;
    return this.tagFilter.matchAll
      ? Array.from(wanted).every((tag) => nodeTagList.includes(tag))
      : Array.from(wanted).some((tag) => nodeTagList.includes(tag));
  }

  /**
   * `false` only when the tag filter is in "hide the rest" mode and the node
   * does not match. Used by hit-testing (`nodeAt`), edges
   * (`drawEdges`/`drawHighlightedEdges`) and labels (`updateLabels`) to treat
   * the node as if it did not exist in the scene, without really taking it out
   * of the underlying simulation (physics keeps running for it; it is just
   * neither drawn nor reachable by click).
   *
   * In the default mode (fading) this is always `true`: the node stays
   * clickable and drawn, only with a lower `alpha` (see `applyHighlight`).
   */
  private nodeVisible(node: LayoutNode): boolean {
    return !this.tagFilter?.hideNonMatching || this.nodeMatchesTagFilter(node);
  }

  private setGraph(graph: SerializedGraph): void {
    this.currentGraph = graph;
    this.disposeScene();
    this.buildScene(graph);
  }

  /**
   * Decides the subgraph to display from the current view. Search no longer
   * takes part in that decision (see `applyFilter`):
   *
   *   1. In the tree view, anchors on the selected file (`treeRootId`) or,
   *      failing that, on the entry points of the whole graph.
   *   2. In the graph view, it is the whole graph.
   */
  private computeVisibleGraph(): SerializedGraph {
    if (this.view === "tree") {
      const roots = this.treeRootId
        ? [this.treeRootId]
        : findEntryPoints(this.fullGraph, TREE_MAX_AUTO_ROOTS);
      if (roots.length > 0) return filterFromRootIds(this.fullGraph, roots).graph;
    }

    return this.fullGraph;
  }

  /** Fits the whole graph in the viewport again. */
  fit(): void {
    this.viewport.fit(this.layout.bounds(), this.screenWidth, this.screenHeight);
    this.needsLabelSync = true;
    this.needsRender = true;
  }

  /** Clears the selection (used by the card's close button). */
  clearSelection(): void {
    this.select(undefined);
  }

  private select(node: LayoutNode | undefined): void {
    if (node === this.selected) {
      // Clicking the same node again must not flicker the scene, but the card
      // may have been closed, so it is worth notifying the listener again.
      this.callbacks.onSelectNode?.(node);
      return;
    }

    this.selected = node;
    this.applyHighlight();
    this.drawEdges();
    this.needsLabelSync = true;
    this.needsRender = true;
    this.callbacks.onSelectNode?.(node);
  }

  /**
   * Reheats the simulation ("rearrange" button). Does nothing in the static
   * tree: with no force at all, there is nothing to rearrange.
   */
  reheat(): void {
    if (this.layout.staticLayout) return;
    this.layout.reheat(0.6);
  }

  destroy(): void {
    this.alive = false;
    this.resizeObserver.disconnect();
    this.detachInput();
    this.layout.destroy();
    this.circleTexture.destroy(true);
    this.rectTexture.destroy(true);
    this.circleRingTexture.destroy(true);
    this.rectRingTexture.destroy(true);
    this.app.destroy(true, { children: true });
  }

  // ------------------------------------------------------------- Setup

  /**
   * Builds everything that depends on the graph: simulation, sprites and the
   * two edge meshes. The `Application`, the viewport and the input listeners
   * are not touched; they survive the subgraph change.
   */
  private buildScene(graph: SerializedGraph): void {
    const isRect = this.effectiveShape === "rect";
    const isStatic = this.staticRequested();
    // The 90° elbow only makes sense with boxes that have a predictable border
    // and no physics pulling the vertices away from it, that is, only in the
    // tree. In any other view the edge stays a straight line.
    this.edgeSegments = isStatic ? EDGE_SEGMENTS_ELBOW : EDGE_SEGMENTS_STRAIGHT;

    this.layout = new ForceLayout(graph, {
      // Hierarchy comes in when there is a search or the view is the tree: then
      // there is a root and therefore a chain with a beginning. In the whole
      // graph without a search there is nowhere to count depth from, and the
      // gravitational layout is the right one.
      hierarchical: this.hierarchicalRequested(),
      staticLayout: isStatic,
      levelGap: LEVEL_GAP,
      columnSpacing: isStatic ? TREE_COLUMN_SPACING : undefined,
      collisionRadius: this.collisionRadiusFor(isRect),
    });

    const linkCount = this.layout.links.length;
    // In a filtered chain the edges are few and carry the meaning of the
    // diagram; in the whole graph they are thousands and must stay discreet so
    // they do not become an opaque mesh.
    const edgeAlpha = this.layout.hierarchical ? EDGE_ALPHA_CHAIN : EDGE_ALPHA;
    const base = this.createEdgeMesh(linkCount, this.theme.edge, edgeAlpha, this.edgeSegments);
    this.edgePositions = base.positions;
    this.edgeBuffer = base.buffer;
    this.edgeMesh = base.mesh;

    // The highlight mesh has the same capacity as the main one (about 150 KB
    // more) just so it never has to be reallocated when the cursor moves to
    // another node. How many edges it will draw is decided by `mesh.size`. The
    // initial tint here is only a starting value: `drawHighlightedEdges()`
    // rewrites `highlightMesh.shader.tint` on every call, because the same
    // highlighted edge may come from hover (`ringHover`) or from the search
    // chain (`ringSearchChain`): different colors, same mesh.
    const highlight = this.createEdgeMesh(
      linkCount,
      this.theme.ringHover,
      0.85,
      this.edgeSegments
    );
    this.highlightPositions = highlight.positions;
    this.highlightBuffer = highlight.buffer;
    this.highlightMesh = highlight.mesh;
    this.highlightMesh.visible = false;

    this.edgeLayer.addChild(this.edgeMesh);
    this.edgeLayer.addChild(this.highlightMesh);

    this.createSprites();

    // A few "dry" steps before the first frame: without them, the user sees the
    // initial cloud of random positions untangle itself from scratch, which
    // looks like a bug in a large graph. The number is low for large graphs
    // because this blocks the thread; the rest of the settling happens
    // animated, in the loop. In the static layout there is no cloud to
    // untangle: each node's position is final from the start (see
    // `ForceLayoutOptions.staticLayout`).
    if (!this.layout.staticLayout) {
      this.layout.warmUp(this.layout.nodes.length > 2000 ? 8 : 40);
      if (this.layout.hierarchical) this.layout.reheat(0.9);
    }
    // Reapplies hover/search to the freshly created sprites: `createSprites()`
    // already uses `baseTint()` (which knows about `searchHighlight`), but not
    // the dimming alpha. Without this, changing the view or the shape with an
    // active search would lose the fading of the nodes outside the chain.
    this.applyHighlight();
    this.syncPositions();
    this.drawEdges();
    this.fit();
  }

  /**
   * Radius used by `forceCollide`.
   *
   * What must not overlap is not always the drawing of the node. In rectangle
   * mode it is the box, much wider than tall. And in circle mode *inside a
   * chain* it is the label: the circles have a radius of a few pixels, but the
   * path written below them takes more than a hundred, and without accounting
   * for that the names in the same layer come out written on top of each other.
   */
  private collisionRadiusFor(isRect: boolean): ((node: LayoutNode) => number) | undefined {
    if (isRect) return () => RECT_WIDTH / 2 + 6;
    if (!this.hierarchicalRequested()) return undefined;

    const cache = new Map<string, number>();
    return (node) => {
      let halfLabel = cache.get(node.id);
      if (halfLabel === undefined) {
        halfLabel = TextMetrics.measureText(node.label, this.labelStyle).width / 2;
        cache.set(node.id, halfLabel);
      }
      return Math.max(node.radius + 4, halfLabel + 8);
    };
  }

  private hierarchicalRequested(): boolean {
    return this.view === "tree";
  }

  /**
   * Layout with no force acting. Only the tree view asks for this, even with an
   * active search inside it (the search decides the root, not whether there is
   * physics).
   */
  private staticRequested(): boolean {
    return this.view === "tree";
  }

  /**
   * Node shape actually drawn: in the tree it is always a rectangle, no matter
   * what the shape select says. `this.shape` keeps the user's preference for
   * when they go back to the graph.
   */
  private get effectiveShape(): NodeShape {
    return this.view === "tree" ? "rect" : this.shape;
  }

  /**
   * Undoes what `buildScene()` built. The label `Text` objects are returned to
   * the pool instead of destroyed: they do not depend on the graph, only on the
   * text they carry.
   */
  private disposeScene(): void {
    this.hovered = undefined;
    this.selected = undefined;
    this.dragging = undefined;
    this.pointerDownNode = undefined;

    for (const [, text] of this.labelSlots) {
      text.visible = false;
      this.labelPool.push(text);
    }
    this.labelSlots.clear();

    for (const sprite of this.sprites) sprite.destroy();
    this.sprites = [];
    this.nodeLayer.removeChildren();

    for (const ring of this.ringSprites) ring.destroy();
    this.ringSprites = [];
    this.ringLayer.removeChildren();

    this.edgeLayer.removeChildren();
    this.edgeMesh.destroy();
    this.highlightMesh.destroy();

    this.layout.destroy();
  }

  /**
   * Creates a line mesh with fixed capacity. `aTextureCoord` stays zeroed on
   * purpose: `MeshMaterial` samples `Texture.WHITE`, so any UV works and the
   * color comes entirely from `tint`.
   *
   * The position buffer is declared dynamic (`static = false`) because it is
   * rewritten on every simulation tick.
   *
   * `segments` is how many line segments each edge takes in the buffer: 1 for a
   * straight line, `EDGE_SEGMENTS_ELBOW` for the tree's 90° elbow (see
   * `writeElbow`). `DRAW_MODES.LINES` treats each pair of vertices as an
   * independent segment, so a 3-segment elbow needs 3× the space of a straight
   * line.
   */
  private createEdgeMesh(
    linkCapacity: number,
    tint: number,
    alpha: number,
    segments: number
  ): { mesh: Mesh<MeshMaterial>; positions: Float32Array; buffer: PixiBuffer } {
    const capacity = Math.max(1, linkCapacity) * segments;
    const positions = new Float32Array(capacity * 4);

    // The `Buffer` is created by `addAttribute` itself instead of by hand: the
    // `Buffer` constructor is typed as `IArrayBuffer` (which extends
    // `ArrayBuffer`), and a `Float32Array` is a *view*, not an `ArrayBuffer`,
    // so passing it directly fails the type check.
    const geometry = new Geometry()
      .addAttribute("aVertexPosition", positions, 2)
      .addAttribute("aTextureCoord", new Float32Array(capacity * 4), 2);

    const buffer = geometry.getBuffer("aVertexPosition");
    // `addAttribute` creates the buffer as static; this one is rewritten on
    // every tick, so the driver hint has to be DYNAMIC_DRAW.
    buffer.static = false;

    const mesh = new Mesh(
      geometry,
      new MeshMaterial(Texture.WHITE, { tint }),
      undefined,
      DRAW_MODES.LINES
    );
    // It has to be on the mesh, not on the material: PixiJS's `_renderDefault`
    // overwrites `shader.alpha` with the mesh's `worldAlpha` on every frame.
    mesh.alpha = alpha;

    return { mesh, positions, buffer };
  }

  private createCircleTexture(): Texture {
    const shape = new Graphics();
    shape.beginFill(0xffffff);
    shape.drawCircle(NODE_TEXTURE_RADIUS, NODE_TEXTURE_RADIUS, NODE_TEXTURE_RADIUS);
    shape.endFill();

    const texture = this.app.renderer.generateTexture(shape, {
      resolution: NODE_TEXTURE_RESOLUTION,
    });

    shape.destroy();
    return texture;
  }

  /**
   * Box with rounded corners, with a translucent fill and an opaque border
   * already embedded in the texture.
   *
   * The opacity difference lives in the texture, not in the sprite's `alpha`,
   * precisely so that `tint` colors border and background at once and the text
   * on top stays readable over a discreet background.
   */
  private createRectTexture(): Texture {
    const border = 1.5;

    // Drawn at the real logical size of the box: the sharpness comes from
    // `resolution`, not from inflating the coordinates. That way the sprite
    // needs no correction scale and the border thickness is the one requested.
    const shape = new Graphics();
    shape.beginFill(0xffffff, 0.2);
    shape.lineStyle({ width: border, color: 0xffffff, alpha: 0.95, alignment: 0 });
    shape.drawRoundedRect(
      border / 2,
      border / 2,
      RECT_WIDTH - border,
      RECT_HEIGHT - border,
      RECT_CORNER
    );
    shape.endFill();

    const texture = this.app.renderer.generateTexture(shape, {
      resolution: RECT_TEXTURE_RESOLUTION,
    });

    shape.destroy();
    return texture;
  }

  /**
   * Only the border, no fill. `alignment: 1` draws the whole stroke **outside**
   * the circle outline (the same radius as the fill sprite,
   * `NODE_TEXTURE_RADIUS`), so the ring "hugs" the node from the outside
   * instead of covering its background. That is what allows coloring
   * hover/selection/search without touching the node's data color (see
   * `ringTint`).
   */
  private createCircleRingTexture(): Texture {
    const shape = new Graphics();
    shape.lineStyle({ width: RING_STROKE_CIRCLE_PX, color: 0xffffff, alignment: 1 });
    shape.drawCircle(NODE_TEXTURE_RADIUS, NODE_TEXTURE_RADIUS, NODE_TEXTURE_RADIUS);

    const texture = this.app.renderer.generateTexture(shape, {
      resolution: NODE_TEXTURE_RESOLUTION,
    });

    shape.destroy();
    return texture;
  }

  /**
   * Same reasoning as `createCircleRingTexture`, for rectangle mode: border
   * only, aligned to the outside of the same outline as the fill box
   * (`RECT_WIDTH`×`RECT_HEIGHT`, corners `RECT_CORNER`).
   */
  private createRectRingTexture(): Texture {
    const shape = new Graphics();
    shape.lineStyle({ width: RING_STROKE_RECT, color: 0xffffff, alignment: 1 });
    shape.drawRoundedRect(0, 0, RECT_WIDTH, RECT_HEIGHT, RECT_CORNER);

    const texture = this.app.renderer.generateTexture(shape, {
      resolution: RECT_TEXTURE_RESOLUTION,
    });

    shape.destroy();
    return texture;
  }

  private createSprites(): void {
    const isRect = this.effectiveShape === "rect";
    const texture = isRect ? this.rectTexture : this.circleTexture;
    const ringTexture = isRect ? this.rectRingTexture : this.circleRingTexture;

    for (const node of this.layout.nodes) {
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      // In rectangle mode every box has the same size: it is a diagram view,
      // where alignment is worth more than the "who is imported most" hint the
      // radius gives in circle mode.
      if (isRect) sprite.scale.set(1);
      else sprite.scale.set(node.radius / NODE_TEXTURE_RADIUS);
      sprite.tint = this.baseTint(node);
      this.nodeLayer.addChild(sprite);
      this.sprites.push(sprite);

      // Same scale as the fill sprite, so the ring follows the node size, but
      // with a separate texture, sprite and layer, so the border can be colored
      // without touching the fill (see `ringTint`/`setRing`).
      const ring = new Sprite(ringTexture);
      ring.anchor.set(0.5);
      if (isRect) ring.scale.set(1);
      else ring.scale.set(node.radius / NODE_TEXTURE_RADIUS);
      ring.alpha = 0; // invisible until some interaction state applies
      this.ringLayer.addChild(ring);
      this.ringSprites.push(ring);
    }
  }

  /**
   * Text shown by the box: only the file name, without the path.
   *
   * It applies only to file nodes. A gateway's label is a description (`GET
   * /api/rows`), not a path; cutting at the last slash would reduce it to
   * "rows".
   */
  private boxLabel(node: LayoutNode): string {
    if (node.kind !== "file") return node.label;
    const cut = node.label.lastIndexOf("/");
    return cut === -1 ? node.label : node.label.slice(cut + 1);
  }

  /**
   * Shortens the name until it fits the box, with an ellipsis at the end.
   *
   * Measuring uses `TextMetrics.measureText`, which computes the width without
   * creating any texture. Testing the width by assigning `text.text` in a loop
   * would regenerate the label canvas on every attempt.
   */
  private fitToBox(name: string): string {
    const maxWidth = RECT_WIDTH - RECT_TEXT_PADDING * 2;
    if (TextMetrics.measureText(name, this.labelStyle).width <= maxWidth) return name;

    let low = 1;
    let high = name.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      const candidate = `${name.slice(0, middle)}…`;
      if (TextMetrics.measureText(candidate, this.labelStyle).width <= maxWidth) low = middle;
      else high = middle - 1;
    }
    return `${name.slice(0, low)}…`;
  }

  /**
   * **Data** color of the node fill: kind and, with an active framework, role
   * (see `frameworkRoleColors.ts`). On purpose, it does not know about hover,
   * selection or search: those are *interaction* states and paint only the ring
   * (`ringTint`), never the fill. See
   * `spec/proposals/interaction-color-layer.md` for the reasoning: before this
   * separation, search root (red) and search chain (yellow) reused the same 6
   * colors of `frameworkColors`, so an active search could collide with the
   * color of the framework role (e.g. red node = "this is the root" or "this is
   * a Hook/Middleware"?).
   */
  private baseTint(node: LayoutNode): number {
    if (node.kind === "gateway") return this.theme.gatewayNode;
    if (node.kind === "link") return this.theme.linkNode;

    // Color by framework role: it only applies to "file" nodes (a gateway is
    // not "a React file", it is a call inside a file, and it already returned
    // above) and only when the role has its own color in the table (see
    // frameworkRoleColors.ts); otherwise it falls back to the usual default
    // blue.
    if (this.activeFramework) {
      const roles = node.metadata?.frameworkRoles as Partial<Record<FrameworkId, string>> | undefined;
      const roleColor = frameworkRoleColor(this.theme, this.activeFramework, roles?.[this.activeFramework]);
      if (roleColor !== undefined) return roleColor;
    }

    return this.theme.fileNode;
  }

  /**
   * Color and opacity of this node's interaction ring, or `undefined` when no
   * state applies (the ring stays invisible). Only one ring per node, with
   * priority from the most to the least "urgent":
   *
   *   1. hover: a momentary preview, under the cursor now.
   *   2. selection: details card open for this node.
   *   3. search root (`searchHighlight.rootIds`).
   *   4. search chain (`searchHighlight.reachedIds`).
   *   5. root of the tree/chain in the scene (`node.isFlowRoot`): reuses the
   *      same token as the search root, since both answer the same question
   *      ("which node anchors what I am seeing?"), one coming from the text
   *      search and the other from the tree view.
   *
   * None of these touch `baseTint()`: that is the point of the separation.
   */
  private ringTint(
    node: LayoutNode,
    isHovered: boolean,
    isSelected: boolean
  ): { color: number; alpha: number } | undefined {
    if (isHovered) return { color: this.theme.ringHover, alpha: 0.85 };
    if (isSelected) return { color: this.theme.ringSelected, alpha: 1 };
    if (this.searchHighlight?.rootIds.has(node.id)) return { color: this.theme.ringSearchRoot, alpha: 1 };
    if (this.searchHighlight?.reachedIds.has(node.id)) {
      return { color: this.theme.ringSearchChain, alpha: 0.85 };
    }
    if (node.isFlowRoot) return { color: this.theme.ringSearchRoot, alpha: 0.85 };
    return undefined;
  }

  private createLabel(): Text {
    const text = new Text("", this.labelStyle);
    text.resolution = this.labelResolution;
    this.labelLayer.addChild(text);
    return text;
  }

  // -------------------------------------------------------------- Loop

  private frame = (): void => {
    if (!this.alive) return;

    if (this.layout.tick()) this.needsPositionSync = true;

    if (this.needsPositionSync) {
      this.syncPositions();
      this.drawEdges();
      this.needsPositionSync = false;
      this.needsLabelSync = true;
      this.needsRender = true;
    }

    if (this.needsLabelSync) {
      this.updateLabels();
      this.needsLabelSync = false;
      this.needsRender = true;
    }

    if (this.needsRender) {
      this.app.render();
      this.needsRender = false;
    }

    requestAnimationFrame(this.frame);
  };

  private syncPositions(): void {
    const nodes = this.layout.nodes;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const sprite = this.sprites[i];
      sprite.x = x;
      sprite.y = y;
      const ring = this.ringSprites[i];
      ring.x = x;
      ring.y = y;
    }
  }

  /**
   * Rewrites the edge vertex buffer in place (no allocation) and marks it to be
   * sent to the GPU again.
   */
  private drawEdges(): void {
    const links = this.layout.links;
    const positions = this.edgePositions;
    const segments = this.edgeSegments;
    let count = 0;

    for (let i = 0; i < links.length; i += 1) {
      const link = links[i];
      // Same trick as `drawHighlightedEdges`: compacts the buffer by skipping
      // (not writing) any edge that touches a node hidden by the tag filter.
      // Without this the line would be left "hanging", pointing to a node that
      // vanished from the screen.
      if (!this.nodeVisible(link.source) || !this.nodeVisible(link.target)) continue;
      const offset = count * segments * 4;
      this.writeSegment(positions, offset, link.source.x ?? 0, link.source.y ?? 0, link.target.x ?? 0, link.target.y ?? 0);
      count += 1;
    }

    this.edgeBuffer.update();
    this.edgeMesh.size = count * segments * 2;

    this.drawHighlightedEdges();
  }

  /**
   * Fills the highlight mesh with the edges that touch the node under the
   * cursor and/or the edges inside the chain marked by the search (see
   * `searchHighlight`). The two sources coexist: hover is a momentary preview,
   * search is a mark that persists while the field has text.
   *
   * Hover still dims the rest of the graph (`EDGE_ALPHA_DIMMED`) to focus on
   * the neighborhood; search does not. It only adds a highlight on top of what
   * is already on screen, without hiding anything, because search no longer
   * rebuilds the scene.
   */
  private drawHighlightedEdges(): void {
    const hoveredIndex = this.focusIndex();
    const search = this.searchHighlight;

    if (hoveredIndex === undefined && !search) {
      this.highlightMesh.visible = false;
      this.edgeMesh.alpha = this.layout.hierarchical ? EDGE_ALPHA_CHAIN : EDGE_ALPHA;
      return;
    }

    // Same mesh for both highlight sources, but the color follows the same
    // priority as the node ring (see `ringTint`): a node in focus
    // (`hoveredIndex` = hover or, failing that, selection, see `focusIndex()`)
    // wins when present; otherwise it is the search chain drawing on its own.
    // Both come from the interaction layer (`theme.ring*`), never from the data
    // palette (`frameworkColors`); see `interaction-color-layer.md`.
    this.highlightMesh.shader.tint = hoveredIndex !== undefined ? this.theme.ringHover : this.theme.ringSearchChain;

    const links = this.layout.links;
    const positions = this.highlightPositions;
    const segments = this.edgeSegments;
    let count = 0;

    for (let i = 0; i < links.length; i += 1) {
      const link = links[i];
      if (!this.nodeVisible(link.source) || !this.nodeVisible(link.target)) continue;
      const touchesHover =
        hoveredIndex !== undefined &&
        (link.source.index === hoveredIndex || link.target.index === hoveredIndex);
      const inSearchChain =
        search !== undefined &&
        search.reachedIds.has(link.source.id) &&
        search.reachedIds.has(link.target.id);
      if (!touchesHover && !inSearchChain) continue;

      const offset = count * segments * 4;
      this.writeSegment(positions, offset, link.source.x ?? 0, link.source.y ?? 0, link.target.x ?? 0, link.target.y ?? 0);
      count += 1;
    }

    this.highlightBuffer.update();
    this.highlightMesh.size = count * segments * 2;
    this.highlightMesh.visible = count > 0;
    this.edgeMesh.alpha =
      hoveredIndex !== undefined
        ? EDGE_ALPHA_DIMMED
        : this.layout.hierarchical
          ? EDGE_ALPHA_CHAIN
          : EDGE_ALPHA;
  }

  /**
   * Writes a segment between two points in the buffer, starting at `offset`:
   * straight (`EDGE_SEGMENTS_STRAIGHT`) or 90° elbow (`EDGE_SEGMENTS_ELBOW`),
   * according to `this.edgeSegments`.
   */
  private writeSegment(
    positions: Float32Array,
    offset: number,
    sx: number,
    sy: number,
    tx: number,
    ty: number
  ): void {
    if (this.edgeSegments === EDGE_SEGMENTS_STRAIGHT) {
      positions[offset] = sx;
      positions[offset + 1] = sy;
      positions[offset + 2] = tx;
      positions[offset + 3] = ty;
      return;
    }
    this.writeElbow(positions, offset, sx, sy, tx, ty);
  }

  /**
   * Writes, starting at `offset`, the 3 segments (vertical → horizontal →
   * vertical) of the 90° elbow between two tree boxes: 12 floats, 6 vertices.
   *
   * The bend happens halfway along the vertical path between the two boxes, and
   * each end leaves/enters through the box border (±`RECT_HEIGHT / 2`), not
   * through the center; otherwise the line would cross the rectangle under the
   * text. `dir` covers both possible directions (most edges go down, but
   * nothing guarantees that for every pair of nodes).
   */
  private writeElbow(
    positions: Float32Array,
    offset: number,
    sx: number,
    sy: number,
    tx: number,
    ty: number
  ): void {
    const dir = ty >= sy ? 1 : -1;
    const startY = sy + dir * (RECT_HEIGHT / 2);
    const endY = ty - dir * (RECT_HEIGHT / 2);
    const midY = (startY + endY) / 2;

    positions[offset] = sx;
    positions[offset + 1] = startY;
    positions[offset + 2] = sx;
    positions[offset + 3] = midY;

    positions[offset + 4] = sx;
    positions[offset + 5] = midY;
    positions[offset + 6] = tx;
    positions[offset + 7] = midY;

    positions[offset + 8] = tx;
    positions[offset + 9] = midY;
    positions[offset + 10] = tx;
    positions[offset + 11] = endY;
  }

  private updateLabels(): void {
    const scale = this.viewport.scale;
    const wanted: number[] = [];

    this.syncLabelResolution(scale);

    const isRect = this.effectiveShape === "rect";

    // In rectangle mode the label is the content of the box, not an ornament
    // next to it: it disappears together with the box, but not before.
    if (scale >= (isRect ? LABEL_MIN_SCALE * 0.6 : LABEL_MIN_SCALE)) {
      const rect = this.viewport.visibleWorldRect(this.screenWidth, this.screenHeight);
      const visible: LayoutNode[] = [];

      for (const node of this.layout.nodes) {
        if (!this.nodeVisible(node)) continue;
        const x = node.x ?? 0;
        const y = node.y ?? 0;
        if (x < rect.minX || x > rect.maxX || y < rect.minY || y > rect.maxY) continue;
        visible.push(node);
      }

      // When there are more visible nodes than available labels, the most
      // connected ones go first: they are the ones that give the map its
      // orientation.
      visible.sort((a, b) => b.degree - a.degree);
      for (let i = 0; i < visible.length && wanted.length < MAX_LABELS; i += 1) {
        const index = visible[i].index;
        if (index !== undefined) wanted.push(index);
      }
    }

    const hoveredIndex = this.focusIndex();
    if (hoveredIndex !== undefined && !wanted.includes(hoveredIndex)) wanted.push(hoveredIndex);

    const wantedSet = new Set(wanted);

    for (const [index, text] of this.labelSlots) {
      if (wantedSet.has(index)) continue;
      text.visible = false;
      this.labelSlots.delete(index);
      this.labelPool.push(text);
    }

    for (const index of wanted) {
      const node = this.layout.nodes[index];
      let text = this.labelSlots.get(index);

      if (!text) {
        text = this.labelPool.pop() ?? this.createLabel();
        // Rewriting `.text` regenerates the canvas texture, so it only happens
        // when the slot actually changes node.
        text.text = isRect ? this.fitToBox(this.boxLabel(node)) : node.label;
        text.visible = true;
        this.labelSlots.set(index, text);
      }

      if (isRect) {
        // Centered in the box and following the zoom: the text belongs to the
        // rectangle, so it has to grow and shrink with it; otherwise it
        // overflows when zooming out and gets tiny when zooming in.
        text.anchor.set(0.5, 0.5);
        text.scale.set(scale);
        text.x = this.viewport.toScreenX(node.x ?? 0);
        text.y = this.viewport.toScreenY(node.y ?? 0);
      } else {
        // Right below the circle, at a fixed screen size.
        text.anchor.set(0.5, 0);
        text.scale.set(1);
        text.x = this.viewport.toScreenX(node.x ?? 0);
        text.y = this.viewport.toScreenY(node.y ?? 0) + node.radius * scale + 3;
      }

      text.alpha = hoveredIndex === undefined || hoveredIndex === index ? 0.9 : 0.25;
    }
  }

  /**
   * Node in focus: the one under the cursor or, failing that, the one that was
   * clicked. That way hover works as a preview and the click pins the same
   * highlight while the card is open.
   */
  private focusIndex(): number | undefined {
    return this.hovered?.index ?? this.selected?.index;
  }

  /**
   * In rectangle mode the text is scaled together with the box, so zooming in
   * also enlarges the pixels of the label texture and the result is blurry.
   * Raising the `resolution` of the `Text` regenerates its canvas in high
   * resolution, but that is expensive, so it happens in steps (1x, 2x, 3x…) and
   * only when the step really changes.
   */
  private syncLabelResolution(scale: number): void {
    const base = window.devicePixelRatio || 1;
    const wanted =
      this.effectiveShape === "rect"
        ? Math.min(MAX_LABEL_RESOLUTION, Math.max(1, Math.ceil(scale))) * base
        : base;

    if (wanted === this.labelResolution) return;
    this.labelResolution = wanted;

    for (const text of this.labelSlots.values()) text.resolution = wanted;
    for (const text of this.labelPool) text.resolution = wanted;
  }

  /**
   * Fill (`sprites`) and ring (`ringSprites`) color/opacity of every node, at
   * once. Two fading layers coexist in the fill and combine through `Math.min`:
   * the search one (`searchHighlight`) and the tag filter one (`tagFilter`). A
   * node outside the searched chain **and** outside the tag filter is as faded
   * as the stricter of the two asks. The tag filter also has a second mode
   * (`hideNonMatching`): instead of fading, the node really disappears
   * (`sprite.visible = false`, ring hidden too). `nodeVisible()` decides that,
   * and edges/labels follow the same criterion in
   * `drawEdges`/`drawHighlightedEdges`/`updateLabels`.
   */
  private applyHighlight(): void {
    const focusedIndex = this.focusIndex();
    const nodes = this.layout.nodes;
    const search = this.searchHighlight;
    const hoveredId = this.hovered?.id;
    const selectedId = this.selected?.id;

    if (focusedIndex === undefined) {
      // No hover or selection, but with an active search and/or tag filter: the
      // nodes outside them become discreet (or disappear, in "hide the rest"
      // mode) so the highlight ring is noticeable without rebuilding the scene.
      // The fill (`baseTint`) never changes here; only alpha, ring and, in
      // "hide" mode, visibility.
      for (let i = 0; i < this.sprites.length; i += 1) {
        const node = nodes[i];
        const sprite = this.sprites[i];
        const matchesTag = this.nodeMatchesTagFilter(node);

        if (this.tagFilter?.hideNonMatching && !matchesTag) {
          sprite.visible = false;
          this.ringSprites[i].alpha = 0;
          continue;
        }

        sprite.visible = true;
        const searchAlpha = !search || search.reachedIds.has(node.id) ? 1 : 0.25;
        const tagAlpha = matchesTag ? 1 : 0.25;
        sprite.alpha = Math.min(searchAlpha, tagAlpha);
        sprite.tint = this.baseTint(node);
        this.setRing(i, node, false, false);
      }
      return;
    }

    const lit = new Set(this.layout.adjacency[focusedIndex]);
    lit.add(focusedIndex);

    for (let i = 0; i < this.sprites.length; i += 1) {
      const node = nodes[i];
      const sprite = this.sprites[i];
      const matchesTag = this.nodeMatchesTagFilter(node);

      if (this.tagFilter?.hideNonMatching && !matchesTag) {
        sprite.visible = false;
        this.ringSprites[i].alpha = 0;
        continue;
      }

      sprite.visible = true;
      const isLit = lit.has(i);
      const hoverAlpha = isLit ? 1 : 0.12;
      const tagAlpha = matchesTag ? 1 : 0.25;
      sprite.alpha = Math.min(hoverAlpha, tagAlpha);
      // Fill is always the data color; hover/selection paint only the ring.
      sprite.tint = this.baseTint(node);
      this.setRing(i, node, node.id === hoveredId, node.id === selectedId);
    }
  }

  /**
   * Applies the color/opacity of this node's interaction ring (`ringTint`), or
   * hides it (`alpha: 0`) when no state applies.
   */
  private setRing(index: number, node: LayoutNode, isHovered: boolean, isSelected: boolean): void {
    const ring = this.ringSprites[index];
    const tint = this.ringTint(node, isHovered, isSelected);
    if (!tint) {
      ring.alpha = 0;
      return;
    }
    ring.tint = tint.color;
    ring.alpha = tint.alpha;
  }

  // ------------------------------------------------------------- Input

  private attachInput(): void {
    this.canvas.addEventListener("pointerdown", this.handlePointerDown);
    this.canvas.addEventListener("pointermove", this.handlePointerMove);
    this.canvas.addEventListener("pointerup", this.handlePointerUp);
    this.canvas.addEventListener("pointercancel", this.handlePointerUp);
    this.canvas.addEventListener("pointerleave", this.handlePointerLeave);
    // `passive: false` because we need preventDefault: without it the mouse
    // wheel scrolls the Webview page instead of zooming.
    this.canvas.addEventListener("wheel", this.handleWheel, { passive: false });
  }

  private detachInput(): void {
    this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
    this.canvas.removeEventListener("pointermove", this.handlePointerMove);
    this.canvas.removeEventListener("pointerup", this.handlePointerUp);
    this.canvas.removeEventListener("pointercancel", this.handlePointerUp);
    this.canvas.removeEventListener("pointerleave", this.handlePointerLeave);
    this.canvas.removeEventListener("wheel", this.handleWheel);
  }

  private handlePointerDown = (event: PointerEvent): void => {
    const { x, y } = this.localPoint(event);
    this.pointerStart = { x, y };
    this.lastPointer = { x, y };
    this.canvas.setPointerCapture(event.pointerId);

    const node = this.nodeAt(x, y);
    this.pointerDownNode = node;

    if (node) {
      this.dragging = node;
      this.layout.pinNode(node, node.x ?? 0, node.y ?? 0);
      // Keeps the simulation "warm" while the node is held; otherwise it cools
      // down and the neighbors stop reacting to the drag.
      this.layout.setAlphaTarget(0.25);
      this.layout.reheat(0.25);
      this.canvas.style.cursor = "grabbing";
    } else {
      this.panning = true;
      this.canvas.style.cursor = "grabbing";
    }
  };

  private handlePointerMove = (event: PointerEvent): void => {
    const { x, y } = this.localPoint(event);
    const dx = x - this.lastPointer.x;
    const dy = y - this.lastPointer.y;
    this.lastPointer = { x, y };

    if (this.dragging) {
      this.layout.pinNode(this.dragging, this.viewport.toWorldX(x), this.viewport.toWorldY(y));
      this.needsPositionSync = true;
      return;
    }

    if (this.panning) {
      this.viewport.panBy(dx, dy);
      this.needsLabelSync = true;
      this.needsRender = true;
      return;
    }

    this.setHover(this.nodeAt(x, y));
  };

  private handlePointerUp = (event: PointerEvent): void => {
    const { x, y } = this.localPoint(event);

    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }

    if (this.dragging) {
      // Releases the node: without clearing fx/fy it would stay nailed where it
      // stopped.
      this.layout.releaseNode(this.dragging);
      this.dragging = undefined;
      this.layout.setAlphaTarget(0);
    }

    this.panning = false;

    const travelled = Math.hypot(x - this.pointerStart.x, y - this.pointerStart.y);
    if (travelled <= CLICK_SLOP) {
      // Clicking empty space clears the selection: that is how the card is
      // closed without having to aim at the "x".
      this.select(this.pointerDownNode);
    }

    this.pointerDownNode = undefined;
    this.setHover(this.nodeAt(x, y));
    this.canvas.style.cursor = this.hovered ? "pointer" : "grab";
  };

  private handlePointerLeave = (): void => {
    if (this.dragging || this.panning) return;
    this.setHover(undefined);
  };

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const { x, y } = this.localPoint(event);
    // deltaMode 1 (lines) shows up in some Linux/Firefox setups; without
    // normalizing, one wheel "click" would cause a huge zoom jump.
    const unit = event.deltaMode === 1 ? 16 : 1;
    const factor = Math.exp((-event.deltaY * unit) / 420);
    this.viewport.zoomAt(x, y, factor);
    this.needsLabelSync = true;
    this.needsRender = true;
  };

  private setHover(node: LayoutNode | undefined): void {
    if (node === this.hovered) return;
    this.hovered = node;
    this.applyHighlight();
    this.drawEdges();
    this.needsLabelSync = true;
    this.needsRender = true;
    if (!this.dragging && !this.panning) {
      this.canvas.style.cursor = node ? "pointer" : "grab";
    }
  }

  private nodeAt(screenX: number, screenY: number): LayoutNode | undefined {
    const scale = this.viewport.scale;
    const slop = HIT_SLOP / scale;
    const worldX = this.viewport.toWorldX(screenX);
    const worldY = this.viewport.toWorldY(screenY);

    if (this.effectiveShape === "rect") {
      // The quadtree searches by radius; half the box diagonal is the smallest
      // radius that guarantees finding any node whose rectangle contains the
      // point. The exact (box) test comes right after.
      const reach = Math.hypot(RECT_WIDTH, RECT_HEIGHT) / 2 + slop;
      const candidate = this.layout.find(worldX, worldY, reach);
      // A node hidden by the tag filter ("hide the rest") must not be found by
      // click/hover: it does not exist in the scene as far as the user can see,
      // even though physics keeps running underneath.
      if (!candidate || !this.nodeVisible(candidate)) return undefined;

      const insideX = Math.abs((candidate.x ?? 0) - worldX) <= RECT_WIDTH / 2 + slop;
      const insideY = Math.abs((candidate.y ?? 0) - worldY) <= RECT_HEIGHT / 2 + slop;
      return insideX && insideY ? candidate : undefined;
    }

    const candidate = this.layout.find(worldX, worldY, MAX_NODE_RADIUS + slop);
    if (!candidate || !this.nodeVisible(candidate)) return undefined;

    const distance = Math.hypot((candidate.x ?? 0) - worldX, (candidate.y ?? 0) - worldY);
    return distance <= candidate.radius + slop ? candidate : undefined;
  }

  private localPoint(event: PointerEvent | WheelEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  // ------------------------------------------------------------ Resize

  private handleResize(): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.app.renderer.resize(width, height);
    this.needsLabelSync = true;
    this.needsRender = true;
  }

  private get screenWidth(): number {
    return this.app.screen.width;
  }

  private get screenHeight(): number {
    return this.app.screen.height;
  }
}
