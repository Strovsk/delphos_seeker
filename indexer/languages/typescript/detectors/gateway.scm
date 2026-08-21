; Tree-sitter query that detects calls representing a "gateway" (a point of
; contact with another service/repository): fetch(...), axios.*(...).
; Consumed by detectors/GatewayDetector.ts.

; fetch("...") / fetch(`...`)
(call_expression
  function: (identifier) @_fn
  arguments: (arguments . (string (string_fragment) @gateway.target))
  (#eq? @_fn "fetch")) @gateway.call

; axios.get/post/put/patch/delete("...")
(call_expression
  function: (member_expression
    object: (identifier) @_obj
    property: (property_identifier) @_method)
  arguments: (arguments . (string (string_fragment) @gateway.target))
  (#eq? @_obj "axios")) @gateway.call
