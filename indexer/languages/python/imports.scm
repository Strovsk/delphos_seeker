; Tree-sitter query that captures imports in Python.
; Consumed by PyImportExtractor through Query#captures over the AST.

; import x.y.z
(import_statement
  name: (dotted_name) @import.module) @import.statement

; import x.y as z
(import_statement
  name: (aliased_import
    name: (dotted_name) @import.module)) @import.statement

; from x.y import a, b
(import_from_statement
  module_name: (dotted_name) @import.module) @import.from

; from . import a / from .x import y  (relative imports)
(import_from_statement
  module_name: (relative_import) @import.relative) @import.from
