import { createHash } from "node:crypto";

interface CacheEntry<TTree> {
  hash: string;
  tree: TTree;
}

/**
 * Cache of content hash + already parsed tree, used for incremental reparsing:
 * if a file's content has not changed since the last indexing run, we reuse the
 * tree instead of running tree-sitter again.
 */
export class IncrementalCache<TTree = unknown> {
  private readonly entries = new Map<string, CacheEntry<TTree>>();

  hasChanged(filePath: string, content: string): boolean {
    const existing = this.entries.get(filePath);
    if (!existing) return true;
    return existing.hash !== this.hashContent(content);
  }

  get(filePath: string): TTree | undefined {
    return this.entries.get(filePath)?.tree;
  }

  set(filePath: string, content: string, tree: TTree): void {
    this.entries.set(filePath, { hash: this.hashContent(content), tree });
  }

  invalidate(filePath: string): void {
    this.entries.delete(filePath);
  }

  clear(): void {
    this.entries.clear();
  }

  private hashContent(content: string): string {
    return createHash("sha1").update(content).digest("hex");
  }
}
