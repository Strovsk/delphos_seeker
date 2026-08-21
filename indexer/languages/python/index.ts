import type { Tree } from "web-tree-sitter";
import type { ImportSpec, LanguageModule, NodeSpec } from "../LanguageModule";
import { detectPyGateways } from "./detectors/GatewayDetector";
import { extractPyImports } from "./PyImportExtractor";
import { resolvePyModule } from "./PyModuleResolver";

export class PythonLanguageModule implements LanguageModule {
  readonly id = "python";
  readonly extensions = [".py"];

  constructor(private readonly projectRoot: string) {}

  grammarId(_filePath: string): string {
    return "python";
  }

  extractImports(tree: unknown, _filePath: string, sourceText: string): ImportSpec[] {
    return extractPyImports(tree as Tree, sourceText);
  }

  resolveImport(spec: ImportSpec, fromFile: string): string | null {
    return resolvePyModule(spec, fromFile, this.projectRoot);
  }

  detectNodes(tree: unknown, _filePath: string, sourceText: string): NodeSpec[] {
    return detectPyGateways(tree as Tree, sourceText);
  }
}
