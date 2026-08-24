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
  flowRootNode: number;
  edge: number;
  edgeHighlight: number;
  nodeHighlight: number;
  /**
   * Color of the nodes marked by an active search (the root still uses
   * `flowRootNode`, red). Yellow, like `edgeHighlight`/`nodeHighlight`, but a
   * separate field because the search mark persists while hover only lasts a
   * moment, and one day the two may diverge in color.
   */
  searchMatch: number;
  label: number;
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
    // Root of the flow search. Red by explicit request, and it is easy to tell
    // apart from the hover yellow and the gateway orange.
    flowRootNode: cssVarColor("--vscode-charts-red", 0xf14c4c),
    edge: cssVarColor("--vscode-foreground", 0xcccccc),
    edgeHighlight: cssVarColor("--vscode-charts-yellow", 0xe2c08d),
    nodeHighlight: cssVarColor("--vscode-charts-yellow", 0xe2c08d),
    searchMatch: cssVarColor("--vscode-charts-yellow", 0xe2c08d),
    label: cssVarColor("--vscode-foreground", 0xcccccc),
  };
}
