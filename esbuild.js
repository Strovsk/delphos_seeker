// Extension build script, using esbuild.
//
// Three entry points:
//   - extension: src/extension.ts -> dist/extension.js (runs in the extension
//     host, Node.js; "vscode" stays external, provided at runtime).
//     "web-tree-sitter" and "tree-sitter-wasms" also stay external: they are
//     used through `require()` at runtime (see indexer/core/ParserPool.ts) so
//     that their internal logic for locating the .wasm files (the
//     tree-sitter.wasm runtime + the grammars in tree-sitter-wasms/out/*.wasm)
//     keeps working from node_modules, without the pitfalls of bundling those
//     libs.
//   - webview: src/graph/index.ts -> dist/webview/graph.js (runs inside the
//     Webview, in the browser; packaged as an IIFE with the global
//     "DelphosGraph", loaded via <script> by getWebviewContent.ts).
//   - calls: src/calls/main.tsx -> dist/webview/calls.js and calls.css (the
//     call tree in React, loaded by src/callsPanel).

const esbuild = require("esbuild");

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");

function buildExtension() {
  return esbuild.context({
    entryPoints: ["src/extension.ts"],
    bundle: true,
    format: "cjs",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    outfile: "dist/extension.js",
    external: ["vscode", "web-tree-sitter", "tree-sitter-wasms"],
    // Tree-sitter queries (imports.scm, gateway.scm) are imported as plain text
    // and embedded in the bundle, which avoids depending on `__dirname`
    // pointing to the source code at runtime (see indexer/scm.d.ts and
    // spec/arch/architecture.md).
    loader: { ".scm": "text" },
    logLevel: "info",
  });
}

function buildWebview() {
  return esbuild.context({
    entryPoints: ["src/graph/index.ts"],
    bundle: true,
    format: "iife",
    globalName: "DelphosGraph",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "browser",
    outfile: "dist/webview/graph.js",
    logLevel: "info",
  });
}

function buildCalls() {
  return esbuild.context({
    entryPoints: { calls: "src/calls/main.tsx" },
    bundle: true,
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": JSON.stringify(production ? "production" : "development") },
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "browser",
    outdir: "dist/webview",
    logLevel: "info",
  });
}

async function main() {
  const contexts = await Promise.all([buildExtension(), buildWebview(), buildCalls()]);

  if (watch) {
    await Promise.all(contexts.map((ctx) => ctx.watch()));
  } else {
    await Promise.all(contexts.map((ctx) => ctx.rebuild()));
    await Promise.all(contexts.map((ctx) => ctx.dispose()));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
