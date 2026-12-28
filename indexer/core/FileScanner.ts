import * as fs from "node:fs";
import * as path from "node:path";

export interface ScanOptions {
  rootDir: string;
  /** Extensions to include, e.g. [".ts", ".tsx", ".py"]. No filter = everything. */
  extensions?: string[];
}

// "vendor" came in together with PhpLanguageModule (see
// indexer/languages/php/index.ts): it is Composer's node_modules, with the same
// volume of generated files that should not become nodes.
const ALWAYS_IGNORED_DIRS = new Set([".git", "node_modules", "vendor", ".vscode-test"]);

/**
 * Walks the repository collecting file paths, respecting (in a simplified way)
 * the .gitignore files found along the way.
 *
 * Known limitation: it only understands simple .gitignore patterns (exact line,
 * prefix/suffix with `*`, directories ending in `/`). It does not cover the
 * full specification (negation with `!`, `**`, etc.). For that, switch to
 * `ignore` + `fast-glob` once the dependencies can be installed.
 */
export class FileScanner {
  async scan(options: ScanOptions): Promise<string[]> {
    const results: string[] = [];
    this.walk(options.rootDir, options.rootDir, [], options.extensions, results);
    return results;
  }

  private walk(
    dir: string,
    rootDir: string,
    inheritedIgnorePatterns: string[],
    extensions: string[] | undefined,
    results: string[]
  ): void {
    const ignorePatterns = [
      ...inheritedIgnorePatterns,
      ...this.readGitignore(dir),
    ];

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (ALWAYS_IGNORED_DIRS.has(entry.name)) continue;

      const fullPath = path.join(dir, entry.name);
      const relativePath = path.relative(rootDir, fullPath);

      if (this.isIgnored(relativePath, entry.isDirectory(), ignorePatterns)) continue;

      if (entry.isDirectory()) {
        this.walk(fullPath, rootDir, ignorePatterns, extensions, results);
      } else if (entry.isFile()) {
        if (!extensions || extensions.includes(path.extname(entry.name))) {
          results.push(fullPath);
        }
      }
    }
  }

  private readGitignore(dir: string): string[] {
    const gitignorePath = path.join(dir, ".gitignore");
    if (!fs.existsSync(gitignorePath)) return [];
    return fs
      .readFileSync(gitignorePath, "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"));
  }

  private isIgnored(relativePath: string, isDirectory: boolean, patterns: string[]): boolean {
    const normalized = relativePath.split(path.sep).join("/");
    for (const pattern of patterns) {
      const isDirOnly = pattern.endsWith("/");
      const cleanPattern = isDirOnly ? pattern.slice(0, -1) : pattern;
      if (isDirOnly && !isDirectory) continue;

      if (cleanPattern.includes("*")) {
        const regex = new RegExp(
          "^" + cleanPattern.split("*").map(this.escapeRegExp).join(".*") + "$"
        );
        if (regex.test(normalized) || regex.test(path.basename(normalized))) return true;
      } else if (normalized === cleanPattern || path.basename(normalized) === cleanPattern) {
        return true;
      }
    }
    return false;
  }

  private escapeRegExp(value: string): string {
    return value.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
}
