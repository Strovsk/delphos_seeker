import * as fs from "node:fs";
import * as path from "node:path";

export interface TsPathAlias {
  pattern: string;
  targets: string[];
}

/**
 * Reads `compilerOptions.baseUrl` and `compilerOptions.paths` from the
 * project's tsconfig.json and resolves import specifiers against those aliases.
 */
export class TsAliasResolver {
  private baseUrl: string;
  private aliases: TsPathAlias[] = [];

  constructor(
    projectRoot: string,
    tsconfigPath: string = path.join(projectRoot, "tsconfig.json")
  ) {
    this.baseUrl = projectRoot;
    this.load(tsconfigPath);
  }

  /**
   * Returns every candidate absolute path for a specifier, in the order the
   * aliases were declared (they may not exist on disk; TsModuleResolver is the
   * one that decides that).
   */
  resolve(specifier: string): string[] {
    const matches: string[] = [];

    for (const alias of this.aliases) {
      const isWildcard = alias.pattern.endsWith("*");
      const prefix = isWildcard ? alias.pattern.slice(0, -1) : alias.pattern;

      const matchesPattern = isWildcard
        ? specifier.startsWith(prefix)
        : specifier === alias.pattern;
      if (!matchesPattern) continue;

      const rest = isWildcard ? specifier.slice(prefix.length) : "";
      for (const target of alias.targets) {
        const resolvedTarget = isWildcard ? target.replace(/\*$/, rest) : target;
        matches.push(path.resolve(this.baseUrl, resolvedTarget));
      }
    }

    return matches;
  }

  private load(tsconfigPath: string): void {
    if (!fs.existsSync(tsconfigPath)) return;

    try {
      const raw = fs.readFileSync(tsconfigPath, "utf8");
      // TODO: tsconfig.json may contain comments/trailing commas (JSONC).
      // Switch to `jsonc-parser` once the dependencies can be installed; for
      // now, "strictly JSON" tsconfigs work.
      const parsed = JSON.parse(raw) as {
        compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> };
      };

      const compilerOptions = parsed.compilerOptions;
      if (compilerOptions?.baseUrl) {
        this.baseUrl = path.resolve(path.dirname(tsconfigPath), compilerOptions.baseUrl);
      }
      if (compilerOptions?.paths) {
        this.aliases = Object.entries(compilerOptions.paths).map(([pattern, targets]) => ({
          pattern,
          targets,
        }));
      }
    } catch {
      // Invalid tsconfig or JSONC not supported yet: ignored silently.
    }
  }
}
