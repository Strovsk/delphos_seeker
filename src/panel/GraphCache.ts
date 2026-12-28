import * as vscode from "vscode";
import type { SerializedGraph } from "../../indexer/graph/types";

/**
 * Goes up whenever the graph format or the indexing logic changes, so an old
 * cache is discarded instead of wrongly reused.
 */
const CACHE_VERSION = 2;

interface CacheEnvelope {
  version: number;
  projectRoot: string;
  indexedAt: number;
  graph: SerializedGraph;
}

export interface CachedGraph {
  graph: SerializedGraph;
  indexedAt: number;
}

/**
 * Stores the result of the full indexing run on disk, in the extension's
 * storage directory.
 *
 * Reason: scanning and parsing the whole repository takes from tens of seconds
 * to minutes in a monorepo. Without a cache, that would happen every time the
 * panel opened, which in practice makes the full graph unusable day to day.
 *
 * It lives in a file, not in `workspaceState`: `Memento` is made for small
 * pieces of state, and a real graph easily exceeds a few MB of JSON.
 */
export class GraphCache {
  constructor(private readonly context: vscode.ExtensionContext) {}

  async read(projectRoot: string): Promise<CachedGraph | undefined> {
    const uri = this.fileFor(projectRoot);
    if (!uri) return undefined;

    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      const envelope = JSON.parse(new TextDecoder().decode(bytes)) as CacheEnvelope;

      // A cache from another project or an earlier format is worse than none:
      // it would be displayed as if it belonged to this workspace.
      if (envelope.version !== CACHE_VERSION) return undefined;
      if (envelope.projectRoot !== projectRoot) return undefined;
      if (!envelope.graph?.nodes) return undefined;

      return { graph: envelope.graph, indexedAt: envelope.indexedAt };
    } catch {
      // Missing or corrupted makes no difference: reindex.
      return undefined;
    }
  }

  async write(projectRoot: string, graph: SerializedGraph): Promise<void> {
    const uri = this.fileFor(projectRoot);
    if (!uri) return;

    const envelope: CacheEnvelope = {
      version: CACHE_VERSION,
      projectRoot,
      indexedAt: Date.now(),
      graph,
    };

    try {
      await vscode.workspace.fs.createDirectory(this.context.globalStorageUri);
      await vscode.workspace.fs.writeFile(
        uri,
        new TextEncoder().encode(JSON.stringify(envelope))
      );
    } catch (error) {
      // Failing to write the cache must not take down the indexing: the graph
      // is ready and that is what the user asked for.
      console.error("Delphos: could not write the index cache", error);
    }
  }

  async clear(projectRoot: string): Promise<void> {
    const uri = this.fileFor(projectRoot);
    if (!uri) return;
    try {
      await vscode.workspace.fs.delete(uri);
    } catch {
      /* it was already gone */
    }
  }

  /**
   * One file per project, named by a hash of the path, so several workspaces do
   * not fight over the same cache.
   */
  private fileFor(projectRoot: string): vscode.Uri | undefined {
    const key = hashPath(projectRoot);
    return vscode.Uri.joinPath(this.context.globalStorageUri, `graph-${key}.json`);
  }
}

/**
 * Short and stable hash (FNV-1a): it only needs to tell projects apart, not
 * resist an adversarial collision.
 */
function hashPath(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}
