import type { CodeRange } from "../graph/types";

/**
 * Detects references to external links in raw text.
 *
 * Deliberately cross-language: unlike `GatewayDetector` (which recognizes *call
 * patterns* such as `fetch(...)`/`axios.get(...)` through a tree-sitter query
 * per language), this scanner knows nothing about grammar. It runs directly
 * over the `sourceText` the `Indexer` already holds in memory for parsing, so
 * it costs no I/O and needs no module per language. See
 * `spec/proposals/external-link-nodes.md` for the full history of the decision.
 *
 * Two forms of match, in order of confidence:
 *
 * 1. **`scheme`**: URL with a literal scheme (`https://...`). No ambiguity, it
 *    is a real URL.
 * 2. **`path`**: text shaped like `some/thing/other-thing` (≥3 segments
 *    separated by `/`), with no scheme at all. It exists specifically for when
 *    the host lives in an interpolated variable (``
 *    `${GRAYLOG_HOST}/api/views/search/sync` ``): the source text never
 *    contains `://` because the scheme only exists at runtime, so by definition
 *    the `scheme` pattern will never match, no matter how clever the regex
 *    gets. Deliberately accepted: such a path may be local (internal route,
 *    file path). We do not know, and we do not pretend to know (that is why
 *    `matchKind: "path"` is recorded on the node instead of being presented
 *    with the same certainty as the `scheme` case).
 */

/**
 * Anchored to the scheme (`scheme://`) on purpose: it is what separates a real
 * URL from a local file path, which practically never contains a literal "://".
 * That solves most of the "looks like a URL but is a path" ambiguity without
 * needing the AST.
 */
const URL_PATTERN = /\b(?:https?|wss?|ftp):\/\/[^\s'"`<>)\]]+/g;

/**
 * Text shaped like `some/thing/other-thing`: at least 3 segments (2 slashes),
 * each one looking like an identifier/slug (letters, digits, `_`, `-`, `.`).
 * Leading and trailing slashes are optional (`/api/a/b` and `a/b/c/` match
 * alike). It requires neither scheme nor host: it is exactly what is left of a
 * URL when the host was erased by living in a variable.
 *
 * Ambiguity accepted and not solved here (see the function docs): the same
 * shape also describes a local file path, a front-end route, or (more rarely) a
 * chain of divisions (`a/b/c`), hence `matchKind: "path"` instead of treating
 * it as certain.
 */
const PATH_PATTERN = /\/?[A-Za-z0-9_][\w.-]*(?:\/[A-Za-z0-9_][\w.-]*){2,}\/?/g;

/**
 * Prose punctuation that tends to stick to the end of a URL inside
 * comments/documentation (".", ",", ")", closing quotes...) and is not part of
 * it.
 */
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+$/;

export type LinkMatchKind = "scheme" | "path";

export interface DetectedLink {
  url: string;
  range: CodeRange;
  /**
   * "scheme": URL with a literal scheme in the text, no ambiguity. "path":
   * `a/b/c` shape without a scheme, accepted as "probably an external link" but
   * unconfirmed (see the module docs).
   */
  matchKind: LinkMatchKind;
}

/**
 * Scans `sourceText` for links (URLs with a scheme and, failing that,
 * path-shaped text; see the module docs), discarding any match whose range
 * falls inside one of the `excludeRanges`: the `range`s that
 * `module.extractImports()` (resolved or not) and `module.detectNodes()`
 * already returned for this same file in this same pass. This is how we avoid
 * representing the same occurrence twice (once as an import/gateway, again as a
 * loose "link") without having to understand the AST: the position already
 * tells who claimed that stretch first.
 */
export function scanForLinks(
  sourceText: string,
  excludeRanges: readonly CodeRange[] = []
): DetectedLink[] {
  const lineStarts = computeLineStarts(sourceText);
  const results: DetectedLink[] = [];
  // Ranges already emitted in this pass (imports/gateways + the scheme matches
  // accepted so far). A `path` match that falls inside an existing `scheme` URL
  // would be the same occurrence counted twice (e.g. the "example.com/a/b"
  // inside "https://example.com/a/b").
  const claimedRanges: CodeRange[] = [...excludeRanges];

  collectMatches(sourceText, URL_PATTERN, "scheme", lineStarts, claimedRanges, results);
  collectMatches(sourceText, PATH_PATTERN, "path", lineStarts, claimedRanges, results);

  return results;
}

function collectMatches(
  sourceText: string,
  pattern: RegExp,
  matchKind: LinkMatchKind,
  lineStarts: readonly number[],
  claimedRanges: CodeRange[],
  results: DetectedLink[]
): void {
  for (const match of sourceText.matchAll(pattern)) {
    const start = match.index ?? 0;
    const url = match[0].replace(TRAILING_PUNCTUATION, "");
    if (!url) continue;
    const end = start + url.length;

    const startPos = offsetToPosition(lineStarts, start);
    const endPos = offsetToPosition(lineStarts, end);
    const range: CodeRange = {
      startLine: startPos.row,
      startColumn: startPos.column,
      endLine: endPos.row,
      endColumn: endPos.column,
    };

    if (claimedRanges.some((claimed) => rangesOverlap(range, claimed))) continue;

    claimedRanges.push(range);
    results.push({ url, range, matchKind });
  }
}

/**
 * Deduplication key: same scheme + host + path counts as the same URL, even
 * with a different query string/fragment or trailing slash. Otherwise the same
 * base endpoint would become several "unique" nodes just because of details
 * irrelevant to "who references what" (which is the question the graph is
 * trying to answer here).
 */
export function normalizeLinkUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const path = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.protocol}//${parsed.host}${path}`;
  } catch {
    // Either the URL is malformed (the `scheme` regex is deliberately
    // permissive), or it is a `path` match without scheme/host: `new URL`
    // rejects both. In either case the raw text is used as the key, only
    // trimming the trailing slash, for the same reason as the scheme case (the
    // same route should not become two nodes just because of "/a/b" vs.
    // "/a/b/").
    return rawUrl.replace(/\/+$/, "") || rawUrl;
  }
}

function computeLineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i += 1) {
    if (source[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

/**
 * Character offset -> zero-indexed {row, column}, on the same base tree-sitter
 * uses (see `scmUtils.rangeFromNode`). Binary search for the last line whose
 * start does not go past the offset.
 */
function offsetToPosition(lineStarts: readonly number[], offset: number): { row: number; column: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { row: lo, column: offset - lineStarts[lo] };
}

/**
 * Overlap between two [start, end) ranges described as row/column positions: a
 * pure position comparison, with no understanding of the grammar the ranges
 * came from.
 */
function rangesOverlap(a: CodeRange, b: CodeRange): boolean {
  return (
    isBefore(a.startLine, a.startColumn, b.endLine, b.endColumn) &&
    isBefore(b.startLine, b.startColumn, a.endLine, a.endColumn)
  );
}

function isBefore(aLine: number, aColumn: number, bLine: number, bColumn: number): boolean {
  return aLine < bLine || (aLine === bLine && aColumn < bColumn);
}
