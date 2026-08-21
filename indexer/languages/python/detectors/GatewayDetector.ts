import type { Tree } from "web-tree-sitter";
import type { NodeSpec } from "../../LanguageModule";
import { createQueryGetter, rangeFromNode, stripQuotes } from "../../scmUtils";
import GATEWAY_QUERY_SOURCE from "./gateway.scm";

const getQuery = createQueryGetter(GATEWAY_QUERY_SOURCE);

export function detectPyGateways(tree: Tree, _sourceText: string): NodeSpec[] {
  const query = getQuery(tree.language);

  return query
    .captures(tree.rootNode)
    .filter((capture) => capture.name === "gateway.target")
    .map((capture): NodeSpec => {
      const rawTarget = stripQuotes(capture.node.text);
      return {
        kind: "gateway",
        label: rawTarget,
        range: rangeFromNode(capture.node),
        metadata: { rawTarget },
      };
    });
}
