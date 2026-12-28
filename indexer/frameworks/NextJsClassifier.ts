import type { FrameworkClassifier, FrameworkId } from "./FrameworkClassifier";
import { ReactClassifier } from "./ReactClassifier";

/**
 * Covers the App Router (focus) and the Pages Router (legacy). Next's own rules
 * come first: order matters, the first match wins. Any file that matches none
 * of them is delegated to `ReactClassifier` (see "Next.js → React: delegation"
 * in the proposal), because a Next.js app is a React app underneath: most files
 * (components, hooks, context) have nothing specific to Next.
 */
export class NextJsClassifier implements FrameworkClassifier {
  readonly id: FrameworkId = "nextjs";

  constructor(private readonly react: ReactClassifier = new ReactClassifier()) {}

  classify(relativePath: string, sourceText: string): string | undefined {
    // 1. Middleware: special file at the root (or in src/), never inside
    //    app/ or pages/.
    if (/(^|\/)middleware\.(ts|js)$/.test(relativePath)) return "middleware";

    // 2. API route: App Router (`app/**/route.ts`) or Pages Router
    //    (`pages/api/**/*.ts`).
    if (/(^|\/)app\/.*\/route\.(ts|js)$/.test(relativePath)) return "api-route";
    if (/(^|\/)pages\/api\/.*\.(ts|js)$/.test(relativePath)) return "api-route";

    // 3. Layout: only exists in the App Router.
    if (/(^|\/)app\/.*\/layout\.(tsx|jsx)$/.test(relativePath)) return "layout";

    // 4. Page: App Router (`app/**/page.tsx`) or Pages Router
    //    (`pages/**/*.tsx`, except `_app`/`_document`/`pages/api/**`, already
    //    consumed by rule 2 above).
    if (/(^|\/)app\/.*\/page\.(tsx|jsx)$/.test(relativePath)) return "page";
    if (
      /(^|\/)pages\/.*\.(tsx|jsx)$/.test(relativePath) &&
      !/(^|\/)pages\/api\//.test(relativePath) &&
      !/(^|\/)pages\/(_app|_document)\.(tsx|jsx)$/.test(relativePath)
    ) {
      return "page";
    }

    // 5. Server Action: "use server" directive at the top of the file, or a
    //    folder/name convention (even without the directive: teams often keep
    //    actions in their own folder without marking every file).
    if (hasDirective(sourceText, "use server")) return "server-action";
    if (/\.(ts|tsx)$/.test(relativePath) && (/(^|\/)actions\//.test(relativePath) || /\.action\.(ts|tsx)$/.test(relativePath))) {
      return "server-action";
    }

    // 6. No rule of Next's own: delegates to generic React (component, hook,
    //    context, store, route/action outside the App Router).
    //    loading.tsx/error.tsx/not-found.tsx/template.tsx land here too and
    //    become "component" by delegation, which is acceptable for v1 (see
    //    "Open questions" in the proposal).
    return this.react.classify(relativePath, sourceText);
  }
}

/**
 * Checks whether the first non-empty line of the file is the `"use server"`
 * directive (single or double quotes, with or without a trailing `;`): the same
 * light content check the rest of the project prefers over the AST when
 * possible (see `UrlLinkScanner`). By the Next.js specification the directive
 * only takes effect at the top of the file, so it is not worth it (nor would it
 * be correct) to match a loose "use server" further down, inside some string.
 */
function hasDirective(sourceText: string, directive: string): boolean {
  for (const rawLine of sourceText.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    return line.replace(/^["']|["'];?$/g, "") === directive;
  }
  return false;
}
