["state" "eager" "lazy" "mutation" "screen"] @keyword
["from" "via"] @keyword
(state name: (identifier) @variable)
(eager name: (identifier) @variable)
(lazy name: (identifier) @function)
(mutation name: (identifier) @function)
(screen name: (identifier) @type)
(parameter name: (identifier) @variable.parameter)
(option key: (identifier) @property)
(argument name: (identifier) @variable.parameter)
(entry key: (identifier) @property)
(call callee: (qualified_name) @function.call)
(named_type name: (qualified_name) @type)
(string) @string
(number) @number
(duration) @number
(boolean) @boolean
(null) @constant.builtin
(comment) @comment
(doc_comment) @comment.documentation
["{" "}" "(" ")" "[" "]" "<" ">"] @punctuation.bracket
[":" "," "." "?" "="] @punctuation.delimiter
