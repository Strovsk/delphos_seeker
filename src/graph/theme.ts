/**
 * Reads the colors of the current VS Code theme (the `--vscode-*` CSS custom
 * properties that the Webview itself injects into `<html>`) and converts them
 * to the numeric 0xRRGGBB format PixiJS expects.
 *
 * Reason: the graph has to look native in any theme (light, dark, high
 * contrast) without a hardcoded palette. If a variable does not exist in the
 * user's theme, it falls back to the given value.
 */

export interface GraphTheme {
  background: number;
  backgroundAlpha: number;
  fileNode: number;
  gatewayNode: number;
  /**
   * Color of "link" nodes (literal URL detected by `UrlLinkScanner`). Purple,
   * so as not to clash with the file blue, the gateway orange or the red/yellow
   * already used for root/highlight.
   */
  linkNode: number;
  edge: number;
  label: number;
  /**
   * **Interaction** layer (hover, selection, search); see
   * `spec/proposals/interaction-color-layer.md`. On purpose, none of these come
   * from `--vscode-charts-*`: that is the same palette `frameworkColors` uses
   * to color the node's *data* (kind/role), and reusing it here is what made
   * red node = "this is a Hook/Middleware" compete with red node = "this is the
   * search root". These 4 come from the token family VS Code itself uses for
   * focus/selection/search results, designed to stay visible over any content
   * and not to encode data, so by construction they cannot clash with
   * `frameworkColors`. They are applied only to the interaction ring
   * (`GraphRenderer.ringTint`/`ringSprites`), never to the node fill
   * (`baseTint`).
   */
  /** Hover ring: node under the cursor now, a momentary preview. */
  ringHover: number;
  /**
   * Selection ring: node with the details card open. Same token as hover
   * (`--vscode-focusBorder`); the difference is in the opacity/weight of the
   * ring, not in the color, so as not to depend on a second token with no
   * guaranteed contrast in every theme.
   */
  ringSelected: number;
  /**
   * Ring of the root of a chain: both the root of the text search and the root
   * that anchors the tree view (`LayoutNode.isFlowRoot`). Both answer the same
   * question ("which node anchors what I am seeing?"), one coming from the
   * search, the other from the view. Token of the "current match" in VS Code's
   * native search.
   */
  ringSearchRoot: number;
  /**
   * Ring of the nodes reached by an active search (other than the root). Token
   * of the "other matches" in VS Code's native search: the same root/chain pair
   * the app already models, borrowed from VS Code instead of invented.
   */
  ringSearchChain: number;
  /**
   * The 6 chromatic colors of `--vscode-charts-*` available in the theme, named
   * by hue instead of by role. What each one represents is decided by
   * `src/graph/frameworkRoleColors.ts` (framework role -> hue), not by this
   * file. It reuses the same 6 already used above for
   * `fileNode`/`gatewayNode`/`linkNode`, only named for generic use. Only the
   * *data* layer uses this palette; the interaction layer (above) uses another
   * family on purpose.
   */
  frameworkColors: {
    red: number;
    blue: number;
    yellow: number;
    orange: number;
    green: number;
    purple: number;
  };
}

/**
 * Normalizes any valid CSS color (`#abc`, `#aabbcc`, `rgb(...)`, `hsl(...)`,
 * name) to 0xRRGGBB, delegating the parsing to the browser itself: an
 * off-screen element receives the color and `getComputedStyle` always returns
 * it in the `rgb(r, g, b)` / `rgba(r, g, b, a)` format.
 */
function parseCssColor(value: string, fallback: number): number {
  const trimmed = value.trim();
  if (!trimmed) return fallback;

  const probe = document.createElement("span");
  probe.style.display = "none";
  probe.style.color = trimmed;
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();

  const match = computed.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (!match) return fallback;

  const r = Math.round(Number(match[1]));
  const g = Math.round(Number(match[2]));
  const b = Math.round(Number(match[3]));
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return fallback;

  return (r << 16) | (g << 8) | b;
}

function cssVarColor(name: string, fallback: number): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name);
  return parseCssColor(raw, fallback);
}

export function readTheme(): GraphTheme {
  return {
    background: cssVarColor("--vscode-editor-background", 0x1f1f1f),
    // The canvas sits over the editor background; full opacity keeps the
    // placeholder from "leaking" behind it while the graph draws.
    backgroundAlpha: 1,
    fileNode: cssVarColor("--vscode-charts-blue", 0x3794ff),
    gatewayNode: cssVarColor("--vscode-charts-orange", 0xd18616),
    linkNode: cssVarColor("--vscode-charts-purple", 0xb180d7),
    edge: cssVarColor("--vscode-foreground", 0xcccccc),
    label: cssVarColor("--vscode-foreground", 0xcccccc),
    // Interaction layer: a token family separate from the data one (see the
    // comment in `GraphTheme` above). Fallbacks chosen to stay reasonable in
    // themes that do not define the token (common for the
    // `editor.findMatch*Border` ones, left transparent by several themes): they
    // fall back to the same tones `flowRootNode`/`searchMatch` used before this
    // layer existed.
    ringHover: cssVarColor("--vscode-focusBorder", 0x007fd4),
    ringSelected: cssVarColor("--vscode-focusBorder", 0x007fd4),
    ringSearchRoot: cssVarColor("--vscode-editor-findMatchBorder", 0xf14c4c),
    ringSearchChain: cssVarColor("--vscode-editor-findMatchHighlightBorder", 0xe2c08d),
    frameworkColors: {
      red: cssVarColor("--vscode-charts-red", 0xf14c4c),
      blue: cssVarColor("--vscode-charts-blue", 0x3794ff),
      yellow: cssVarColor("--vscode-charts-yellow", 0xe2c08d),
      orange: cssVarColor("--vscode-charts-orange", 0xd18616),
      green: cssVarColor("--vscode-charts-green", 0x89d185),
      purple: cssVarColor("--vscode-charts-purple", 0xb180d7),
    },
  };
}
