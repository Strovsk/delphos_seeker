import * as fs from "node:fs/promises";
import { FileScanner } from "./core/FileScanner";
import { IncrementalCache } from "./core/IncrementalCache";
import { LanguageRegistry } from "./core/LanguageRegistry";
import { ParserPool } from "./core/ParserPool";
import { scanForLinks } from "./core/UrlLinkScanner";
import { GatewayMappingResolver } from "./config/GatewayMappingResolver";
import { GraphConfig } from "./config/GraphConfig";
import { GraphBuilder } from "./graph/GraphBuilder";
import { enrichGatewayNodes, enrichLinkNodes } from "./graph/enrichers/GatewayEnricher";
import type { GraphStore } from "./graph/GraphStore";
import { FrameworkRegistry } from "./frameworks/FrameworkRegistry";
import type { LanguageModule } from "./languages/LanguageModule";
import { PhpLanguageModule } from "./languages/php";
import { PythonLanguageModule } from "./languages/python";
import { TypeScriptLanguageModule } from "./languages/typescript";

/**
 * "scanning": walking the disk, the total is not known yet.
 * "parsing": the total is known and `processed` advances up to it.
 */
export interface IndexProgress {
  phase: "scanning" | "parsing";
  processed: number;
  total: number;
  currentFile?: string;
}

export interface IndexerOptions {
  projectRoot: string;
  /**
   * Called periodically during `indexWorkspace()`. See `PROGRESS_INTERVAL` for
   * the frequency.
   */
  onProgress?: (progress: IndexProgress) => void;
}

/**
 * How many files between progress reports. Reporting on every file would flood
 * the Webview with messages and cost more than the parsing itself in large
 * repositories.
 */
const PROGRESS_INTERVAL = 25;

/**
 * Orchestrates the full indexing pipeline:
 *
 *   FileScanner → LanguageRegistry → ParserPool → tree-sitter AST
 *     → module.extractImports() / module.detectNodes() / scanForLinks()
 *     → module.resolveImport() / GraphBuilder
 *     → FrameworkRegistry.classifyAll() (role layer per framework)
 *     → GraphStore → GatewayEnricher (gateways and links)
 *
 * `scanForLinks()` (see `core/UrlLinkScanner.ts`) is the only step that does
 * not depend on a `LanguageModule`: it runs over the raw `sourceText`,
 * cross-language, and uses the `range`s already returned by
 * `extractImports()`/`detectNodes()` so it does not detect again, as a loose
 * "link", something that already became an import or a gateway.
 *
 * `FrameworkRegistry.classifyAll()` (see `frameworks/`) runs right after
 * `builder.addFileNode()`, also over the `sourceText` already in memory, for
 * the same reason as `scanForLinks()`: it is the only point where the raw text
 * is still available without extra I/O. Unlike `scanForLinks()`, it does not
 * depend on import/gateway `range`s, only on the file path and (sometimes) on
 * the first line of the text.
 *
 * Public API of the extension: `new Indexer({ projectRoot }).indexWorkspace()`.
 *
 * Two entry modes:
 *   - `indexFromFile(entry)`: walks only the import chain starting from one
 *     file. Fast, and it is what drag and drop uses.
 *   - `indexWorkspace()`: scans the whole repository. Expensive (validated on
 *     4,051 nodes / 9,048 edges), so GraphPanel caches the result instead of
 *     redoing it every time the panel opens.
 *
 * Go is not registered yet (support is [future]).
 */
export class Indexer {
  private readonly scanner = new FileScanner();
  private readonly registry = new LanguageRegistry();
  private readonly parserPool = new ParserPool();
  private readonly cache = new IncrementalCache();
  private readonly frameworks = new FrameworkRegistry();
  private readonly projectRoot: string;
  private readonly onProgress?: (progress: IndexProgress) => void;

  constructor(options: IndexerOptions) {
    this.projectRoot = options.projectRoot;
    this.onProgress = options.onProgress;
    this.registry.register(new TypeScriptLanguageModule(this.projectRoot));
    this.registry.register(new PythonLanguageModule(this.projectRoot));
    this.registry.register(new PhpLanguageModule());
    // GoLanguageModule is not registered yet: Go support is [future].
  }

  /**
   * Indexes **starting from one file** instead of scanning the whole
   * repository.
   *
   * Walks the import chain breadth-first: parses the entry file, resolves its
   * imports, enqueues each resolved file and repeats. It only touches what is
   * reachable from the entry. In a monorepo that is the difference between
   * seconds and minutes, and it is what makes drag and drop feel instant.
   *
   * `FileScanner` takes no part here: the import graph itself is what discovers
   * the files.
   */
  async indexFromFile(entryPath: string): Promise<GraphStore> {
    const config = GraphConfig.load(this.projectRoot);
    const gatewayResolver = new GatewayMappingResolver(config.gateways);
    const builder = new GraphBuilder();

    const queue: string[] = [entryPath];
    const seen = new Set<string>([entryPath]);
    let processed = 0;

    this.onProgress?.({ phase: "parsing", processed: 0, total: 1 });

    for (let head = 0; head < queue.length; head += 1) {
      const filePath = queue[head];
      const module = this.registry.getForFile(filePath);
      if (!module) continue;

      builder.addFileNode(filePath, this.projectRoot);

      let sourceText: string;
      try {
        sourceText = await fs.readFile(filePath, "utf8");
      } catch {
        // Import resolved to a path that no longer exists: it becomes a leaf
        // node instead of taking down the whole indexing run.
        continue;
      }

      builder.setFrameworkRoles(filePath, this.frameworks.classifyAll(filePath, this.projectRoot, sourceText));

      const tree = await this.parserPool.parse(module.grammarId(filePath), sourceText);
      this.cache.set(filePath, sourceText, tree);

      const importSpecs = module.extractImports(tree, filePath, sourceText);
      for (const importSpec of importSpecs) {
        const resolved = module.resolveImport(importSpec, filePath, this.projectRoot);
        if (!resolved) continue;

        builder.addImportEdge(filePath, resolved);

        if (!seen.has(resolved)) {
          seen.add(resolved);
          queue.push(resolved);
        }
      }

      const nodeSpecs = module.detectNodes(tree, filePath, sourceText);
      for (const nodeSpec of nodeSpecs) {
        builder.addDetectedNode(filePath, nodeSpec);
      }

      const excludeRanges = [...importSpecs.map((spec) => spec.range), ...nodeSpecs.map((spec) => spec.range)];
      for (const link of scanForLinks(sourceText, excludeRanges)) {
        builder.addLinkNode(filePath, link);
      }

      processed += 1;
      if (processed % PROGRESS_INTERVAL === 0) {
        // The total grows while walking, which is the nature of a crawl.
        // Reporting the current queue is honest: it shows progress without
        // inventing a denominator that does not exist yet.
        this.onProgress?.({ phase: "parsing", processed, total: queue.length, currentFile: filePath });
        await yieldToEventLoop();
      }
    }

    this.onProgress?.({ phase: "parsing", processed, total: processed });

    const store = builder.build();
    enrichGatewayNodes(store, gatewayResolver);
    enrichLinkNodes(store, gatewayResolver);
    return store;
  }

  async indexWorkspace(): Promise<GraphStore> {
    const config = GraphConfig.load(this.projectRoot);
    const gatewayResolver = new GatewayMappingResolver(config.gateways);

    const builder = new GraphBuilder();

    this.onProgress?.({ phase: "scanning", processed: 0, total: 0 });
    const files = await this.scanner.scan({ rootDir: this.projectRoot });

    // The total must count only what will actually be parsed: including files
    // without a LanguageModule (images, .json, .md…) would make the counter
    // stop well before the end and look stuck.
    const targets: Array<{ filePath: string; module: LanguageModule }> = [];
    for (const filePath of files) {
      const module = this.registry.getForFile(filePath);
      if (module) targets.push({ filePath, module });
    }

    const total = targets.length;
    let processed = 0;
    this.onProgress?.({ phase: "parsing", processed, total });

    for (const { filePath, module } of targets) {
      builder.addFileNode(filePath, this.projectRoot);

      const sourceText = await fs.readFile(filePath, "utf8");

      // Outside the cache `if` on purpose: this is path + (sometimes) the first
      // line of the file and does not need tree-sitter to reparse anything.
      // Reusing the old tree should not mean losing the node's framework role.
      builder.setFrameworkRoles(filePath, this.frameworks.classifyAll(filePath, this.projectRoot, sourceText));

      if (this.cache.hasChanged(filePath, sourceText)) {
        const tree = await this.parserPool.parse(module.grammarId(filePath), sourceText);
        this.cache.set(filePath, sourceText, tree);

        const importSpecs = module.extractImports(tree, filePath, sourceText);
        for (const importSpec of importSpecs) {
          const resolved = module.resolveImport(importSpec, filePath, this.projectRoot);
          if (resolved) builder.addImportEdge(filePath, resolved);
        }

        const nodeSpecs = module.detectNodes(tree, filePath, sourceText);
        for (const nodeSpec of nodeSpecs) {
          builder.addDetectedNode(filePath, nodeSpec);
        }

        const excludeRanges = [...importSpecs.map((spec) => spec.range), ...nodeSpecs.map((spec) => spec.range)];
        for (const link of scanForLinks(sourceText, excludeRanges)) {
          builder.addLinkNode(filePath, link);
        }
      }

      processed += 1;

      if (processed % PROGRESS_INTERVAL === 0 || processed === total) {
        this.onProgress?.({ phase: "parsing", processed, total, currentFile: filePath });
        // Parsing is synchronous and takes over the extension host thread.
        // Without yielding to the event loop, VS Code freezes and the progress
        // messages would only reach the Webview at the end, so in practice
        // there would be no progress at all.
        await yieldToEventLoop();
      }
    }

    const store = builder.build();
    enrichGatewayNodes(store, gatewayResolver);
    enrichLinkNodes(store, gatewayResolver);
    return store;
  }
}

function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => setImmediate(resolve));
}
