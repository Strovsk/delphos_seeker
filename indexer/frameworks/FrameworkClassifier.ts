/**
 * Processing layer that runs **after** a file has become a node in the graph
 * (parsing + `GraphBuilder.addFileNode()` already happened); see
 * `spec/proposals/framework-node-coloring.md`. It decides a framework "role"
 * for the file (`component`, `action`, `page`...), purely from the relative
 * path (and, when needed, from a light check of the start of `sourceText`, e.g.
 * the `"use server"` directive), without the AST. Same philosophy as
 * `UrlLinkScanner`: regex/glob before grammar.
 *
 * The result does not decide the color on its own, only the role. What maps
 * role -> color is `src/graph/frameworkRoleColors.ts`, on the Webview side,
 * because the palette (`--vscode-charts-*`) only exists there. The separation
 * is intentional: a role without its own color is still recorded and shows up
 * in the details card (generic `metadata` rendering, no dedicated UI); it just
 * does not paint the node differently from the default color of its `kind`.
 */

/**
 * Frameworks with an implemented classifier. The HUD uses the same list (see
 * `FRAMEWORK_LABELS`) to build the `<select>`.
 */
export type FrameworkId = "nextjs" | "react" | "laravel" | "laravel-hexagonal" | "laravel-modular" | "nestjs";

export const FRAMEWORK_IDS: readonly FrameworkId[] = [
  "nextjs",
  "react",
  "laravel",
  "laravel-hexagonal",
  "laravel-modular",
  "nestjs",
];

export const FRAMEWORK_LABELS: Record<FrameworkId, string> = {
  nextjs: "Next.js",
  react: "React",
  laravel: "Laravel",
  "laravel-hexagonal": "Laravel hexagonal",
  "laravel-modular": "Laravel modular",
  nestjs: "NestJS",
};

export interface FrameworkClassifier {
  readonly id: FrameworkId;

  /**
   * `relativePath` arrives relative to the project root and normalized to `/`
   * (see `toPosixPath` in `FrameworkRegistry`). The patterns match any stretch
   * of the path, not only from the root, on purpose: a monorepo with
   * `apps/web/app/page.tsx` must match the same way as `app/page.tsx` at the
   * root (see "Matching" in the proposal).
   *
   * Returns the name of the role (`"component"`, `"page"`...) or `undefined`
   * when no framework rule matches this file.
   */
  classify(relativePath: string, sourceText: string): string | undefined;
}

/**
 * Roles any classifier may return. The interface above uses an open union on
 * purpose (`string`), because each framework has its own vocabulary; this list
 * is only documentation/autocomplete for whoever is reading or extending the
 * existing classifiers.
 */
export const FRAMEWORK_ROLES = {
  nextjs: ["middleware", "api-route", "layout", "page", "server-action"] as const,
  react: [
    "hook",
    "action",
    "route",
    "context",
    "store",
    "component",
    "type",
    "style",
    "constant",
    "mock",
    "util",
    "config",
    "index",
  ] as const,
  laravel: [
    "route",
    "middleware",
    "controller",
    "model",
    "view",
    "job",
    "form-request",
    "migration",
    "seeder",
    "factory",
    "event",
    "listener",
    "provider",
    "policy",
    "command",
    "repository",
    "service",
    "action",
    "resource",
    "notification",
    "exception",
    "enum",
    "dto",
    "value-object",
    "cast",
    "contract",
    "trait",
    "util",
    "config",
    "translation",
  ] as const,
  "laravel-hexagonal": [
    "use-case",
    "port",
    "entity",
    "presenter",
    "mapper",
    "query",
    "gateway",
    "adapter",
    "bus",
  ] as const,
  "laravel-modular": ["filter", "mapper", "gateway", "adapter"] as const,
  nestjs: [
    "controller",
    "module",
    "guard",
    "interceptor",
    "middleware",
    "decorator",
    "pipe",
    "exception-filter",
    "request",
    "response",
    "use-case",
    "port",
    "exception",
    "listener",
    "query",
    "saga",
    "event",
    "entity",
    "value-object",
    "enum",
    "job",
    "command",
    "mapper",
    "repository",
    "gateway",
    "service",
    "adapter",
    "type",
    "util",
    "config",
    "seeder",
  ] as const,
};
