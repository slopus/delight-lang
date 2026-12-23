"use" @keyword.import
"as" @keyword.import
(use module: (string) @string.special)
(block keyword: (identifier) @keyword)
(block name: (identifier) @type)
(string) @string
(comment) @comment
(doc_comment) @comment.documentation
["{" "}"] @punctuation.bracket
