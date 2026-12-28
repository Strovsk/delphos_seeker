import type { FrameworkClassifier, FrameworkId } from "./FrameworkClassifier";
import { LaravelClassifier } from "./LaravelClassifier";

const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(^|\/)app\/Core\/(.*\/)?Ports?\/UseCases?\//, "use-case"],
  [/(^|\/)app\/Core\/(.*\/)?Ports?\//, "port"],
  [/(^|\/)app\/Core\/(.*\/)?Exceptions?\//, "exception"],
  [/(^|\/)app\/Core\/(.*\/)?Events?\//, "event"],
  [/(^|\/)app\/Core\/(.*\/)?(ValueObjects?|VO)\//, "value-object"],
  [/(^|\/)app\/Core\/(.*\/)?(Entity|Entities)\//, "entity"],
  [/(^|\/)app\/Core\/(.*\/)?Enums?\//, "enum"],
  [/(^|\/)app\/Core\/(.*\/)?Services?\//, "service"],
  [/(^|\/)app\/Core\/(.*\/)?(Bus|Command)\//, "bus"],
  [/(^|\/)app\/Core\/(.*\/)?Traits?\//, "trait"],
  [/(^|\/)app\/Core\/(.*\/)?(Support|Helpers?|Utils?)\//, "util"],
  [/(^|\/)app\/Adapters?\/Presenters?\//, "presenter"],
  [/(^|\/)app\/Adapters?\/ViewModels?\//, "presenter"],
  [/(^|\/)app\/Infra(structure)?\/(.*\/)?Mappers?\//, "mapper"],
  [/(^|\/)app\/Infra(structure)?\/(.*\/)?Models\//, "model"],
  [/(^|\/)app\/Infra(structure)?\/(.*\/)?(Repository|Repositories)\//, "repository"],
  [/(^|\/)app\/Infra(structure)?\/(.*\/)?Quer(y|ies)\//, "query"],
  [/(^|\/)app\/Infra(structure)?\/(.*\/)?Gateways?\//, "gateway"],
  [/(^|\/)app\/(Infra(structure)?|Adapters?)\//, "adapter"],
];

export class LaravelHexagonalClassifier implements FrameworkClassifier {
  readonly id: FrameworkId = "laravel-hexagonal";

  constructor(private readonly laravel: LaravelClassifier = new LaravelClassifier()) {}

  classify(relativePath: string, sourceText: string): string | undefined {
    if (!relativePath.endsWith(".php")) return undefined;
    const rule = RULES.find(([pattern]) => pattern.test(relativePath));
    return rule ? rule[1] : this.laravel.classify(relativePath, sourceText);
  }
}
