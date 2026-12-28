import type { ImportSpec, LanguageModule, NodeSpec } from "../LanguageModule";

/**
 * Prerequisite for Laravel role coloring to work end to end: today a "file"
 * node only exists for extensions with a registered `LanguageModule`, and
 * without this no `.php`/`.blade.php` ever became a node, so Laravel
 * classification would have nothing to color (see "A real prerequisite, not a
 * cosmetic one" in `spec/proposals/framework-node-coloring.md`).
 *
 * `extractImports()`/`detectNodes()` return `[]` on purpose: resolving PHP
 * `use`/namespaces and detecting gateways (`Http::get(...)`, Guzzle...) is new
 * per-language work, in the same category as the existing TODOs for TS
 * (`node_modules`) and Python (site-packages/venv), and is left for a future
 * iteration. `path.extname()` already resolves `.blade.php` -> `.php` (only the
 * last extension counts), so registering just `.php` covers Blade views for
 * free, with no entry of their own in the registry.
 *
 * The `php` grammar already ships in `tree-sitter-wasms` (the same package
 * `typescript`/`python` come from today), so there is no new dependency.
 */
export class PhpLanguageModule implements LanguageModule {
  readonly id = "php";
  readonly extensions = [".php"];

  grammarId(_filePath: string): string {
    return "php";
  }

  extractImports(): ImportSpec[] {
    return [];
  }

  resolveImport(): string | null {
    return null;
  }

  detectNodes(): NodeSpec[] {
    return [];
  }
}
