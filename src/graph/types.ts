/**
 * Re-exports the canonical graph types (defined in `indexer/graph/types.ts`) to
 * the Webview side, so there are not two diverging definitions of the same data
 * format.
 */
export type { CodeRange, GraphEdge, GraphEdgeKind, GraphNode, GraphNodeKind, SerializedGraph } from "../../indexer/graph/types";
