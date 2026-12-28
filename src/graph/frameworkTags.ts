import type { FrameworkId } from "../../indexer/frameworks/FrameworkClassifier";
import type { GraphNodeKind } from "./types";

/**
 * Tags of a node in the details card, an explicit request in addition to color:
 * the "default" node is `#file` (the same kind that already colors the
 * circle/"type" label); with a framework selected in the HUD and a role
 * classified for it (`node.metadata.frameworkRoles`, see
 * `indexer/frameworks/`), a second tag `#<framework>_<role>` is added, e.g.
 * `#react_component`, `#nextjs_api_route`.
 *
 * Contextual on purpose, just like the color (`frameworkRoleColors.ts`): the
 * framework tag only appears for the framework active in the select, not for
 * all of them at once. The same node shows `#react_component` with "React"
 * selected and only `#file` with "None", without piling up tags of frameworks
 * not in use now.
 */

/**
 * `"api-route"` -> `"api_route"`: a hyphen is not a tag character in the
 * requested `#hashtag` style.
 */
function roleTag(framework: FrameworkId, role: string): string {
  return `#${framework}_${role}`.replace(/-/g, "_");
}

/**
 * With no role classified for the active framework (e.g. a config file outside
 * any known convention), the node keeps only the `kind` tag. It does not make
 * up a role the classifier did not return.
 */
export function nodeTags(
  kind: GraphNodeKind,
  frameworkRoles: Partial<Record<FrameworkId, string>> | undefined,
  activeFramework: FrameworkId | undefined
): string[] {
  const tags = [`#${kind}`];
  const role = activeFramework ? frameworkRoles?.[activeFramework] : undefined;
  if (activeFramework && role) tags.push(roleTag(activeFramework, role));
  return tags;
}
