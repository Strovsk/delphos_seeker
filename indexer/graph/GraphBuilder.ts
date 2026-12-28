import * as path from "node:path";
import type { NodeSpec } from "../languages/LanguageModule";
import { normalizeLinkUrl, type DetectedLink } from "../core/UrlLinkScanner";
import type { FrameworkId } from "../frameworks/FrameworkClassifier";
import { GraphStore } from "./GraphStore";
import type { GraphNode } from "./types";

/**
 * Convenience API used by the Indexer to build the GraphStore: file nodes,
 * import edges and detected nodes (e.g. gateways) with their "contains" edge
 * back to the file that holds them.
 */
export class GraphBuilder {
  private readonly store = new GraphStore();
  /**
   * Normalized URL -> id of the "link" node already created for it. This is
   * what guarantees one node per unique URL instead of one per occurrence (see
   * `addLinkNode`).
   */
  private readonly linkNodesByUrl = new Map<string, string>();
  /**
   * "file -> node" pairs already connected, so the edge is not duplicated when
   * the same URL appears more than once in the same file.
   */
  private readonly linkEdgeKeys = new Set<string>();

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

  /**
   * Stores the result of `FrameworkRegistry.classifyAll()` on the matching
   * "file" node as `metadata.frameworkRoles`, later read by `GraphRenderer`
   * (`baseTint`) to pick the color according to the framework selected in the
   * HUD (see `spec/proposals/framework-node-coloring.md`). Called right after
   * `addFileNode()` for the same file: "processing after the record is built"
   * is satisfied by decorating the freshly created node, not by a second pass
   * over the whole `GraphStore`.
   */
  setFrameworkRoles(filePath: string, roles: Partial<Record<FrameworkId, string>>): void {
    if (Object.keys(roles).length === 0) return;
    const node = this.store.getNode(this.fileNodeId(filePath));
    if (!node) return;
    node.metadata = { ...node.metadata, frameworkRoles: roles };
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

  /**
   * Records a URL detected by `UrlLinkScanner`, deduplicating by normalized URL
   * (see `normalizeLinkUrl`) instead of creating one node per occurrence: the
   * same base URL referenced by several files becomes a single "link" node with
   * a "contains" edge from each file that references it, instead of N
   * identical, disconnected nodes. The node's `label`/`range` stay tied to the
   * first occurrence found, just as a convenience for the "Open file" button to
   * point somewhere; `metadata.occurrenceCount` keeps how many times the URL
   * appeared in total, counting repetitions inside the same file.
   */
  addLinkNode(ownerFile: string, link: DetectedLink): void {
    const normalized = normalizeLinkUrl(link.url);
    let id = this.linkNodesByUrl.get(normalized);

    if (!id) {
      id = `link:${normalized}`;
      this.linkNodesByUrl.set(normalized, id);
      this.store.addNode({
        id,
        kind: "link",
        label: link.url,
        filePath: ownerFile,
        range: link.range,
        metadata: { rawTarget: link.url, matchKind: link.matchKind, occurrenceCount: 1 },
      });
    } else {
      const node = this.store.getNode(id);
      if (node) {
        const previousCount =
          typeof node.metadata?.occurrenceCount === "number" ? node.metadata.occurrenceCount : 1;
        // If a later occurrence has a literal scheme (high confidence) and the
        // node had only been seen through a "path" match (low confidence) so
        // far, the node's confidence goes up. It never goes down: once
        // confirmed as a real URL somewhere, it stays that way.
        const upgradedKind =
          node.metadata?.matchKind === "path" && link.matchKind === "scheme"
            ? "scheme"
            : node.metadata?.matchKind;
        node.metadata = { ...node.metadata, matchKind: upgradedKind, occurrenceCount: previousCount + 1 };
      }
    }

    const edgeKey = `${this.fileNodeId(ownerFile)}->${id}`;
    if (this.linkEdgeKeys.has(edgeKey)) return;
    this.linkEdgeKeys.add(edgeKey);
    this.store.addEdge({ source: this.fileNodeId(ownerFile), target: id, kind: "contains" });
  }

  build(): GraphStore {
    return this.store;
  }

  private fileNodeId(filePath: string): string {
    return `file:${filePath}`;
  }
}
