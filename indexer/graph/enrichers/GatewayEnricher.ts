import type { GatewayMappingResolver } from "../../config/GatewayMappingResolver";
import type { GraphStore } from "../GraphStore";
import type { GraphNodeKind } from "../types";

/**
 * Applies GatewayMappingResolver to every node of a given kind in the graph,
 * attaching `metadata.company` / `metadata.repository` when there is a match in
 * graph.config.json. It works the same for any language (TypeScript, Python,
 * ...): this is the "cross-language" point of the pipeline.
 */
function enrichNodesOfKind(store: GraphStore, resolver: GatewayMappingResolver, kind: GraphNodeKind): void {
  for (const node of store.nodesByKind(kind)) {
    const rawTarget = (node.metadata?.rawTarget as string | undefined) ?? node.label;
    const identity = resolver.resolve(rawTarget);
    if (identity) {
      node.metadata = { ...node.metadata, company: identity.company, repository: identity.repository };
    }
  }
}

export function enrichGatewayNodes(store: GraphStore, resolver: GatewayMappingResolver): void {
  enrichNodesOfKind(store, resolver, "gateway");
}

/**
 * Same resolution, applied to "link" nodes (`UrlLinkScanner`). The resolver
 * does not know (and does not need to know) whether the raw string came from a
 * recognized call pattern or from a loose URL in the text; it only matches a
 * regex against `rawTarget`. This lets the user optionally state "this URL
 * belongs to company X" through `graph.config.json` without link detection
 * itself having to assume anything about what the URL represents.
 */
export function enrichLinkNodes(store: GraphStore, resolver: GatewayMappingResolver): void {
  enrichNodesOfKind(store, resolver, "link");
}
