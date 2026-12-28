import type { FrameworkClassifier, FrameworkId } from "./FrameworkClassifier";
import { LaravelClassifier } from "./LaravelClassifier";

const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Routes\//, "route"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Controllers\//, "controller"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Middlewares?\//, "middleware"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Requests\//, "form-request"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Resources\//, "resource"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Models\//, "model"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Commands?\//, "command"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Messages\//, "notification"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Filters\//, "filter"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Services\//, "service"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Mappers\//, "mapper"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Enums?\//, "enum"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Exceptions?\//, "exception"],
  [/(^|\/)Modules\/[^/]+\/(.*\/)?Utils?\//, "util"],
  [/(^|\/)Modules\/[^/]+\/Database\/migrations\//i, "migration"],
  [/(^|\/)Modules\/[^/]+\/Database\/seeders\//i, "seeder"],
  [/(^|\/)Modules\/[^/]+\/Database\/factories\//i, "factory"],
  [/(^|\/)Modules\/[^/]+\/[^/]+ServiceProvider\.php$/, "provider"],
  [/(^|\/)app\/Shared\/(.*\/)?Gateways?\//, "gateway"],
  [/(^|\/)app\/Shared\/(.*\/)?Adapters?\//, "adapter"],
];

export class LaravelModularClassifier implements FrameworkClassifier {
  readonly id: FrameworkId = "laravel-modular";

  constructor(private readonly laravel: LaravelClassifier = new LaravelClassifier()) {}

  classify(relativePath: string, sourceText: string): string | undefined {
    if (!relativePath.endsWith(".php")) return undefined;
    const rule = RULES.find(([pattern]) => pattern.test(relativePath));
    return rule ? rule[1] : this.laravel.classify(relativePath, sourceText);
  }
}
