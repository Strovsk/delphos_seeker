import * as vscode from "vscode";

export type FileChangeHandler = (uri: vscode.Uri) => void;

/**
 * Watches file changes inside the workspace and fires `onChange`, which the
 * caller uses to trigger incremental reindexing (through IncrementalCache,
 * which only reparses what actually changed).
 */
export class FileWatcher implements vscode.Disposable {
  private readonly watcher: vscode.FileSystemWatcher;

  constructor(globPattern: string, onChange: FileChangeHandler) {
    this.watcher = vscode.workspace.createFileSystemWatcher(globPattern);
    this.watcher.onDidChange(onChange);
    this.watcher.onDidCreate(onChange);
    this.watcher.onDidDelete(onChange);
  }

  dispose(): void {
    this.watcher.dispose();
  }
}
