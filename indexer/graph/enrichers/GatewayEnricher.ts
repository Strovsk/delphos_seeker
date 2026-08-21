import type { GatewayMappingResolver } from "../../config/GatewayMappingResolver";
import type { GraphStore } from "../GraphStore";

/**
 * Applies GatewayMappingResolver to every "gateway" node in the graph,
 * attaching `metadata.company` / `metadata.repository` when there is a match in
 * graph.config.json. It works the same for gateways detected in any language
 * (TypeScript, Python, ...): this is the "cross-language" point of the
 * pipeline.
 */
export function enrichGatewayNodes(store: GraphStore, resolver: GatewayMappingResolver): void {
  for (const node of store.nodesByKind("gateway")) {
    const rawTarget = (node.metadata?.rawTarget as string | undefined) ?? node.label;
    const identity = resolver.resolve(rawTarget);
    if (identity) {
      node.metadata = { ...node.metadata, company: identity.company, repository: identity.repository };
    }
  }
}
