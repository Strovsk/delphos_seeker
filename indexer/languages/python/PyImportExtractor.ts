import type { Tree } from "web-tree-sitter";
import type { ImportSpec } from "../LanguageModule";
import { createQueryGetter, rangeFromNode } from "../scmUtils";
import IMPORTS_QUERY_SOURCE from "./imports.scm";

const getQuery = createQueryGetter(IMPORTS_QUERY_SOURCE);

// The query captures both `import x.y` / `import x.y as z` ("import.module")
// and `from . import a` / `from .x import y` ("import.relative"); see
// imports.scm. Both become an ImportSpec the same way; PyModuleResolver decides
// what to do with the dots prefix.
const SPECIFIER_CAPTURES = new Set(["import.module", "import.relative"]);

export function extractPyImports(tree: Tree, _sourceText: string): ImportSpec[] {
  const query = getQuery(tree.language);

  return query
    .captures(tree.rootNode)
    .filter((capture) => SPECIFIER_CAPTURES.has(capture.name))
    .map(
      (capture): ImportSpec => ({
        rawSpecifier: capture.node.text,
        range: rangeFromNode(capture.node),
      })
    );
}
