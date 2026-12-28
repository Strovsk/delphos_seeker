(import_statement
  source: (string (string_fragment) @import.specifier))

(call_expression
  function: (import)
  arguments: (arguments (string (string_fragment) @import.specifier)))

(call_expression
  function: (identifier) @_fn
  arguments: (arguments (string (string_fragment) @import.specifier))
  (#eq? @_fn "require"))

(export_statement
  source: (string (string_fragment) @import.specifier))

(call_expression
  function: (identifier) @_fn
  arguments: (arguments . (string (string_fragment) @gateway.target))
  (#eq? @_fn "fetch"))

(call_expression
  function: (member_expression
    object: (identifier) @_obj)
  arguments: (arguments . (string (string_fragment) @gateway.target))
  (#eq? @_obj "axios"))
