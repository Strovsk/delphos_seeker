import type { CodeRange, GraphNodeKind } from "../graph/types";

export interface ImportSpec {
  /** Raw import specifier, e.g. "./foo", "@acme/bar", "os.path". */
  rawSpecifier: string;
  range: CodeRange;
}

export interface NodeSpec {
  kind: GraphNodeKind;
  label: string;
  range: CodeRange;
  metadata?: Record<string, unknown>;
}

/**
 * Common contract implemented by every language module (typescript/, python/,
 * go/). The Indexer only knows this interface and nothing specific to each
 * language.
 */
export interface LanguageModule {
  readonly id: string;
  readonly extensions: string[];

  /**
   * Name of the tree-sitter grammar to use for this file (see
   * `tree-sitter-wasms/out/tree-sitter-<grammarId>.wasm`, consumed by
   * ParserPool). In most modules it is always the same value, but TypeScript,
   * for example, uses "tsx" for `.tsx` and "typescript" for `.ts`.
   */
  grammarId(filePath: string): string;

  /** Extracts the raw imports from an already parsed file. */
  extractImports(tree: unknown, filePath: string, sourceText: string): ImportSpec[];

  /**
   * Resolves a raw import to an absolute file path, or `null` if it cannot be
   * resolved (e.g. an external package not supported yet).
   */
  resolveImport(spec: ImportSpec, fromFile: string, projectRoot: string): string | null;

  /** Detects special nodes inside the file (today: gateways). */
  detectNodes(tree: unknown, filePath: string, sourceText: string): NodeSpec[];
}
