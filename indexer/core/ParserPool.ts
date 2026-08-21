import { Language, Parser, type Tree } from "web-tree-sitter";

/**
 * Manages the tree-sitter runtime (web-tree-sitter) and the loaded grammars:
 *   - initializes the WASM runtime only once (`Parser.init()`);
 *   - loads and caches one `Language` per "grammarId", the file name in
 *     `tree-sitter-wasms/out/tree-sitter-<grammarId>.wasm` (e.g. "typescript",
 *     "tsx", "python");
 *   - caches one `Parser` instance per grammarId, with `setLanguage` already
 *     applied, so it is not reconfigured for every file.
 *
 * The `LanguageModule` decides the `grammarId` of a file (see
 * `LanguageModule.grammarId`). TypeScript, for example, uses different grammars
 * for `.ts` ("typescript") and `.tsx` ("tsx").
 *
 * Decision: `web-tree-sitter` and `tree-sitter-wasms` stay `external` in
 * esbuild (not bundled, see esbuild.js). That way the `require.resolve` below
 * and web-tree-sitter's own logic for locating the runtime's `tree-sitter.wasm`
 * keep running with the real `node_modules` paths, without the known pitfalls
 * of bundling web-tree-sitter (see spec/arch/architecture.md § Environment
 * notes).
 */
export class ParserPool {
  private static initPromise: Promise<void> | null = null;

  private readonly languages = new Map<string, Language>();
  private readonly parsers = new Map<string, Parser>();

  async parse(grammarId: string, sourceText: string): Promise<Tree> {
    const parser = await this.getParser(grammarId);
    const tree = parser.parse(sourceText);
    if (!tree) {
      throw new Error(`web-tree-sitter could not parse with the "${grammarId}" grammar.`);
    }
    return tree;
  }

  /**
   * Exposed so that extractors/detectors can build their own `Query` (which
   * needs the same `Language` object used for parsing).
   */
  async getLanguage(grammarId: string): Promise<Language> {
    const cached = this.languages.get(grammarId);
    if (cached) return cached;

    await ParserPool.ensureInitialized();

    const wasmPath = require.resolve(`tree-sitter-wasms/out/tree-sitter-${grammarId}.wasm`);
    const language = await Language.load(wasmPath);
    this.languages.set(grammarId, language);
    return language;
  }

  private async getParser(grammarId: string): Promise<Parser> {
    const cached = this.parsers.get(grammarId);
    if (cached) return cached;

    const language = await this.getLanguage(grammarId);
    const parser = new Parser();
    parser.setLanguage(language);
    this.parsers.set(grammarId, parser);
    return parser;
  }

  private static ensureInitialized(): Promise<void> {
    const existing = ParserPool.initPromise;
    if (existing) return existing;

    const promise = Parser.init();
    ParserPool.initPromise = promise;
    return promise;
  }
}
