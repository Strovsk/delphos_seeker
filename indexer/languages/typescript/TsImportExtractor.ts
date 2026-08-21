import type { Tree } from "web-tree-sitter";
import type { ImportSpec } from "../LanguageModule";
import { createQueryGetter, rangeFromNode, stripQuotes } from "../scmUtils";
import IMPORTS_QUERY_SOURCE from "./imports.scm";

const getQuery = createQueryGetter(IMPORTS_QUERY_SOURCE);

export function extractTsImports(tree: Tree, _sourceText: string): ImportSpec[] {
  const query = getQuery(tree.language);

  return query
    .captures(tree.rootNode)
    .filter((capture) => capture.name === "import.specifier")
    .map(
      (capture): ImportSpec => ({
        rawSpecifier: stripQuotes(capture.node.text),
        range: rangeFromNode(capture.node),
      })
    );
}
