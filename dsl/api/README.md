# `delight/api`

A typical JSON-over-HTTP API: its endpoints, the types they send and receive,
their errors, the events it announces, and documentation for all of it. The spec describes the API; a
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
    priority: Priority = "normal"
    due?: Date?
  }

  type Page<T> { items: [T], next: String? }

  error NotFound 404 { message: String }
  error Unauthorized 401

  /// Every endpoint may answer these.
  errors Unauthorized

  /// A todo was added or changed.
  event TodoSaved "todo.saved": { todo: Todo }

  /// Todos, newest first.
  endpoint list: GET "/todos" {
    query cursor?: String
    query limit?: Int @min(1) @max(100) = 50
    returns Page<Todo>
  }

  endpoint get: GET "/todos/{id}" {
    path id: TodoId
    returns Todo
    errors NotFound
  }

  endpoint events: GET "/events" {
    returns stream { type: String, payload: Json }
  }
}
```

## Declarations

| Declaration | Meaning |
|---|---|
| `key: value` | A setting of the whole API. Free-form; conventional keys are `title`, `version`, `base` (the path prefix of every endpoint), `auth` (such as `bearer`, `basic` or `none`) and `serves` (which servers answer it, when there are several). |
| `type Name { fields }` | A JSON object. |
| `type Name<T, U> { fields }` | A generic object; its parameters are types inside it. |
| `type Name = Type @attributes` | An alias: a constrained scalar such as an id, or a union. |
| `enum Name { a, b = "B" }` | A string with a fixed set of values. A member's JSON value is its name unless given. |
| `error Name status { fields }` | An error response: its HTTP status and its JSON body, which may be left out. |
| `errors A, B, other.C` | Errors every endpoint of the block may return, besides its own. At most one line. |
| `event Name "wire.name": Type` | Something the server announces, such as on an event stream: its name on the wire and its payload. |
| `endpoint name: METHOD "/path/{param}" { parts }` | An operation: `GET`, `POST`, `PUT`, `PATCH`, `DELETE` or `CONNECT`. `{*param}` takes the rest of the path, slashes included. |

Types, enums and errors share one namespace; endpoints and events each have
their own.

A **field** is `name: Type @attributes = default`. `name?: T` may be absent;
`name: T?` is always there and may be `null`; `name?: T?` may be either. A
default is what a receiver assumes when the field is absent. A name that is not
an identifier is quoted: `"content-type": String`.

A **type** is one of:

| Type | Meaning |
|---|---|
| `Name`, `Name<A, B>`, `api.other.Name` | A built-in or declared type. |
| `[T]` | A list. |
| `T?` | `T` or `null`. |
| `A \| B` | One of several, such as `{ kind: "text", text: String } \| { kind: "image", url: String }`. |
| `{ a: A, b?: B }` | An object without a name. |
| `"open"`, `1`, `true` | Exactly that value. |
| `null` | Always `null`. |
| `(T)` | Grouping: `[(A \| B)?]`. |

An endpoint's **parts**, in any order:

| Part | Meaning |
|---|---|
| `path name: Type` | A `{name}` segment of the path. Every `{name}` needs one and every one needs its `{name}`; never optional or nullable. |
| `query name: Type @attributes = default` | A query string parameter; `query name?: Type` may be left out. |
| `header name: Type` | A request header; `header "If-Match"?: String` may be left out. |
| `body Type` | The JSON request body, or raw bytes for `body Bytes`. `T?` may be left out. At most one. |
| `returns Type`, `returns 201 Type`, `returns 204` | A success status (200 when not given) and JSON response body. At least one, each status once. |
| `returns stream Type` | A response that stays open and sends one `Type` after another. |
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
| `Bytes` | not JSON: a raw request or response body |
| `[T]` | array |
| `Map<String, T>` | an object with arbitrary keys |
| `T?` | the value or `null` |
| `A \| B` | the value of whichever it is |
| object types and errors | object, without the fields left out |
| enums and `"literals"` | string |

## AST

Every key is always present.

```ts
type Api = {
  settings: Record<string, Json>;
  types: TypeDecl[]; enums: Enum[]; errors: Error[]; events: Event[];
  commonErrors: { kind: "errors"; names: string[] };   // of every endpoint
  endpoints: Endpoint[];
}

type TypeDecl = {
  kind: "type"; name: string; doc: string | null;
  params: { kind: "typeParam"; name: string }[];
  alias: Type | null;          // set for `type A = B`
  fields: Field[] | null;      // set for `type A { ... }`
  attributes: Attribute[];     // of an alias
}

type Field = {
  kind: "field"; name: string; doc: string | null; optional: boolean; type: Type;
  attributes: Attribute[]; default: Json | null;
}

type Enum = {
  kind: "enum"; name: string; doc: string | null;
  members: { kind: "member"; name: string; doc: string | null; value: string }[];
}

type Error = { kind: "error"; name: string; doc: string | null; status: number; fields: Field[] }

// `type` is its name on the wire, `payload` its type.
type Event = { kind: "event"; name: string; doc: string | null; type: string; payload: Type }

type Endpoint = {
  kind: "endpoint"; name: string; doc: string | null;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "CONNECT"; path: string;
  params: Param[];
  body: Type | null;
  returns: { kind: "returns"; doc: string | null; status: number; stream: boolean; type: Type | null }[];
  errors: string[];            // local names, or dotted names in other blocks
  settings: Record<string, Json>;
}

type Param = {
  kind: "param"; in: "path" | "query" | "header"; name: string; doc: string | null;
  optional: boolean; type: Type; attributes: Attribute[]; default: Json | null;
}

type Attribute = { kind: "attribute"; name: string; args: Json[] }

type Type =
  | { kind: "named"; name: string; args: Type[] }
  | { kind: "list"; of: Type }
  | { kind: "nullable"; of: Type }
  | { kind: "union"; of: Type[] }
  | { kind: "object"; fields: Field[] }
  | { kind: "literal"; value: string | number | boolean | null }
```

A bare name used as a value (`auth: bearer`) lowers to a string.

Exports: types and enums as `type`, errors as `error`, events as
`event`, endpoints as `endpoint`; other blocks refer to them as `api.<block>.<name>`.

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The body does not match the grammar. |
| `duplicate` | error | A name, field, parameter, enum value, event wire name or success status is declared twice, or `body` or `errors` is given twice. |
| `duplicate-key` | error | A setting is given twice. |
| `unresolved` | error | A type or error is not built in, declared, or a type parameter. |
| `wrong-kind` | error | `errors` names a type, or a type names an error. |
| `arguments` | error | A type gets the wrong number of type arguments. |
| `path-param` | error | A `{name}` has no `path` parameter, or a `path` parameter has no `{name}`. |
| `path` | error | A path does not start with `/`. |
| `path-optional` | error | A path parameter is optional or nullable. |
| `returns` | error | An endpoint has no `returns`. |
| `status` | error | `returns 204` with a body. |
| `status` | warning | A success status outside 1xx–3xx, or an error status outside 4xx–5xx. |
| `body-on-get` | warning | A `GET` has a body. |
| `unknown-attribute` | warning | An attribute not in the table above. |
