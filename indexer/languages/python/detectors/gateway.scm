; Tree-sitter query that detects calls representing a "gateway" in Python:
; requests.get/post(...), httpx.get/post(...).
; Consumed by detectors/GatewayDetector.ts.

(call
  function: (attribute
    object: (identifier) @_obj
    attribute: (identifier) @_method)
  arguments: (argument_list . (string) @gateway.target)
  (#any-of? @_obj "requests" "httpx")) @gateway.call
