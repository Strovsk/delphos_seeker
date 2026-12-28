import * as fs from "node:fs";
import * as path from "node:path";
import type { FrameworkId } from "./FrameworkClassifier";

const WORKSPACE_DIRS = ["apps", "packages"];

export function detectFramework(projectRoot: string, entryFilePath?: string): FrameworkId | undefined {
  if (entryFilePath) {
    let directory = path.dirname(entryFilePath);
    while (isInside(directory, projectRoot)) {
      const framework = detectInDirectory(directory);
      if (framework) return framework;
      directory = path.dirname(directory);
    }
  }
  return detectInDirectory(projectRoot) ?? detectInWorkspaces(projectRoot);
}

function isInside(directory: string, projectRoot: string): boolean {
  const relative = path.relative(projectRoot, directory);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function detectInDirectory(directory: string): FrameworkId | undefined {
  const composer = readManifest(path.join(directory, "composer.json"));
  if (composer?.require?.["laravel/framework"]) {
    if (fs.existsSync(path.join(directory, "Modules"))) return "laravel-modular";
    if (fs.existsSync(path.join(directory, "app", "Core"))) return "laravel-hexagonal";
    return "laravel";
  }

  const manifest = readManifest(path.join(directory, "package.json"));
  const dependencies = { ...manifest?.devDependencies, ...manifest?.peerDependencies, ...manifest?.dependencies };
  if (dependencies["@nestjs/core"]) return "nestjs";
  if (dependencies.next) return "nextjs";
  if (dependencies.react) return "react";
  return undefined;
}

function detectInWorkspaces(projectRoot: string): FrameworkId | undefined {
  const found = new Set<FrameworkId>();
  for (const workspaceDir of WORKSPACE_DIRS) {
    const parent = path.join(projectRoot, workspaceDir);
    if (!fs.existsSync(parent)) continue;
    for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const framework = detectInDirectory(path.join(parent, entry.name));
      if (framework) found.add(framework);
    }
  }
  return found.size === 1 ? [...found][0] : undefined;
}

type Manifest = Partial<
  Record<"require" | "dependencies" | "devDependencies" | "peerDependencies", Record<string, string>>
>;

function readManifest(filePath: string): Manifest | undefined {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as Manifest;
  } catch {
    return undefined;
  }
}
