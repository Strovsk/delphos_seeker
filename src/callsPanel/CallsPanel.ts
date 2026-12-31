import * as path from "node:path";
import * as vscode from "vscode";
import type { HostMessage, PanelMessage, PanelState, Reply } from "../calls/protocol";
import type { ChangedFile } from "../calls/changedFile";
import { CoreClient } from "../core/CoreClient";
import { CallProject } from "./CallProject";
import { callsHtml } from "./callsHtml";
import { changedFilesOf, watchGit } from "./gitChanges";

const storeKey = "delphos.calls";

export class CallsPanel {
  static current: CallsPanel | undefined;

  private readonly core: CoreClient;
  private readonly listeners: vscode.Disposable[] = [];
  private project: CallProject | undefined;
  private file: string | null = null;
  private changed: ChangedFile[] = [];
  private version = 0;
  private opened = 0;
  private openedHere: string | undefined;
  private isReady = false;
  private isClosed = false;

  static show(context: vscode.ExtensionContext, uri?: vscode.Uri): void {
    const target = uri ?? vscode.window.activeTextEditor?.document.uri;
    if (!CallsPanel.current) CallsPanel.current = new CallsPanel(context);
    else CallsPanel.current.panel.reveal(undefined, true);
    if (target) CallsPanel.current.follow(target);
  }

  private readonly panel: vscode.WebviewPanel;

  private constructor(private readonly context: vscode.ExtensionContext) {
    const folder = vscode.Uri.joinPath(context.extensionUri, "dist", "webview");
    this.core = new CoreClient(path.join(context.extensionPath, "dist", "core"));
    this.panel = vscode.window.createWebviewPanel("delphos.calls", "Delphos", vscode.ViewColumn.Beside, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [folder],
    });
    this.panel.iconPath = {
      light: vscode.Uri.joinPath(context.extensionUri, "media", "delphos-light.svg"),
      dark: vscode.Uri.joinPath(context.extensionUri, "media", "delphos-dark.svg"),
    };
    this.keepColumn();
    this.panel.webview.html = callsHtml(this.panel.webview, folder);
    this.openProject(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    this.panel.webview.onDidReceiveMessage((message: PanelMessage) => this.receive(message), null, this.listeners);
    this.panel.onDidDispose(() => this.close(), null, this.listeners);
    vscode.window.onDidChangeActiveTextEditor((editor) => editor && this.followEditor(editor.document.uri), null, this.listeners);
    watchGit(() => this.readGit()).then((watcher) => (this.isClosed ? watcher.dispose() : this.listeners.push(watcher)));
    this.readGit();
  }

  private keepColumn(): void {
    const isAlone = () => vscode.window.tabGroups.activeTabGroup.tabs.length <= 1;
    const lock = this.panel.onDidChangeViewState(() => {
      lock.dispose();
      if (this.panel.active && isAlone()) vscode.commands.executeCommand("workbench.action.lockEditorGroup");
    });
    this.listeners.push(lock);
  }

  private followEditor(uri: vscode.Uri): void {
    const isOpenedHere = uri.fsPath === this.openedHere;
    this.openedHere = undefined;
    if (!isOpenedHere) this.follow(uri);
  }

  private follow(uri: vscode.Uri): void {
    const root = vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath;
    if (uri.scheme !== "file" || !root) return;
    if (root !== this.project?.root) {
      this.openProject(root);
      this.readGit();
    }
    this.file = path.relative(root, uri.fsPath);
    this.opened += 1;
    this.postState();
  }

  private openProject(root: string | undefined): void {
    this.project?.dispose();
    this.project = undefined;
    this.changed = [];
    if (!root) return;
    const report = (progress: { processed: number; total: number }) => this.post({ type: "progress", progress });
    this.project = new CallProject(root, this.core, report, () => {
      this.version += 1;
      this.postState();
    });
  }

  private async readGit(): Promise<void> {
    const root = this.project?.root;
    if (!root) return;
    const changed = await changedFilesOf(root);
    if (root !== this.project?.root || JSON.stringify(changed) === JSON.stringify(this.changed)) return;
    this.changed = changed;
    this.postState();
  }

  private receive(message: PanelMessage): void {
    switch (message.type) {
      case "ready":
        this.isReady = true;
        this.postState();
        break;
      case "calls":
        this.answer(message.id, message.root, (project) => project.callsOf(message.file));
        break;
      case "graph":
        this.answer(message.id, message.root, (project) => project.fileGraph());
        break;
      case "open":
        this.openFile(path.join(message.root, message.file));
        break;
      case "drop":
        this.follow(vscode.Uri.parse(message.uri));
        break;
      case "store":
        this.context.globalState.update(storeKey, { ...this.stored(), [message.key]: message.value });
        break;
    }
  }

  private async answer<Data>(id: number, root: string, read: (project: CallProject) => Promise<Data>): Promise<void> {
    const project = this.project;
    if (!project || project.root !== root) return;
    let reply: Reply<Data>;
    try {
      reply = { ok: true, data: await read(project) };
    } catch (error) {
      reply = { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    this.post({ type: "reply", id, reply } as HostMessage);
  }

  private async openFile(file: string): Promise<void> {
    const uri = vscode.Uri.file(file);
    const shown = vscode.window.visibleTextEditors.find((editor) => editor.viewColumn !== this.panel.viewColumn);
    this.openedHere = file;
    try {
      await vscode.window.showTextDocument(uri, { preview: true, viewColumn: shown?.viewColumn ?? vscode.ViewColumn.Beside });
    } catch (error) {
      this.openedHere = undefined;
      vscode.window.showErrorMessage(`Delphos: could not open ${path.basename(file)} (${error})`);
    }
  }

  private stored(): Record<string, unknown> {
    return this.context.globalState.get<Record<string, unknown>>(storeKey, {});
  }

  private postState(): void {
    const { project, file, opened, version, changed } = this;
    const state: PanelState = { root: project?.root ?? null, file, opened, version, changed };
    this.post({ type: "state", state, stored: this.stored() });
  }

  private post(message: HostMessage): void {
    if (this.isReady && !this.isClosed) this.panel.webview.postMessage(message);
  }

  close(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    CallsPanel.current = undefined;
    this.project?.dispose();
    this.core.dispose();
    this.listeners.forEach((listener) => listener.dispose());
    this.panel.dispose();
  }
}
