(import_statement
  name: (dotted_name) @import.specifier)

(import_statement
  name: (aliased_import
    name: (dotted_name) @import.specifier))

(import_from_statement
  module_name: (dotted_name) @import.specifier)

(import_from_statement
  module_name: (relative_import) @import.specifier)

(call
  function: (attribute
    object: (identifier) @_obj)
  arguments: (argument_list . (string) @gateway.target)
  (#any-of? @_obj "requests" "httpx"))
