import * as path from "node:path";
import * as vscode from "vscode";
import type { ChangedFile } from "../calls/changedFile";

interface GitChange {
  uri: vscode.Uri;
  status: number;
}

interface GitRepository {
  state: {
    indexChanges: GitChange[];
    workingTreeChanges: GitChange[];
    untrackedChanges?: GitChange[];
    onDidChange: vscode.Event<void>;
  };
}

interface GitApi {
  repositories: GitRepository[];
  getRepository: (uri: vscode.Uri) => GitRepository | null;
  onDidOpenRepository: vscode.Event<GitRepository>;
}

const addedStatuses = new Set([1, 4, 7, 9]);
const deletedStatuses = new Set([2, 6]);

function letterOf(status: number): string {
  if (addedStatuses.has(status)) return "A";
  return deletedStatuses.has(status) ? "D" : "M";
}

async function gitApi(): Promise<GitApi | undefined> {
  try {
    const extension = vscode.extensions.getExtension("vscode.git");
    const exported = await extension?.activate();
    return exported?.getAPI(1) as GitApi | undefined;
  } catch {
    return undefined;
  }
}

export async function changedFilesOf(root: string): Promise<ChangedFile[]> {
  const git = await gitApi();
  const state = git?.getRepository(vscode.Uri.file(root))?.state;
  if (!state) return [];
  const changes = [...state.indexChanges, ...state.workingTreeChanges, ...(state.untrackedChanges ?? [])];
  const files = new Map<string, ChangedFile>();
  for (const { uri, status } of changes) {
    const file = path.relative(root, uri.fsPath);
    if (!file.startsWith("..")) files.set(file, { path: file, status: letterOf(status) });
  }
  return [...files.values()];
}

export async function watchGit(onChange: () => void): Promise<vscode.Disposable> {
  const git = await gitApi();
  if (!git) return new vscode.Disposable(() => undefined);
  const listeners = git.repositories.map((repository) => repository.state.onDidChange(onChange));
  listeners.push(
    git.onDidOpenRepository((repository) => {
      listeners.push(repository.state.onDidChange(onChange));
      onChange();
    })
  );
  return new vscode.Disposable(() => listeners.forEach((listener) => listener.dispose()));
}
