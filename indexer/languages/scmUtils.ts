import type { Language, Node as TSNode } from "web-tree-sitter";
import { Query } from "web-tree-sitter";
import type { CodeRange } from "../graph/types";

/**
 * Utilities shared by the extractors/detectors of each language that consume
 * `.scm` queries (see `typescript/TsImportExtractor.ts`,
 * `python/PyImportExtractor.ts` and the `detectors/GatewayDetector.ts` files).
 */

/**
 * Converts the position of a tree-sitter `Node` (zero-indexed row/column) to
 * the `CodeRange` used in the rest of the indexer.
 */
export function rangeFromNode(node: TSNode): CodeRange {
  return {
    startLine: node.startPosition.row,
    startColumn: node.startPosition.column,
    endLine: node.endPosition.row,
    endColumn: node.endPosition.column,
  };
}

/**
 * Strips quotes (", ', `) from captured text, in case the captured node was the
 * whole string literal rather than just its inner content. That depends on how
 * each grammar exposes strings, so normalizing here is safer than assuming.
 */
export function stripQuotes(text: string): string {
  if (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === '"' || first === "'" || first === "`") && first === last) {
      return text.slice(1, -1);
    }
  }
  return text;
}

/**
 * Creates a function that compiles and caches (per `Language`) a `Query` from
 * the source of a `.scm` file. Compiling a Query is not free, so we cache it
 * per Language (already cached per grammarId in ParserPool) instead of
 * recompiling for every file.
 */
export function createQueryGetter(querySource: string): (language: Language) => Query {
  const cache = new WeakMap<Language, Query>();

  return (language: Language): Query => {
    const cached = cache.get(language);
    if (cached) return cached;

    const query = new Query(language, querySource);
    cache.set(language, query);
    return query;
  };
}
