/**
 * Ambient declaration for importing `.scm` files (tree-sitter queries) as text.
 * esbuild actually resolves this at build time through `loader: { ".scm":
 * "text" }` (see esbuild.js): the file content becomes a string embedded
 * directly in the bundle, so nothing is read from disk at runtime (which avoids
 * the problem of `__dirname` changing after bundling, see
 * spec/arch/architecture.md).
 */
declare module "*.scm" {
  const source: string;
  export default source;
}
