import * as path from "node:path";
import * as vscode from "vscode";
import type { FrameworkId } from "../../indexer/frameworks/FrameworkClassifier";
import type { SerializedGraph } from "../../indexer/graph/types";
import { CoreClient } from "../core/CoreClient";
import { getWebviewContent } from "../webview/getWebviewContent";
import { GraphCache } from "./GraphCache";

/**
 * Manages the life cycle of the panel (Webview) that hosts the graph.
 *
 * Message protocol with the Webview:
 *
 *   Webview → extension
 *     webview:ready          the bundle loaded and can receive the graph
 *     file:drop              a file was dropped on the panel (uri)
 *     index:all              explicit request to index the whole workspace
 *     node:open              open a node's file in the editor
 *
 *   extension → Webview
 *     index:start            indexing started (label describes the source)
 *     index:progress         progress (phase, processed, total, currentFile)
 *     graph:update           graph ready (payload: SerializedGraph,
 *     entryFilePath?, detectedFramework?)
 *     index:error            indexing failed
 *     graph:empty            nothing in cache: invitation to drag a file
 *
 * `entryFilePath` in `graph:update` is the file that originated the indexing
 * (it only exists when it came from `indexFile`: dragging a file or the context
 * menu). The Webview uses it as the default root of the tree view; without it
 * (whole workspace indexing, or restored from cache), the tree anchors on the
 * entry points of the graph.
 *
 * `webview:ready` is not ceremony: a `postMessage` sent before the Webview's
 * `<script>` runs is simply lost. The last graph is kept in `latestGraph` and
 * is sent (again) when the Webview announces itself, which also makes the panel
 * recover when it is shown again.
 *
 * **The panel does not index anything on its own when it opens.** Either there
 * is a full index in cache (loaded right away), or it waits for the user to
 * drag a file. Indexing a whole repository every time the panel opens is too
 * expensive to be the default behavior.
 */
export class GraphPanel {
  public static currentPanel: GraphPanel | undefined;

  private static readonly viewType = "delphos.graph";

  private readonly panel: vscode.WebviewPanel;
  private readonly cache: GraphCache;
  private readonly core: CoreClient;
  private disposables: vscode.Disposable[] = [];
  private latestGraph: SerializedGraph | undefined;
  /**
   * File that originated `latestGraph` (see the protocol comment above). Sent
   * again together with the graph when it is restored from memory, so the tree
   * view knows where to anchor even after the panel is hidden and shown again.
   */
  private latestEntryFilePath: string | undefined;
  private latestFramework: FrameworkId | undefined;
  private webviewReady = false;
  private indexing = false;

  public static createOrShow(context: vscode.ExtensionContext): void {
    const column = vscode.window.activeTextEditor
      ? vscode.window.activeTextEditor.viewColumn
      : undefined;

    if (GraphPanel.currentPanel) {
      GraphPanel.currentPanel.panel.reveal(column);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      GraphPanel.viewType,
      "Delphos — Gravitational Graph",
      column ?? vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "dist", "webview")],
      }
    );

    GraphPanel.currentPanel = new GraphPanel(panel, context);
  }

  /** Opens the panel (if needed) and builds the graph from a file. */
  public static openForFile(context: vscode.ExtensionContext, filePath: string): void {
    GraphPanel.createOrShow(context);
    void GraphPanel.currentPanel?.indexFile(filePath);
  }

  /** Opens the panel (if needed) and starts the full indexing. */
  public static openAndIndexWorkspace(context: vscode.ExtensionContext): void {
    GraphPanel.createOrShow(context);
    void GraphPanel.currentPanel?.indexEverything();
  }

  private constructor(panel: vscode.WebviewPanel, context: vscode.ExtensionContext) {
    this.panel = panel;
    this.cache = new GraphCache(context);
    this.core = new CoreClient(path.join(context.extensionPath, "dist", "core"));

    const scriptUri = this.panel.webview.asWebviewUri(
      vscode.Uri.joinPath(context.extensionUri, "dist", "webview", "graph.js")
    );
    this.panel.webview.html = getWebviewContent(this.panel.webview.cspSource, scriptUri.toString());

    this.panel.webview.onDidReceiveMessage(
      (message) => this.handleMessage(message),
      null,
      this.disposables
    );

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
  }

  // ------------------------------------------------------------ Input

  private handleMessage(message: unknown): void {
    if (typeof message !== "object" || message === null) return;
    const payload = message as {
      type?: string;
      uri?: string;
      filePath?: string;
      line?: number;
      column?: number;
    };

    switch (payload.type) {
      case "webview:ready":
        this.webviewReady = true;
        void this.restoreFromCache();
        break;

      case "file:drop":
        if (payload.uri) void this.indexFromDroppedUri(payload.uri);
        break;

      case "index:all":
        void this.indexEverything();
        break;

      case "node:open":
        if (payload.filePath) void this.openFile(payload.filePath, payload.line, payload.column);
        break;

      default:
        break;
    }
  }

  // ---------------------------------------------------------- Indexing

  private get projectRoot(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }

  private async restoreFromCache(): Promise<void> {
    // A command may have opened the panel and started the indexing before the
    // Webview finished loading; in that case the correct state is "indexing",
    // not the invitation to drag a file.
    if (this.indexing && !this.latestGraph) {
      this.post({ type: "index:start" });
      return;
    }

    if (this.latestGraph) {
      this.post({
        type: "graph:update",
        graph: this.latestGraph,
        source: "memory",
        entryFilePath: this.latestEntryFilePath,
        detectedFramework: this.latestFramework,
      });
      return;
    }

    const projectRoot = this.projectRoot;
    if (!projectRoot) {
      this.post({ type: "graph:empty" });
      return;
    }

    const cached = await this.cache.read(projectRoot);
    if (!cached) {
      this.post({ type: "graph:empty" });
      return;
    }

    const detectedFramework = await this.detectFramework(projectRoot);
    if (this.indexing || this.latestGraph) return;

    this.latestGraph = cached.graph;
    this.latestFramework = detectedFramework;
    this.post({
      type: "graph:update",
      graph: cached.graph,
      source: `full index in cache (${new Date(cached.indexedAt).toLocaleString("en-US")})`,
      detectedFramework,
    });
  }

  private async indexFromDroppedUri(rawUri: string): Promise<void> {
    const projectRoot = this.projectRoot;
    if (!projectRoot) {
      this.post({ type: "index:error", message: "Open a folder/workspace before indexing." });
      return;
    }

    let filePath: string;
    try {
      filePath = vscode.Uri.parse(rawUri).fsPath;
    } catch {
      this.post({ type: "index:error", message: `Could not understand the dropped file (${rawUri}).` });
      return;
    }

    await this.indexFile(filePath);
  }

  public async indexFile(filePath: string): Promise<void> {
    await this.runIndexing(
      `from ${vscode.workspace.asRelativePath(filePath)}`,
      // Partial graph: caching it would overwrite the full index with a slice
      // of a single chain. `entryFilePath` is the filePath itself, the one the
      // tree view uses as its default root.
      { persist: false, entryFilePath: filePath }
    );
  }

  public async indexEverything(): Promise<void> {
    // No entryFilePath: the whole workspace does not have a single starting
    // file, so the tree will anchor on the entry points of the graph.
    await this.runIndexing("the whole workspace", { persist: true });
  }

  private async runIndexing(
    label: string,
    options: { persist: boolean; entryFilePath?: string }
  ): Promise<void> {
    const projectRoot = this.projectRoot;
    if (!projectRoot) {
      this.post({ type: "index:error", message: "Open a folder/workspace to index." });
      return;
    }

    // Two concurrent indexing runs would fight over the same panel, and the
    // second would overwrite the first halfway through.
    if (this.indexing) return;
    this.indexing = true;

    this.post({ type: "index:start", label });

    try {
      const { graph, detectedFramework } = await this.core.index(projectRoot, options.entryFilePath, (progress) =>
        this.post({ type: "index:progress", ...progress })
      );
      this.latestGraph = graph;
      this.latestEntryFilePath = options.entryFilePath;
      this.latestFramework = detectedFramework ?? undefined;

      this.post({
        type: "graph:update",
        graph,
        source: label,
        entryFilePath: options.entryFilePath,
        detectedFramework: this.latestFramework,
      });

      if (options.persist) await this.cache.write(projectRoot, graph);

      vscode.window.setStatusBarMessage(
        `Delphos: ${graph.nodes.length} node(s), ${graph.edges.length} edge(s) indexed.`,
        5000
      );
    } catch (error) {
      if (GraphPanel.currentPanel !== this) return;
      console.error("Delphos: failed to index", error);
      const description = describeError(error);
      this.post({ type: "index:error", message: description });
      vscode.window.showErrorMessage(`Delphos: failed to index (${description})`);
    } finally {
      this.indexing = false;
    }
  }

  private async detectFramework(projectRoot: string): Promise<FrameworkId | undefined> {
    try {
      return await this.core.detectFramework(projectRoot);
    } catch (error) {
      console.error("Delphos: failed to detect the framework", error);
      return undefined;
    }
  }

  private async openFile(filePath: string, line?: number, column?: number): Promise<void> {
    try {
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
      // The positions come from tree-sitter, which counts rows/columns from
      // zero, the same base as vscode.Position, so there is no conversion to do
      // here.
      const position = new vscode.Position(Math.max(0, line ?? 0), Math.max(0, column ?? 0));
      await vscode.window.showTextDocument(document, {
        selection: new vscode.Range(position, position),
        preview: true,
        viewColumn: vscode.ViewColumn.Beside,
      });
    } catch (error) {
      vscode.window.showErrorMessage(
        `Delphos: could not open ${filePath} (${describeError(error)})`
      );
    }
  }

  private post(message: unknown): void {
    if (!this.webviewReady) return;
    void this.panel.webview.postMessage(message);
  }

  public dispose(): void {
    GraphPanel.currentPanel = undefined;

    this.core.dispose();
    this.panel.dispose();
    while (this.disposables.length) {
      const disposable = this.disposables.pop();
      disposable?.dispose();
    }
  }
}

/**
 * Some internal errors from web-tree-sitter/emscripten arrive with an empty
 * `.message` (known bug: `new Error(message)` called without the `message`
 * argument in some of their error paths). In that case, falls back to
 * `.stack`/`String(error)` instead of showing an empty notification.
 */
function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message || error.stack || error.name || String(error);
  }
  return String(error);
}
