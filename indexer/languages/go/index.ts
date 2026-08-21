import type { ImportSpec, LanguageModule, NodeSpec } from "../LanguageModule";
import { extractGoImports } from "./GoImportExtractor";
import { resolveGoModule } from "./GoModuleResolver";

/**
 * [future] Go support is not implemented yet. This module exists only as a
 * structural placeholder and is not registered in the Indexer yet.
 */
export class GoLanguageModule implements LanguageModule {
  readonly id = "go";
  readonly extensions = [".go"];

  constructor(private readonly projectRoot: string) {}

  grammarId(_filePath: string): string {
    return "go";
  }

  extractImports(tree: unknown, _filePath: string, sourceText: string): ImportSpec[] {
    return extractGoImports(tree, sourceText);
  }

  resolveImport(spec: ImportSpec, fromFile: string): string | null {
    return resolveGoModule(spec, fromFile, this.projectRoot);
  }

  detectNodes(): NodeSpec[] {
    return [];
  }
}
