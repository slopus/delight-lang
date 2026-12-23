# `delight/api`

A typical JSON-over-HTTP API: its endpoints, the types they send and receive,
their errors, and documentation for all of it. The spec describes the API; a
client, server, mock or OpenAPI document built from the AST is up to the
implementor.

Definition: [dsl.yaml](dsl.yaml), grammar: [api.ohm](api.ohm).

```delight
use "delight/api"

/// The todo service.
api todos {
  base: "/v1"
  auth: bearer

  type TodoId = String @format("ulid")
  enum Priority { low, normal, high }

  /// A thing to do.
  type Todo {
    id: TodoId
    /// What to do, shown in the list.
    title: String @maxLength(200)
    done: Bool = false
    priority: Priority = normal
    due: Date?
  }

  type Page<T> { items: [T], next: String? }

  error NotFound 404 { message: String }

  /// Todos, newest first.
  endpoint list: GET "/todos" {
    query cursor: String?
    query limit: Int @min(1) @max(100) = 50
    returns Page<Todo>
  }

  endpoint get: GET "/todos/{id}" {
    path id: TodoId
    returns Todo
    errors NotFound
  }
}
```

## Declarations

| Declaration | Meaning |
|---|---|
| `key: value` | A setting of the whole API. Free-form; conventional keys are `title`, `version`, `base` (the path prefix of every endpoint) and `auth` (such as `bearer`, `basic` or `none`). |
| `type Name { fields }` | A JSON object. |
| `type Name<T, U> { fields }` | A generic object; its parameters are types inside it. |
| `type Name = Type @attributes` | An alias, usually a constrained scalar such as an id. |
| `enum Name { a, b = "B" }` | A string with a fixed set of values. A member's JSON value is its name unless given. |
| `error Name status { fields }` | An error response: its HTTP status and its JSON body. |
| `endpoint name: METHOD "/path/{param}" { parts }` | An operation: `GET`, `POST`, `PUT`, `PATCH` or `DELETE`. |

Types, enums and errors share one namespace; endpoints have their own.

A **field** is `name: Type @attributes = default`. A field of an optional type
(`T?`) may be absent or `null` in JSON; any other field is required. A default
is what a receiver assumes when an optional field is absent.

An endpoint's **parts**, in any order:

| Part | Meaning |
|---|---|
| `path name: Type` | A `{name}` segment of the path. Every `{name}` needs one and every one needs its `{name}`; never optional. |
| `query name: Type @attributes = default` | A query string parameter. |
| `header name: Type` | A request header. |
| `body Type` | The JSON request body. At most one. |
| `returns Type`, `returns 201 Type`, `returns 204` | The success status (200 when not given) and JSON response body. Exactly one. |
| `errors A, B, other.C` | The errors it may return. At most one line. |
| `key: value` | A free-form setting, such as `deprecated: true`. |

`///` comments document the declaration, field, member or part after them.

## Attributes

Attributes constrain a field, parameter or alias. Others are warned about but
kept, so implementors can add their own.

| Attribute | Meaning |
|---|---|
| `@min(n)`, `@max(n)` | A numeric range, inclusive. |
| `@minLength(n)`, `@maxLength(n)` | The length of a string or list. |
| `@pattern("regex")` | A string matches this ECMAScript regular expression. |
| `@format("name")` | A string format: `uuid`, `ulid`, `email`, `uri`, `date`, `date-time`, ... |
| `@json("wire_name")` | The field's name in JSON when it differs. |
| `@deprecated`, `@deprecated("why")` | Still accepted, going away. |

## JSON mapping

| Type | JSON |
|---|---|
| `String`; `Date` (`2026-12-23`); `Timestamp` (RFC 3339) | string |
| `Int`, `Float` | number |
| `Bool` | boolean |
| `Json` | any value |
| `[T]` | array |
| `Map<String, T>` | an object with arbitrary keys |
| `T?` | the value, `null`, or absent |
| object types and errors | object |
| enums | string |

## AST

Every key is always present.

```ts
type Api = {
  settings: Record<string, Json>;
  types: TypeDecl[]; enums: Enum[]; errors: Error[]; endpoints: Endpoint[];
}

type TypeDecl = {
  kind: "type"; name: string; doc: string | null;
  params: { kind: "typeParam"; name: string }[];
  alias: Type | null;          // set for `type A = B`
  fields: Field[] | null;      // set for `type A { ... }`
  attributes: Attribute[];     // of an alias
}

type Field = {
  kind: "field"; name: string; doc: string | null; type: Type;
  attributes: Attribute[]; default: Json | null;
}

type Enum = {
  kind: "enum"; name: string; doc: string | null;
  members: { kind: "member"; name: string; doc: string | null; value: string }[];
}

type Error = { kind: "error"; name: string; doc: string | null; status: number; fields: Field[] }

type Endpoint = {
  kind: "endpoint"; name: string; doc: string | null;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; path: string;
  params: Param[];
  body: Type | null;
  returns: { kind: "returns"; status: number; type: Type | null } | null;
  errors: string[];            // local names, or dotted names in other blocks
  settings: Record<string, Json>;
}

type Param = {
  kind: "param"; in: "path" | "query" | "header"; name: string; doc: string | null;
  type: Type; attributes: Attribute[]; default: Json | null;
}

type Attribute = { kind: "attribute"; name: string; args: Json[] }

type Type =
  | { kind: "named"; name: string; args: Type[] }
  | { kind: "list"; of: Type }
  | { kind: "optional"; of: Type }
```

A bare name used as a value (`auth: bearer`, `priority: Priority = normal`)
lowers to a string.

Exports: types and enums as `type`, errors as `error`, endpoints as
`endpoint`; other blocks refer to them as `api.<block>.<name>`.

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The body does not match the grammar. |
| `duplicate` | error | A name, field, parameter or enum value is declared twice, or `body`, `returns` or `errors` is given twice. |
| `duplicate-key` | error | A setting is given twice. |
| `unresolved` | error | A type or error is not built in, declared, or a type parameter. |
| `wrong-kind` | error | `errors` names a type, or a type names an error. |
| `arguments` | error | A type gets the wrong number of type arguments. |
| `path-param` | error | A `{name}` has no `path` parameter, or a `path` parameter has no `{name}`. |
| `path` | error | A path does not start with `/`. |
| `path-optional` | error | A path parameter has an optional type. |
| `returns` | error | An endpoint has no `returns`. |
| `status` | error | `returns 204` with a body. |
| `status` | warning | A success status outside 2xx–3xx, or an error status outside 4xx–5xx. |
| `body-on-get` | warning | A `GET` or `DELETE` has a body. |
| `unknown-attribute` | warning | An attribute not in the table above. |
