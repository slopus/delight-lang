# `delight/api`

A typical JSON-over-HTTP API: its endpoints, the types they send and receive,
their errors, and documentation for all of it. The spec describes the API; a
client, server, mock or OpenAPI document generated from it is up to the
implementor.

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
| `key: value` | A setting of the whole API. Free-form; conventional keys are `title`, `version`, `base` (path prefix of every endpoint) and `auth` (such as `bearer`, `basic`, `none`). |
| `type Name { fields }` | A JSON object. |
| `type Name<T, U> { fields }` | A generic object; its parameters are types inside it. |
| `type Name = Type @attributes` | An alias, usually a constrained scalar such as an id. |
| `enum Name { a, b = "B" }` | A string with a fixed set of values. A member's wire value is its name unless given. |
| `error Name status { fields }` | An error response: its HTTP status and its JSON body. |
| `endpoint name: METHOD "/path/{param}" { parts }` | An operation. Methods: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`. |

`type`, `enum` and `error` share one namespace; endpoints have their own.

A **field** is `name: Type @attributes = default`. A field whose type is
optional (`T?`) may be absent or `null` in JSON; any other field is required.
A default is the value a receiver assumes when an optional field is absent,
or documents what a sender usually sends.

An endpoint's **parts**, in any order:

| Part | Meaning |
|---|---|
| `path name: Type` | A `{name}` segment of the path. Every `{name}` needs one, and every one needs its `{name}`. Never optional. |
| `query name: Type @attributes = default` | A query string parameter. |
| `header name: Type` | A request header. |
| `body Type` | The JSON request body. At most one. |
| `returns Type`, `returns 201 Type`, `returns 204` | The success status (200 by default) and JSON response body. Exactly one. |
| `errors A, B, other.C` | The errors the endpoint may return. |
| `key: value` | A free-form setting of the endpoint, such as `deprecated: true`. |

`///` comments document the declaration, field, enum member or part after
them.

## Attributes

Attributes constrain a field, parameter or alias. Unknown ones are reported as
warnings but kept, so implementors can add their own.

| Attribute | Meaning |
|---|---|
| `@min(n)`, `@max(n)` | Numeric range, inclusive. |
| `@minLength(n)`, `@maxLength(n)` | Length of a string or list. |
| `@pattern("regex")` | A string matches this ECMAScript regular expression. |
| `@format("name")` | A known string format: `uuid`, `ulid`, `email`, `uri`, `date`, `date-time`, … |
| `@json("wire_name")` | The field's name in JSON when it differs. |
| `@deprecated`, `@deprecated("why")` | Still accepted, going away. |

## JSON mapping

| Type | JSON |
|---|---|
| `String`, `Date` (`2026-12-23`), `Timestamp` (RFC 3339) | string |
| `Int`, `Float` | number |
| `Bool` | boolean |
| `Json` | any value |
| `[T]` | array |
| `Map<String, T>` | object with arbitrary keys |
| `T?` | the value, `null` or absent |
| object types and errors | object |
| enums | string |

## AST

```ts
type Api = {
  settings: Record<string, Json>;
  types: (ObjectType | Alias)[]; enums: Enum[]; errors: Error[]; endpoints: Endpoint[];
}

type ObjectType = { name: string; doc: string | null; params: string[]; fields: Field[] }
type Alias = { name: string; doc: string | null; params: string[]; alias: Type; attributes: Attribute[] }
type Field = { name: string; doc: string | null; type: Type; default: Json | null; attributes: Attribute[] }
type Enum = { name: string; doc: string | null; members: { name: string; value: string; doc: string | null }[] }
type Error = { name: string; doc: string | null; status: number; fields: Field[] }

type Endpoint = {
  name: string; doc: string | null;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; path: string;
  params: { name: string; in: "path" | "query" | "header"; doc: string | null;
            type: Type; default: Json | null; attributes: Attribute[] }[];
  body: Type | null;
  returns: { status: number; type: Type | null };
  errors: string[];                 // local names, or dotted names of other blocks
  settings: Record<string, Json>;
}

type Attribute = { name: string; args: Json[] }
```

Bare names used as values (`auth: bearer`, `priority: Priority = normal`)
lower to strings. `Type` is the shared type shape.

Exports: types and enums as `type`, errors as `error`, endpoints as
`endpoint`. Other blocks refer to them as `api.<block>.<name>`.

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `api.duplicate` | error | A name, field, parameter, enum value, setting, `body` or `returns` is declared twice. |
| `api.duplicate-route` | error | Two endpoints have the same method and path (parameter names aside). |
| `api.path` | error | A path does not start with `/`. |
| `api.path-param` | error | A `{name}` has no `path` parameter, or a `path` parameter has no `{name}`. |
| `api.path-optional` | error | A path parameter has an optional type. |
| `api.returns` | error | An endpoint has no `returns`. |
| `api.status` | error | `returns 204` with a body. |
| `api.status` | warning | A success status outside 2xx–3xx, or an error status outside 4xx–5xx. |
| `api.unknown-error` | error | `errors` names something that is not an `error` of this API. |
| `api.default` | error | A default does not fit its type, or is not a member of its enum. |
| `api.body-on-get` | warning | A `GET` or `DELETE` has a body. |
| `type.unknown` | error | A type name is not built in, declared, or a type parameter. |
| `type.arity` | error | A type gets the wrong number of type arguments. |
| `attribute.unknown` | warning | An attribute is not in the table above. |
