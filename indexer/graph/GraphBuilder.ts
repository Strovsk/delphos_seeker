import * as path from "node:path";
import type { NodeSpec } from "../languages/LanguageModule";
import { GraphStore } from "./GraphStore";
import type { GraphNode } from "./types";

/**
 * Convenience API used by the Indexer to build the GraphStore: file nodes,
 * import edges and detected nodes (e.g. gateways) with their "contains" edge
 * back to the file that holds them.
 */
export class GraphBuilder {
  private readonly store = new GraphStore();

  addFileNode(filePath: string, projectRoot: string): void {
    const id = this.fileNodeId(filePath);
    if (this.store.getNode(id)) return;

    this.store.addNode({
      id,
      kind: "file",
      label: path.relative(projectRoot, filePath),
      filePath,
    });
  }

  addImportEdge(fromFile: string, toFile: string): void {
    this.store.addEdge({
      source: this.fileNodeId(fromFile),
      target: this.fileNodeId(toFile),
      kind: "imports",
    });
  }

  addDetectedNode(ownerFile: string, spec: NodeSpec): void {
    const id = `${spec.kind}:${ownerFile}:${spec.range.startLine}:${spec.range.startColumn}`;

    const node: GraphNode = {
      id,
      kind: spec.kind,
      label: spec.label,
      filePath: ownerFile,
      range: spec.range,
      metadata: spec.metadata,
    };

    this.store.addNode(node);
    this.store.addEdge({ source: this.fileNodeId(ownerFile), target: id, kind: "contains" });
  }

  build(): GraphStore {
    return this.store;
  }

  private fileNodeId(filePath: string): string {
    return `file:${filePath}`;
  }
}
