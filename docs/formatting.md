# Formatting

`delight format` gives files one layout, whatever DSL they use. It works from
the DSL's grammar, so a definition gets it without doing anything.

```sh
delight format                 # every .delight file in this folder
delight format app.delight     # one file
delight format --check         # change nothing; exit 1 when a file would change
delight format - < app.delight # stdin to stdout, for editors
```

- **Indentation** is two spaces for each line that opens brackets. Something
  that goes on over several lines, such as a union, is indented once more.
- **Spaces** go after `,` `:` `;`, around `=` and `|`, inside `{ }` but not
  `{}`, `( )`, `[ ]` or `< >`, and not between a name and its `(` or `<`.
  Several spaces become one.
- **Blank lines** are at most one, and none just inside brackets.
- **Line breaks stay** where you put them. It neither splits long lines nor
  joins short ones.
- **Comments stay** where they are, indented with what they are about.

It never changes what a file means: it parses its own result again, and refuses
the file if the AST is not the same. A file with a syntax error is left alone,
and the error is reported.

## `format` in dsl.yaml

A symbol other than those above stays as it was written, with a space or
without. To give it one form, name it by rule and child, numbered as in `ast`:

```yaml
format:
  Param: { $1: attached }      # `name?: Type`
  Range: { $1: joined }        # `1..5`
  Arrow: { $1: spaced }        # `a -> b`
```

| Spacing | |
|---|---|
| `attached` | no space before it |
| `joined` | no space on either side |
| `spaced` | one space on each side |
