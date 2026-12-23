; Highlight a block's body with the grammar of the module it names. Editors
; map the keyword to a language: `store` -> delight_store, `api` -> delight_api.
; A file that renames a module with `use ... as` needs its editor told too.
((block
  keyword: (identifier) @injection.language
  body: (body) @injection.content)
 (#set! injection.include-children))
