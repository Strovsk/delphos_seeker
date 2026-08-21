import type { GraphEdge, GraphNode, GraphNodeKind, SerializedGraph } from "./types";

/**
 * In-memory graph structure, serializable to JSON (which is what travels to the
 * Webview via `postMessage`).
 */
export class GraphStore {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly edges: GraphEdge[] = [];

  addNode(node: GraphNode): void {
    this.nodes.set(node.id, node);
  }

  addEdge(edge: GraphEdge): void {
    this.edges.push(edge);
  }

  getNode(id: string): GraphNode | undefined {
    return this.nodes.get(id);
  }

  nodesByKind(kind: GraphNodeKind): GraphNode[] {
    return [...this.nodes.values()].filter((node) => node.kind === kind);
  }

  get nodeCount(): number {
    return this.nodes.size;
  }

  get edgeCount(): number {
    return this.edges.length;
  }

  toJSON(): SerializedGraph {
    return { nodes: [...this.nodes.values()], edges: [...this.edges] };
  }

  static fromJSON(data: SerializedGraph): GraphStore {
    const store = new GraphStore();
    for (const node of data.nodes) store.addNode(node);
    for (const edge of data.edges) store.addEdge(edge);
    return store;
  }
}
