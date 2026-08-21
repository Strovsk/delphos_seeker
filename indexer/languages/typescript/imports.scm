; Tree-sitter query that captures imports/exports/requires in TypeScript.
; Consumed by TsImportExtractor through Query#captures over the AST.

; import x from "..."; import { a, b } from "..."; import * as ns from "..."
(import_statement
  source: (string (string_fragment) @import.specifier)) @import.statement

; import("...") is a dynamic import
(call_expression
  function: (import)
  arguments: (arguments (string (string_fragment) @import.specifier))) @import.dynamic

; require("...")
(call_expression
  function: (identifier) @_fn
  arguments: (arguments (string (string_fragment) @import.specifier))
  (#eq? @_fn "require")) @import.require

; export * from "..."; export { a } from "..."
(export_statement
  source: (string (string_fragment) @import.specifier)) @import.export
