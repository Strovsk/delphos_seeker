import * as fs from "node:fs";
import * as path from "node:path";
import type { ImportSpec } from "../LanguageModule";

/**
 * Resolves a Python ImportSpec to an absolute file path. Covers relative
 * imports (`.`, `..`) and absolute ones inside the project itself (packages
 * with `__init__.py`). It does not resolve packages installed in
 * site-packages/venv.
 */
export function resolvePyModule(spec: ImportSpec, fromFile: string, projectRoot: string): string | null {
  const specifier = spec.rawSpecifier;

  if (specifier.startsWith(".")) {
    return resolveRelative(specifier, fromFile);
  }

  return resolveAbsolute(specifier, projectRoot);
}

function resolveRelative(specifier: string, fromFile: string): string | null {
  const leadingDots = specifier.match(/^\.+/)?.[0].length ?? 0;
  const rest = specifier.slice(leadingDots).replace(/\./g, path.sep);

  let baseDir = path.dirname(fromFile);
  for (let i = 1; i < leadingDots; i++) {
    baseDir = path.dirname(baseDir);
  }

  const candidate = rest ? path.join(baseDir, rest) : baseDir;
  return resolveModulePath(candidate);
}

function resolveAbsolute(specifier: string, projectRoot: string): string | null {
  const candidate = path.join(projectRoot, specifier.replace(/\./g, path.sep));
  return resolveModulePath(candidate);
}

function resolveModulePath(candidate: string): string | null {
  if (fs.existsSync(candidate + ".py")) return candidate + ".py";

  const initPath = path.join(candidate, "__init__.py");
  if (fs.existsSync(initPath)) return initPath;

  // TODO: resolution in site-packages/venv is not implemented yet; it only
  // resolves code inside the project itself.
  return null;
}
