import type { ImportSpec } from "../LanguageModule";

/**
 * [future] Go support is not implemented yet. See imports.scm.
 */
export function extractGoImports(_tree: unknown, _sourceText: string): ImportSpec[] {
  throw new Error("Go support is not implemented yet.");
}
