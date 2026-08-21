import * as fs from "node:fs";
import * as path from "node:path";

export interface GatewayMappingRule {
  /** Regex (string) tested against the raw detected target (URL, specifier, etc.). */
  pattern: string;
  company: string;
  /** Name of the regex named group that holds the repository, e.g. "repository". */
  repositoryGroup?: string;
  /** Fixed repository, used when there is no named group. */
  repository?: string;
}

export interface GraphConfigShape {
  gateways: GatewayMappingRule[];
}

/**
 * Reads and validates `graph.config.json` at the root of the indexed project.
 * If the file does not exist, returns an empty config (no gateway rules).
 */
export class GraphConfig {
  static readonly FILE_NAME = "graph.config.json";

  static load(projectRoot: string): GraphConfigShape {
    const configPath = path.join(projectRoot, GraphConfig.FILE_NAME);
    if (!fs.existsSync(configPath)) {
      return { gateways: [] };
    }

    const raw = fs.readFileSync(configPath, "utf8");
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new Error(`Invalid graph.config.json at ${configPath}: ${(error as Error).message}`);
    }

    return GraphConfig.validate(parsed, configPath);
  }

  private static validate(value: unknown, configPath: string): GraphConfigShape {
    if (typeof value !== "object" || value === null || !("gateways" in value)) {
      throw new Error(`graph.config.json at ${configPath} needs a "gateways" field (array).`);
    }

    const gateways = (value as { gateways: unknown }).gateways;
    if (!Array.isArray(gateways)) {
      throw new Error(`"gateways" at ${configPath} must be an array.`);
    }

    for (const rule of gateways) {
      if (typeof rule !== "object" || rule === null) {
        throw new Error(`Each "gateways" rule must be an object. Check ${configPath}.`);
      }
      const { pattern, company } = rule as GatewayMappingRule;
      if (typeof pattern !== "string" || typeof company !== "string") {
        throw new Error(
          `Each "gateways" rule needs the "pattern" and "company" fields (string). Check ${configPath}.`
        );
      }
    }

    return { gateways: gateways as GatewayMappingRule[] };
  }
}
