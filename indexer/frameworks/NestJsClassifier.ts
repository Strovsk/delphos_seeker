import type { FrameworkClassifier, FrameworkId } from "./FrameworkClassifier";

const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\.controller\.ts$/, "controller"],
  [/\.module\.ts$/, "module"],
  [/\.guard\.ts$/, "guard"],
  [/\.interceptor\.ts$/, "interceptor"],
  [/\.middleware\.ts$/, "middleware"],
  [/\.decorator\.ts$/, "decorator"],
  [/\.pipe\.ts$/, "pipe"],
  [/\.filter\.ts$/, "exception-filter"],
  [/(^|\/)controllers?\//, "controller"],
  [/(^|\/)modules\//, "module"],
  [/(^|\/)guards?\//, "guard"],
  [/(^|\/)interceptors?\//, "interceptor"],
  [/(^|\/)middlewares?\//, "middleware"],
  [/(^|\/)decorators?\//, "decorator"],
  [/(^|\/)requests?\//, "request"],
  [/(^|\/)responses?\//, "response"],
  [/(^|\/)ports?\/use-cases?\//, "use-case"],
  [/(^|\/)ports?\//, "port"],
  [/(^|\/)exceptions?\//, "exception"],
  [/(^|\/)exception-handlers\//, "exception-filter"],
  [/(^|\/)event-handlers\//, "listener"],
  [/(^|\/)application\/use-cases?\//, "use-case"],
  [/(^|\/)application\/quer(y|ies)\//, "query"],
  [/(^|\/)saga\//, "saga"],
  [/(^|\/)events?\//, "event"],
  [/(^|\/)entit(y|ies)\//, "entity"],
  [/(^|\/)(vo|value-objects?)\//, "value-object"],
  [/(^|\/)enums?\//, "enum"],
  [/(^|\/)jobs?\//, "job"],
  [/(^|\/)commands?\//, "command"],
  [/(^|\/)mappers?\//, "mapper"],
  [/(^|\/)(repository|repositories)\//, "repository"],
  [/(^|\/)dao\//, "query"],
  [/(^|\/)gateways?\//, "gateway"],
  [/(^|\/)services?\//, "service"],
  [/(^|\/)adapters?\//, "adapter"],
  [/(^|\/)(types|interfaces)\//, "type"],
  [/(^|\/)utils?\//, "util"],
  [/(^|\/)config\//, "config"],
  [/(^|\/)prisma\/seeds?\//, "seeder"],
];

export class NestJsClassifier implements FrameworkClassifier {
  readonly id: FrameworkId = "nestjs";

  classify(relativePath: string, _sourceText: string): string | undefined {
    if (!relativePath.endsWith(".ts")) return undefined;
    return RULES.find(([pattern]) => pattern.test(relativePath))?.[1];
  }
}
