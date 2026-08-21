import * as fs from "node:fs";
import * as path from "node:path";
import type { ImportSpec } from "../LanguageModule";
import type { TsAliasResolver } from "./TsAliasResolver";

const RESOLVABLE_SUFFIXES = [".ts", ".tsx", ".d.ts", path.sep + "index.ts", path.sep + "index.tsx"];

/**
 * Resolves a TypeScript ImportSpec to an absolute file path. Covers relative
 * imports and tsconfig aliases ("paths"). Resolution through node_modules is
 * not implemented yet.
 */
export function resolveTsModule(
  spec: ImportSpec,
  fromFile: string,
  aliasResolver: TsAliasResolver
): string | null {
  const specifier = spec.rawSpecifier;

  if (specifier.startsWith(".")) {
    return resolveWithExtensions(path.resolve(path.dirname(fromFile), specifier));
  }

  for (const candidate of aliasResolver.resolve(specifier)) {
    const resolved = resolveWithExtensions(candidate);
    if (resolved) return resolved;
  }

  // TODO: resolution through node_modules (respecting "exports"/"main" in
  // package.json) is not implemented yet; today it only covers relative imports
  // and aliases declared in tsconfig.json.
  return null;
}

function resolveWithExtensions(basePath: string): string | null {
  if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) return basePath;

  for (const suffix of RESOLVABLE_SUFFIXES) {
    const candidate = basePath + suffix;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }

  return null;
}
