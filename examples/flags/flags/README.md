# `acme/flags`

Feature flags: which features exist, and who sees them.

```delight
use "./flags"

flags checkout {
  /// The new one-page checkout.
  flag onePage: Bool = false {
    when user.plan = "beta" then true
    when user.country = "NZ" then true
  }
}
```

## What a program can count on

- A flag has its default value until a rule fits.
- Rules are tried from top to bottom, and the first that fits decides.

## AST

| Declaration | Node |
|---|---|
| the block | the list of its flags |
| `flag` | `{ kind: flag, name, doc, type, default, rules }`; `rules` is `[]` without braces |
| `when a = v then w` | `{ kind: rule, attribute, equals, value }` |

`type` is a [type of Base](../../../docs/definitions.md#ast-mapping), such as `{ kind: named, name: Bool, args: [] }`.

## Diagnostics

| Code | Reported for |
|---|---|
| `duplicate` | a second flag with the same name |
| `flag-type` | a type other than `Bool`, `Int` or `String` |
| `unknown-attribute` (warning) | an attribute the app does not report; it reports `user.country`, `user.plan` and `app.version` |

The checks do not compare a value with the type of its flag.
