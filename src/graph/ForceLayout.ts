import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import { FLOW_DEPTH_FLAG, FLOW_ROOT_FLAG } from "./FlowFilter";
import type { GraphEdgeKind, GraphNodeKind, SerializedGraph } from "./types";

/**
 * Simulation node. Extends the d3 datum (d3 injects `index`, `x`, `y`, `vx`,
 * `vy` and reads `fx`/`fy`) with the fields the renderer needs.
 *
 * `degree` is the node's "mass": how many edges touch it. It governs two
 * things: the drawn radius and the repulsion force (highly connected nodes push
 * their neighbors away and end up at the center of their clusters, which is the
 * "gravitational" effect we want).
 */
export interface LayoutNode extends SimulationNodeDatum {
  id: string;
  kind: GraphNodeKind;
  label: string;
  filePath?: string;
  startLine?: number;
  startColumn?: number;
  degree: number;
  radius: number;
  /**
   * True when this node was the target of the search that produced the current
   * subgraph (see FlowFilter). The renderer paints it differently so it does
   * not get lost in the middle of its own chain.
   */
  isFlowRoot: boolean;
  /**
   * Depth in the import chain (0 = search root). Outside a search it is 0 for
   * everyone.
   */
  depth: number;
  /**
   * Metadata coming from the indexer (a gateway's company/repository, for
   * example). The details card shows it as is.
   */
  metadata?: Record<string, unknown>;
}

export interface LayoutLink extends SimulationLinkDatum<LayoutNode> {
  source: LayoutNode | string;
  target: LayoutNode | string;
  kind: GraphEdgeKind;
}

/**
 * After d3 initializes `forceLink`, `source`/`target` stop being strings and
 * become references to the node. This alias documents that post-initialization
 * state, the only one in which the renderer reads the links.
 */
export interface ResolvedLink extends LayoutLink {
  source: LayoutNode;
  target: LayoutNode;
}

const MIN_RADIUS = 3;
const MAX_RADIUS = 22;

/**
 * Above this number of nodes `forceCollide` is turned off.
 *
 * It is by far the most expensive force (it builds its own quadtree and
 * resolves overlaps pair by pair on every tick) and precisely the one that
 * matters least in large graphs: with thousands of nodes the zoom is low, each
 * node takes a few pixels and nobody notices overlap. In small graphs it is
 * worth it, because there the nodes are large and stacking on top of each other
 * looks bad.
 */
const COLLIDE_MAX_NODES = 1500;

/**
 * Wrapper around d3-force.
 *
 * Two important decisions:
 *
 * 1. **d3's internal timer stays off** (`simulation.stop()` right after
 *    construction). The PixiJS ticker is what advances the simulation, by
 *    calling `tick()`. That way there is a single animation loop (one
 *    requestAnimationFrame) instead of two competing ones, and the renderer
 *    knows exactly when positions changed and a redraw is needed.
 * 2. **The links are copies**, never the edges that came from the indexer, and
 *    `source`/`target` resolution (id -> node object) is done by hand instead
 *    of delegated to `forceLink`: in the static layout (see `staticLayout`) no
 *    force is attached, so `forceLink` would never run to make that
 *    substitution. By always doing it the same way, the original
 *    `SerializedGraph` stays intact and serializable in both modes.
 */
export interface ForceLayoutOptions {
  /**
   * Stacks the nodes in layers by `depth`, from top to bottom, instead of
   * letting them float freely. Used when there is an active search: what
   * matters then is reading the call chain (app → component → action), not the
   * gravitational topology.
   */
  hierarchical?: boolean;
  /**
   * Purely mechanical layout: besides stacking by layer (like `hierarchical`),
   * it locks X too and **no force is attached**: no link, no repulsion, no
   * collision. `tick()` never moves anything. It is the tree view ("no gravity
   * effect"), where each node's position is just layer × column arithmetic, not
   * the result of a simulation.
   */
  staticLayout?: boolean;
  /** Vertical distance between layers, in world units. */
  levelGap?: number;
  /**
   * Horizontal space between neighboring nodes in the same layer when stacking
   * (see `stackIntoLayers`). In the static layout it is the box width; in the
   * simulated hierarchical one a smaller value is enough, because repulsion
   * will still rearrange X.
   */
  columnSpacing?: number;
  /**
   * Radius used by `forceCollide`. The renderer passes a larger value in
   * rectangle mode, where nodes are much wider than tall.
   */
  collisionRadius?: (node: LayoutNode) => number;
}

export class ForceLayout {
  readonly nodes: LayoutNode[];
  readonly links: ResolvedLink[];
  /** Neighbors by node index, used for the hover highlight. */
  readonly adjacency: number[][];

  private readonly simulation: Simulation<LayoutNode, LayoutLink>;

  readonly hierarchical: boolean;
  /** See `ForceLayoutOptions.staticLayout`. */
  readonly staticLayout: boolean;
  private readonly levelGap: number;

  constructor(graph: SerializedGraph, options: ForceLayoutOptions = {}) {
    this.staticLayout = options.staticLayout === true;
    // The static layout is a special case of the hierarchical one (stacked by
    // layer) that also locks X and runs no physics at all.
    this.hierarchical = options.hierarchical === true || this.staticLayout;
    const levelGap = options.levelGap ?? 130;
    this.levelGap = levelGap;
    const degrees = new Map<string, number>();
    const bump = (id: string) => degrees.set(id, (degrees.get(id) ?? 0) + 1);

    const knownIds = new Set(graph.nodes.map((node) => node.id));
    // Orphan edges (pointing to an id that never became a node) would break the
    // forceLink initialization with "node not found", so they are filtered out.
    const usableEdges = graph.edges.filter(
      (edge) => knownIds.has(edge.source) && knownIds.has(edge.target)
    );

    for (const edge of usableEdges) {
      bump(edge.source);
      bump(edge.target);
    }

    this.nodes = graph.nodes.map((node) => {
      const degree = degrees.get(node.id) ?? 0;
      const isFlowRoot = node.metadata?.[FLOW_ROOT_FLAG] === true;
      const rawDepth = node.metadata?.[FLOW_DEPTH_FLAG];
      return {
        id: node.id,
        kind: node.kind,
        label: node.label,
        filePath: node.filePath,
        startLine: node.range?.startLine,
        startColumn: node.range?.startColumn,
        degree,
        // The search root gets a minimum radius: it is often a file with few
        // importers (low degree) and would disappear in the middle of its own
        // chain if drawn at the minimum size.
        radius: isFlowRoot ? Math.max(9, radiusForDegree(degree)) : radiusForDegree(degree),
        isFlowRoot,
        depth: typeof rawDepth === "number" ? rawDepth : 0,
        metadata: node.metadata,
      };
    });

    if (this.hierarchical) this.stackIntoLayers(levelGap, options.columnSpacing ?? 90);

    if (this.staticLayout) {
      // Locks X too: no force will run to rearrange it, so the initial position
      // (column within the layer, see stackIntoLayers) is the final one.
      for (const node of this.nodes) node.fx = node.x;
    }

    // Links are resolved to node references right here, without relying on
    // forceLink: in the static layout no force is attached, and forceLink would
    // never run to make that substitution.
    const nodeById = new Map(this.nodes.map((node) => [node.id, node]));
    const links: LayoutLink[] = usableEdges.map((edge) => ({
      source: nodeById.get(edge.source)!,
      target: nodeById.get(edge.target)!,
      kind: edge.kind,
    }));

    this.simulation = forceSimulation<LayoutNode, LayoutLink>(this.nodes);

    if (!this.staticLayout) {
      this.simulation
        .force(
          "link",
          forceLink<LayoutNode, LayoutLink>(links)
            .id((node) => node.id)
            // "contains" edges (file -> gateway detected inside it) are short
            // on purpose: the gateway should orbit close to the file it came
            // from instead of floating loose.
            .distance((link) => {
              if (link.kind === "contains") return this.hierarchical ? levelGap : 18;
              return this.hierarchical ? levelGap : 42;
            })
        )
        .force(
          "charge",
          forceManyBody<LayoutNode>()
            .strength((node) => -24 - node.degree * 3)
            // Without this cap, every node repels all the others and a graph
            // with thousands of nodes becomes a diffuse cloud (besides getting
            // expensive). With a limited range, repulsion only acts on the
            // neighborhood and the clusters stay readable.
            .distanceMax(520)
            .theta(0.9)
        )
        .velocityDecay(0.45);

      if (this.hierarchical) {
        // Each node's Y is locked in `fy` (see stackIntoLayers), so
        // `forceCenter` and `forceY` would have no effect on the vertical axis
        // and would only disturb the horizontal one. What remains is weak
        // gravity on X, which keeps the chain centered on screen; the pull of
        // the edges is what aligns each child under whoever imports it.
        this.simulation.force("x", forceX<LayoutNode>(0).strength(0.05));
      } else {
        this.simulation
          .force("center", forceCenter<LayoutNode>(0, 0))
          // Disconnected components (files nobody imports) are not pulled by
          // any edge and would fly away; weak gravity toward the origin keeps
          // everything in the same frame.
          .force("x", forceX<LayoutNode>(0).strength(0.015))
          .force("y", forceY<LayoutNode>(0).strength(0.015));
      }

      if (this.hierarchical || this.nodes.length <= COLLIDE_MAX_NODES) {
        const collisionRadius =
          options.collisionRadius ?? ((node: LayoutNode) => node.radius + 2);
        this.simulation.force(
          "collide",
          forceCollide<LayoutNode>(collisionRadius).iterations(2)
        );
      }
    }

    this.simulation.stop();
    // Without this, the renderer's tick would spend a few frames redrawing for
    // nothing: with no force attached the positions no longer change, but alpha
    // would still decay on every tick() until crossing alphaMin.
    if (this.staticLayout) this.simulation.alpha(0);

    this.links = links as ResolvedLink[];

    this.adjacency = this.nodes.map(() => [] as number[]);
    for (const link of this.links) {
      const a = link.source.index;
      const b = link.target.index;
      if (a === undefined || b === undefined) continue;
      this.adjacency[a].push(b);
      this.adjacency[b].push(a);
    }
  }

  /**
   * Distributes the nodes in horizontal bands by depth and **locks the Y axis**
   * (`fy`), so the simulation can only move X.
   *
   * This is what turns the gravitational graph into a readable chain: the
   * search root at the top, what it imports in the band below, what *those*
   * import in the next one. The initial X already starts spread out within the
   * layer; if they all started at zero, repulsion would take many ticks just to
   * unstack them.
   */
  private stackIntoLayers(levelGap: number, spacing: number): void {
    const layers = new Map<number, LayoutNode[]>();
    for (const node of this.nodes) {
      const layer = layers.get(node.depth);
      if (layer) layer.push(node);
      else layers.set(node.depth, [node]);
    }

    for (const [depth, layer] of layers) {
      const offset = ((layer.length - 1) * spacing) / 2;
      layer.forEach((node, position) => {
        node.x = position * spacing - offset;
        node.y = depth * levelGap;
        node.fy = depth * levelGap;
      });
    }
  }

  /**
   * Advances one step. Returns `false` when the simulation has cooled down and
   * the renderer can stop redrawing positions.
   */
  tick(): boolean {
    if (this.simulation.alpha() <= this.simulation.alphaMin()) return false;
    this.simulation.tick();
    return true;
  }

  get alpha(): number {
    return this.simulation.alpha();
  }

  /**
   * Reheats the simulation. Used when dragging a node or by the rearrange
   * button.
   */
  reheat(alpha = 0.3): void {
    this.simulation.alpha(Math.max(this.simulation.alpha(), alpha));
  }

  /**
   * Sets/releases the alpha target, so the simulation does not cool down while
   * the user holds a node.
   */
  setAlphaTarget(target: number): void {
    this.simulation.alphaTarget(target);
  }

  /**
   * Pins a node to a position while the user drags it.
   *
   * In hierarchical mode only X follows the mouse: releasing the node from its
   * layer would destroy exactly the level-by-level reading that mode exists to
   * provide.
   */
  pinNode(node: LayoutNode, worldX: number, worldY: number): void {
    node.fx = worldX;
    node.fy = this.hierarchical ? node.depth * this.levelGap : worldY;
  }

  /**
   * Releases a dragged node. In hierarchical mode Y goes back to being locked
   * to the layer, not free; otherwise the node would "fall" out of the chain.
   */
  releaseNode(node: LayoutNode): void {
    node.fx = null;
    node.fy = this.hierarchical ? node.depth * this.levelGap : null;
  }

  /** Node closest to a point in world space, or `undefined`. */
  find(x: number, y: number, radius: number): LayoutNode | undefined {
    return this.simulation.find(x, y, radius);
  }

  /**
   * Runs several steps at once, without drawing. It gives an initial layout
   * that is already minimally organized before the first frame, instead of
   * showing the initial explosion of random positions.
   */
  warmUp(iterations: number): void {
    this.simulation.tick(iterations);
  }

  /** Box that contains every node, in world space. */
  bounds(): { minX: number; minY: number; maxX: number; maxY: number } {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const node of this.nodes) {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      if (x - node.radius < minX) minX = x - node.radius;
      if (y - node.radius < minY) minY = y - node.radius;
      if (x + node.radius > maxX) maxX = x + node.radius;
      if (y + node.radius > maxY) maxY = y + node.radius;
    }

    if (!Number.isFinite(minX)) return { minX: -1, minY: -1, maxX: 1, maxY: 1 };
    return { minX, minY, maxX, maxY };
  }

  destroy(): void {
    this.simulation.stop();
    this.simulation.on("tick", null);
  }
}

function radiusForDegree(degree: number): number {
  const radius = MIN_RADIUS + Math.sqrt(degree) * 1.7;
  return Math.min(MAX_RADIUS, radius);
}
