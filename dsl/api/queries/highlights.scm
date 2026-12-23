["type" "enum" "error" "endpoint" "body" "returns" "errors"] @keyword
["path" "query" "header"] @keyword.modifier
(method) @keyword.operator
(setting key: (identifier) @property)
(type_declaration name: (identifier) @type.definition)
(enum_declaration name: (identifier) @type.definition)
(error_declaration name: (identifier) @type.definition)
(error_declaration status: (number) @number)
(type_parameters (identifier) @type.parameter)
(endpoint name: (identifier) @function)
(endpoint path: (string) @string.special.url)
(field name: (identifier) @property)
(parameter name: (identifier) @variable.parameter)
(enum_member name: (identifier) @constant)
(errors (qualified_name) @type)
(named_type name: (qualified_name) @type)
(attribute "@" @attribute name: (identifier) @attribute)
(string) @string
(number) @number
(duration) @number
(boolean) @boolean
(null) @constant.builtin
(comment) @comment
(doc_comment) @comment.documentation
["{" "}" "(" ")" "[" "]" "<" ">"] @punctuation.bracket
[":" "," "." "?" "="] @punctuation.delimiter
