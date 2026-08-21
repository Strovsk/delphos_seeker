import type { ImportSpec } from "../LanguageModule";

/**
 * [future] Go support is not implemented yet. When it is, it has to read
 * `go.mod` (the `module <path>` line + `require` directives) and the
 * `GOPATH`/module cache to resolve imports.
 */
export function resolveGoModule(_spec: ImportSpec, _fromFile: string, _projectRoot: string): string | null {
  throw new Error("Go support is not implemented yet.");
}
