import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import * as path from "node:path";
import { createInterface } from "node:readline";
import type { FrameworkId } from "../../indexer/frameworks/FrameworkClassifier";
import type { SerializedGraph } from "../../indexer/graph/types";
import type { CoreFlows, CoreSummary } from "../callsPanel/coreAnswers";

export interface IndexProgress {
  phase: "scanning" | "parsing";
  processed: number;
  total: number;
  currentFile?: string;
}

export interface IndexResult {
  graph: SerializedGraph;
  detectedFramework: FrameworkId | null;
}

interface PendingCall {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: IndexProgress) => void;
}

interface CoreMessage {
  id: number | null;
  result?: unknown;
  error?: string;
  progress?: IndexProgress;
}

const EXECUTABLE = process.platform === "win32" ? "delphos-core.exe" : "delphos-core";

export class CoreClient {
  private process: ChildProcessWithoutNullStreams | undefined;
  private readonly pending = new Map<number, PendingCall>();
  private nextId = 1;

  constructor(private readonly coreDirectory: string) {}

  index(
    projectRoot: string,
    entryFile?: string,
    onProgress?: (progress: IndexProgress) => void
  ): Promise<IndexResult> {
    return this.call("index", { projectRoot, entryFile }, onProgress) as Promise<IndexResult>;
  }

  async detectFramework(projectRoot: string, entryFile?: string): Promise<FrameworkId | undefined> {
    const framework = await this.call("detectFramework", { projectRoot, entryFile });
    return (framework as FrameworkId | null) ?? undefined;
  }

  openProject(projectRoot: string, onProgress?: (progress: IndexProgress) => void): Promise<CoreSummary> {
    return this.call("openProject", { projectRoot }, onProgress) as Promise<CoreSummary>;
  }

  filesChanged(projectRoot: string, files: string[]): Promise<CoreSummary> {
    return this.call("filesChanged", { projectRoot, files }) as Promise<CoreSummary>;
  }

  flows(projectRoot: string, file: string): Promise<CoreFlows> {
    return this.call("flows", { projectRoot, file }) as Promise<CoreFlows>;
  }

  dispose(): void {
    this.process?.kill();
    this.stop(new Error("The Delphos core was closed."));
  }

  private call(method: string, params: object, onProgress?: PendingCall["onProgress"]): Promise<unknown> {
    const child = this.start();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
    });
  }

  private start(): ChildProcessWithoutNullStreams {
    if (this.process) return this.process;

    const executable = path.join(this.coreDirectory, `${process.platform}-${process.arch}`, EXECUTABLE);
    const child = spawn(executable);
    const stopChild = (error: Error) => {
      if (this.process === child) this.stop(error);
    };
    child.on("error", (error) => stopChild(new Error(`Could not start the Delphos core: ${error.message}`)));
    child.on("exit", (code) => stopChild(new Error(`The Delphos core stopped (code ${code}).`)));
    child.stdin.on("error", () => undefined);
    child.stderr.on("data", (data) => console.error(`Delphos: ${data}`));
    createInterface({ input: child.stdout }).on("line", (line) => this.receive(JSON.parse(line) as CoreMessage));
    this.process = child;
    return child;
  }

  private receive(message: CoreMessage): void {
    const call = message.id === null ? undefined : this.pending.get(message.id);
    if (!call || message.id === null) return;
    if (message.progress) {
      call.onProgress?.(message.progress);
      return;
    }
    this.pending.delete(message.id);
    if (message.error !== undefined) call.reject(new Error(message.error));
    else call.resolve(message.result);
  }

  private stop(error: Error): void {
    this.process = undefined;
    const calls = [...this.pending.values()];
    this.pending.clear();
    for (const call of calls) call.reject(error);
  }
}
