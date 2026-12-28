import type { FrameworkClassifier, FrameworkId } from "./FrameworkClassifier";

/**
 * Generic React classifier (Vite/CRA/any SPA). It is also the fallback for
 * `NextJsClassifier`: a Next.js app is a React app underneath, so
 * component/hook/context/store/action do not deserve a second copy of the rules
 * inside Next's classifier (see "Next.js → React: delegation" in the proposal).
 *
 * Order matters: the first matching rule wins. `hook` goes first because a
 * `useAuth.ts` file could also land in `action`/`route` by an accident of
 * naming (`services/useAuth.ts`), and "it is a hook" is the strongest signal
 * available (React's own naming convention).
 */
export class ReactClassifier implements FrameworkClassifier {
  readonly id: FrameworkId = "react";

  classify(relativePath: string, _sourceText: string): string | undefined {
    const ext = extensionOf(relativePath);
    // Without this, a `routes/web.php` (Laravel) would match the "route" rule
    // below just for having "routes/" in its path. The patterns from here on
    // check the folder segment, not the extension, on purpose (to cover `.js`
    // and `.ts` with the same rule), so the extension has to be filtered once,
    // at the top, instead of in every rule.
    if (ext !== ".ts" && ext !== ".tsx" && ext !== ".js" && ext !== ".jsx") return undefined;

    const base = basenameOf(relativePath);

    if (/^use[A-Z0-9]/.test(base)) return "hook";

    if (
      /(^|\/)(actions|services)\//.test(relativePath) ||
      /\.(action|service)\.(ts|tsx|js|jsx)$/.test(relativePath)
    ) {
      return "action";
    }

    if (/(^|\/)(routes|pages)\//.test(relativePath) || /\.(page|route)\.(tsx|jsx)$/.test(relativePath)) {
      return "route";
    }

    if (/(^|\/)context\//.test(relativePath) || /(Context|Provider)\.(tsx|ts)$/.test(base)) {
      return "context";
    }

    if (/(^|\/)store\//.test(relativePath) || /\.(slice|store|reducer)\.(ts|tsx|js|jsx)$/.test(relativePath)) {
      return "store";
    }

    // Catch-all: any .tsx/.jsx that matched none of the rules above is treated
    // as a component. That is the common case, and "lives in components/ or has
    // a PascalCase name" (see the proposal) are only supporting signals, not a
    // requirement to land here.
    if (ext === ".tsx" || ext === ".jsx") return "component";

    if (/\.hook\.(ts|js)$/.test(base)) return "hook";
    if (/\.context\.(ts|js)$/.test(base)) return "context";
    if (/\.d\.ts$/.test(base) || /\.(interface|interfaces|type|types)\.ts$/.test(base)) return "type";
    if (/\.styles?\.(ts|js)$/.test(base)) return "style";
    if (/\.(const|consts|constant|constants)\.(ts|js)$/.test(base)) return "constant";
    if (/\.(mock|mocks|fixture|fixtures)\.(ts|js)$/.test(base)) return "mock";
    if (/\.(util|utils|helper|helpers)\.(ts|js)$/.test(base)) return "util";
    if (/\.config\.(ts|js)$/.test(base)) return "config";
    if (/^index\.(ts|js)$/.test(base)) return "index";
    if (/(^|\/)(types|interfaces)\//.test(relativePath)) return "type";
    if (/(^|\/)(theme|styles)\//i.test(relativePath)) return "style";
    if (/(^|\/)(constants|consts)\//.test(relativePath)) return "constant";
    if (/(^|\/)(mocks?|__mocks__|fixtures)\//.test(relativePath)) return "mock";
    if (/(^|\/)(configs?|\.storybook)\//.test(relativePath)) return "config";
    if (/(^|\/)(utils?|helpers?|libs?)\//.test(relativePath)) return "util";

    return undefined;
  }
}

function extensionOf(relativePath: string): string {
  const match = relativePath.match(/(\.[a-zA-Z0-9]+)$/);
  return match ? match[1].toLowerCase() : "";
}

function basenameOf(relativePath: string): string {
  const segments = relativePath.split("/");
  return segments[segments.length - 1] ?? relativePath;
}
