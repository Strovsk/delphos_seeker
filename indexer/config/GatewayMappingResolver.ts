import type { GatewayMappingRule } from "./GraphConfig";

export interface GatewayIdentity {
  company: string;
  repository: string;
}

/**
 * Matches a raw gateway target (URL, import specifier, etc.) against the rules
 * in `graph.config.json` and resolves it to `{ company, repository }`.
 */
export class GatewayMappingResolver {
  private readonly compiled: Array<{ regex: RegExp; rule: GatewayMappingRule }>;

  constructor(rules: GatewayMappingRule[]) {
    this.compiled = rules.map((rule) => ({ regex: new RegExp(rule.pattern), rule }));
  }

  resolve(rawTarget: string): GatewayIdentity | null {
    for (const { regex, rule } of this.compiled) {
      const match = regex.exec(rawTarget);
      if (!match) continue;

      const repository =
        rule.repository ??
        (rule.repositoryGroup ? match.groups?.[rule.repositoryGroup] : undefined) ??
        rawTarget;

      return { company: rule.company, repository };
    }

    return null;
  }
}
