/**
 * Types of the graph produced by the indexer. This is the single source of
 * truth for the shape of nodes/edges: both the indexing pipeline and the
 * Webview renderer (src/graph) import from here.
 */

export interface CodeRange {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

/**
 * "file": a source file. "gateway": a point of contact with another
 * service/repository (HTTP call, API client, etc.), detected by a call pattern
 * specific to each language and enriched by GatewayEnricher with
 * company/repository. "link": a literal URL found by scanning text
 * (`UrlLinkScanner`, cross-language, no AST), deliberately with no assumption
 * about what it represents (it may be a real call, a documentation link, a
 * schema namespace...); one node per unique URL (deduplicated by host + path),
 * also eligible for the same GatewayEnricher when it matches a rule in
 * `graph.config.json`.
 */
export type GraphNodeKind = "file" | "gateway" | "link";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  filePath?: string;
  range?: CodeRange;
  metadata?: Record<string, unknown>;
}

/**
 * "imports": edge between two files (A imports B). "contains": edge between a
 * file and a node detected inside it (e.g. file -> gateway).
 */
export type GraphEdgeKind = "imports" | "contains";

export interface GraphEdge {
  source: string;
  target: string;
  kind: GraphEdgeKind;
}

export interface SerializedGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
