import type { Tree } from "web-tree-sitter";
import type { ImportSpec, LanguageModule, NodeSpec } from "../LanguageModule";
import { detectGateways } from "./detectors/GatewayDetector";
import { TsAliasResolver } from "./TsAliasResolver";
import { extractTsImports } from "./TsImportExtractor";
import { resolveTsModule } from "./TsModuleResolver";

export class TypeScriptLanguageModule implements LanguageModule {
  readonly id = "typescript";
  readonly extensions = [".ts", ".tsx"];

  private readonly aliasResolver: TsAliasResolver;

  constructor(projectRoot: string) {
    this.aliasResolver = new TsAliasResolver(projectRoot);
  }

  grammarId(filePath: string): string {
    return filePath.endsWith(".tsx") ? "tsx" : "typescript";
  }

  extractImports(tree: unknown, _filePath: string, sourceText: string): ImportSpec[] {
    return extractTsImports(tree as Tree, sourceText);
  }

  resolveImport(spec: ImportSpec, fromFile: string): string | null {
    return resolveTsModule(spec, fromFile, this.aliasResolver);
  }

  detectNodes(tree: unknown, _filePath: string, sourceText: string): NodeSpec[] {
    return detectGateways(tree as Tree, sourceText);
  }
}
