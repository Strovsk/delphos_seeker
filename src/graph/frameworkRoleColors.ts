import type { FrameworkId } from "../../indexer/frameworks/FrameworkClassifier";
import type { GraphTheme } from "./theme";

/**
 * Framework role -> color. Separate from the classifier on purpose (see
 * `indexer/frameworks/FrameworkClassifier.ts`): the role is semantics, this
 * table is presentation, and only the latter depends on the VS Code palette
 * (`--vscode-charts-*`, only 6 chromatic colors, see
 * `GraphTheme.frameworkColors`). A role with no entry here is still recorded in
 * `metadata.frameworkRoles` and shows up in the details card; it just does not
 * paint the node differently from the default color of its `kind` (see
 * `GraphRenderer.baseTint`).
 */
type Hue = keyof GraphTheme["frameworkColors"];

/**
 * React roles, also used by Next.js for everything it delegates (see
 * `NextJsClassifier`): a component stays green and an action stays yellow
 * inside a Next.js app, without duplicating the table.
 */
const REACT_ROLE_HUE: Record<string, Hue> = {
  component: "green",
  action: "yellow",
  route: "blue",
  context: "purple",
  store: "orange",
  hook: "red",
};

/**
 * Next.js's own roles. They override `REACT_ROLE_HUE` only where Next has a
 * specific rule (see `ROLE_HUE_BY_FRAMEWORK.nextjs` below).
 */
const NEXTJS_ROLE_HUE: Record<string, Hue> = {
  middleware: "red",
  "api-route": "orange",
  layout: "purple",
  page: "blue",
  "server-action": "yellow",
};

/**
 * "Main" Laravel roles. The others (migration, seeder, form-request...) are
 * still classified, just without their own color in v1.
 */
const LARAVEL_ROLE_HUE: Record<string, Hue> = {
  route: "red",
  middleware: "purple",
  controller: "orange",
  model: "blue",
  view: "green",
  job: "yellow",
  command: "red",
  service: "yellow",
  repository: "blue",
  resource: "green",
};

const LARAVEL_HEXAGONAL_ROLE_HUE: Record<string, Hue> = {
  "use-case": "yellow",
  port: "purple",
  entity: "blue",
  presenter: "green",
};

const LARAVEL_MODULAR_ROLE_HUE: Record<string, Hue> = {
  gateway: "purple",
};

const NESTJS_ROLE_HUE: Record<string, Hue> = {
  controller: "orange",
  command: "red",
  job: "red",
  "use-case": "yellow",
  service: "yellow",
  port: "purple",
  entity: "blue",
  repository: "blue",
  response: "green",
};

const ROLE_HUE_BY_FRAMEWORK: Record<FrameworkId, Record<string, Hue>> = {
  react: REACT_ROLE_HUE,
  nextjs: { ...REACT_ROLE_HUE, ...NEXTJS_ROLE_HUE },
  laravel: LARAVEL_ROLE_HUE,
  "laravel-hexagonal": { ...LARAVEL_ROLE_HUE, ...LARAVEL_HEXAGONAL_ROLE_HUE },
  "laravel-modular": { ...LARAVEL_ROLE_HUE, ...LARAVEL_MODULAR_ROLE_HUE },
  nestjs: NESTJS_ROLE_HUE,
};

/**
 * Color of the `framework` role for this node, or `undefined` when the node has
 * no role classified for that framework or the role has no color of its own. In
 * both cases the caller must fall back to the default color of the `kind` (see
 * `GraphRenderer.baseTint`).
 */
export function frameworkRoleColor(theme: GraphTheme, framework: FrameworkId, role: string | undefined): number | undefined {
  if (!role) return undefined;
  const hue = ROLE_HUE_BY_FRAMEWORK[framework][role];
  return hue ? theme.frameworkColors[hue] : undefined;
}
