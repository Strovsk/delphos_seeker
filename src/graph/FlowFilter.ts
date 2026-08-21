import type { GraphNode, SerializedGraph } from "./types";

/**
 * Marks, in the node's `metadata`, that it was the starting point of the
 * search. The renderer uses it to highlight the node in the middle of the
 * chain.
 */
export const FLOW_ROOT_FLAG = "delphosFlowRoot";

/**
 * Distance, in import hops, between the node and the search root. It is what
 * lets the renderer stack the chain in layers from top to bottom instead of
 * letting it float.
 */
export const FLOW_DEPTH_FLAG = "delphosFlowDepth";

export interface FlowFilterOutcome {
  /** Subgraph with the root and everything it reaches. */
  graph: SerializedGraph;
  /** How many roots started the traversal. */
  matchCount: number;
  /** Total nodes in the subgraph (roots + the whole chain). */
  reachedCount: number;
  /** Maximum depth reached from the roots. */
  maxDepth: number;
}

/**
 * Filters the graph by **import flow** starting from the files that match
 * `query`.
 *
 * The search finds the nodes whose path contains the typed text and, from them,
 * walks the edges *in the direction of the import* (`source` imports `target`),
 * with no depth limit. Searching for `src/app/myPage/page` returns that file,
 * the components it imports, the actions those components import, and so on:
 * the whole chain.
 *
 * `contains` edges are walked too, so that gateways detected inside the files
 * of the chain show up with it.
 *
 * The traversal only goes "forward" on purpose: whoever imports the searched
 * file is **not** included. Those are different questions ("what does this
 * depend on?" vs. "what breaks if I touch this?") and mixing them would return
 * half the repository for any widely shared file.
 */
export function filterByImportFlow(graph: SerializedGraph, query: string): FlowFilterOutcome {
  const needle = normalize(query);

  if (!needle) {
    return { graph, matchCount: graph.nodes.length, reachedCount: graph.nodes.length, maxDepth: 0 };
  }

  const roots = graph.nodes.filter((node) => matches(node, needle)).map((node) => node.id);
  if (roots.length === 0) {
    return { graph: { nodes: [], edges: [] }, matchCount: 0, reachedCount: 0, maxDepth: 0 };
  }

  return { ...traverseForward(graph, roots), matchCount: roots.length };
}

/**
 * Same as `filterByImportFlow`, but the roots are already known by id instead
 * of by search text. Used by the tree view, which anchors on a specific node
 * (the selected file) without having to match any text.
 */
export function filterFromRootIds(graph: SerializedGraph, rootIds: string[]): FlowFilterOutcome {
  const knownIds = new Set(graph.nodes.map((node) => node.id));
  const roots = rootIds.filter((id) => knownIds.has(id));

  if (roots.length === 0) {
    return { graph: { nodes: [], edges: [] }, matchCount: 0, reachedCount: 0, maxDepth: 0 };
  }

  return { ...traverseForward(graph, roots), matchCount: roots.length };
}

/**
 * Files that nobody imports within the graph: natural candidates for the root
 * of the tree view when no file is selected (for example, a whole workspace
 * graph just loaded from the cache, with no "from a file" indexing behind it).
 *
 * When no node qualifies (fully cyclic graph, or no "file" nodes), the first
 * nodes of the graph become roots anyway: an arbitrary tree is still more
 * useful than an empty screen.
 */
export function findEntryPoints(graph: SerializedGraph, cap: number): string[] {
  const imported = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.kind === "imports") imported.add(edge.target);
  }

  const entries = graph.nodes.filter((node) => node.kind === "file" && !imported.has(node.id));
  if (entries.length > 0) return entries.slice(0, cap).map((node) => node.id);

  return graph.nodes.slice(0, cap).map((node) => node.id);
}

/**
 * "Forward" BFS from an already resolved set of roots: the core shared by
 * `filterByImportFlow` and `filterFromRootIds`.
 */
function traverseForward(
  graph: SerializedGraph,
  roots: string[]
): Omit<FlowFilterOutcome, "matchCount"> {
  const byId = new Map<string, GraphNode>();
  for (const node of graph.nodes) byId.set(node.id, node);

  const outgoing = new Map<string, string[]>();
  for (const edge of graph.edges) {
    // Orphan edges (whose target never became a node) exist: the resolver may
    // point to a file the scanner ignored. Following them would break the
    // assembly of the subgraph.
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    const list = outgoing.get(edge.source);
    if (list) list.push(edge.target);
    else outgoing.set(edge.source, [edge.target]);
  }

  // BFS: the queue guarantees that each node gets the smallest depth that leads
  // to it, which is what makes sense to show when there are several paths.
  const depth = new Map<string, number>();
  const queue: string[] = [];
  for (const id of roots) {
    if (!byId.has(id) || depth.has(id)) continue;
    depth.set(id, 0);
    queue.push(id);
  }

  let maxDepth = 0;
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    const currentDepth = depth.get(current) ?? 0;
    if (currentDepth > maxDepth) maxDepth = currentDepth;

    for (const next of outgoing.get(current) ?? []) {
      if (depth.has(next)) continue;
      depth.set(next, currentDepth + 1);
      queue.push(next);
    }
  }

  const rootSet = new Set(roots);
  const nodes = graph.nodes
    .filter((node) => depth.has(node.id))
    .map((node) => ({
      ...node,
      metadata: {
        ...node.metadata,
        [FLOW_DEPTH_FLAG]: depth.get(node.id) ?? 0,
        ...(rootSet.has(node.id) ? { [FLOW_ROOT_FLAG]: true } : {}),
      },
    }));

  const edges = graph.edges.filter((edge) => depth.has(edge.source) && depth.has(edge.target));

  return { graph: { nodes, edges }, reachedCount: nodes.length, maxDepth };
}

/**
 * Compares against the label (relative path) and the absolute path, so it works
 * both with `src/app/page.tsx` and when pasting a full path. Windows separators
 * are normalized.
 */
function matches(node: GraphNode, needle: string): boolean {
  if (normalize(node.label).includes(needle)) return true;
  return node.filePath ? normalize(node.filePath).includes(needle) : false;
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\\/g, "/").replace(/^\.\//, "");
}
