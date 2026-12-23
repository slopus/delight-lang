((comment) @comment.documentation
  (#match? @comment.documentation "^///"))

((comment) @comment
  (#not-match? @comment "^///"))

(string) @string

[
  "use"
  "import"
  "as"
] @keyword.import

(use alias: (name) @keyword)

(block keyword: (name) @keyword)

(block name: (name) @module)

(body
  [
    "{"
    "}"
  ] @punctuation.bracket)
