import * as path from "node:path";
import * as vscode from "vscode";
import type { CallTreeAnswer } from "../calls/callTreeTypes";
import type { FileGraph } from "../calls/fileGraphTypes";
import type { ReadProgress } from "../calls/protocol";
import type { CoreClient } from "../core/CoreClient";
import { fileCallsOf, fileGraphOf, problemOf, type CoreSummary } from "./coreAnswers";

const watchedFiles = "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,php,py,json}";
const ignoredFolders = /(?:^|\/)(?:node_modules|vendor|dist|build|out|\.[^/]+)\//;
const changeDelay = 400;

export class CallProject {
  private readonly watcher: vscode.FileSystemWatcher;
  private readonly changed = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private summary: Promise<CoreSummary> | undefined;
  private graph: Promise<FileGraph> | undefined;

  constructor(
    readonly root: string,
    private readonly core: CoreClient,
    private readonly onProgress: (progress: ReadProgress) => void,
    private readonly onChange: () => void
  ) {
    this.watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(root, watchedFiles));
    const note = (uri: vscode.Uri) => this.noteChange(uri.fsPath);
    this.watcher.onDidChange(note);
    this.watcher.onDidCreate(note);
    this.watcher.onDidDelete(note);
  }

  async callsOf(file: string): Promise<CallTreeAnswer> {
    let summary: CoreSummary;
    try {
      summary = await this.opened();
    } catch (error) {
      if (isMissingCore(error)) return { module: null, problem: "unavailable", calls: null };
      throw error;
    }
    const module = summary.detectedFramework;
    const problem = problemOf(file, summary);
    if (problem) return { module, problem, calls: null };
    try {
      const flows = await this.core.flows(this.root, path.join(this.root, file));
      return { module, problem: null, calls: fileCallsOf(flows, this.root) };
    } catch (error) {
      const isOutside = error instanceof Error && error.message.startsWith("file outside the call reading");
      if (isOutside) return { module, problem: "outside", calls: null };
      throw error;
    }
  }

  fileGraph(): Promise<FileGraph> {
    if (this.graph) return this.graph;
    const graph = this.core.index(this.root, undefined, this.onProgress).then((result) => fileGraphOf(result.graph));
    this.graph = graph;
    graph.catch(() => {
      if (this.graph === graph) this.graph = undefined;
    });
    return graph;
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.watcher.dispose();
  }

  private opened(): Promise<CoreSummary> {
    return this.summary ?? this.remember(this.core.openProject(this.root, this.onProgress));
  }

  private remember(summary: Promise<CoreSummary>): Promise<CoreSummary> {
    this.summary = summary;
    summary.catch(() => {
      if (this.summary === summary) this.summary = undefined;
    });
    return summary;
  }

  private noteChange(file: string): void {
    if (ignoredFolders.test(path.relative(this.root, file))) return;
    this.changed.add(file);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.readChanges(), changeDelay);
  }

  private readChanges(): void {
    const files = [...this.changed];
    this.changed.clear();
    this.graph = undefined;
    if (this.summary) this.remember(this.summary.then(() => this.core.filesChanged(this.root, files)));
    this.onChange();
  }
}

function isMissingCore(error: unknown): boolean {
  return error instanceof Error && error.message.includes("ENOENT");
}
