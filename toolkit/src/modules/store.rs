//! `delight/store`: lowers `dsl/store/grammar.js` to the AST in
//! `dsl/store/README.md`.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};
use tree_sitter::{Language, Node};

use crate::lower::{Cx, named_children};
use crate::module::Module;

pub struct Store;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    State,
    Eager,
    Lazy,
    Mutation,
    Screen,
}

impl Kind {
    fn of(node: Node<'_>) -> Option<Kind> {
        Some(match node.kind() {
            "state" => Kind::State,
            "eager" => Kind::Eager,
            "lazy" => Kind::Lazy,
            "mutation" => Kind::Mutation,
            "screen" => Kind::Screen,
            _ => return None,
        })
    }

    fn word(self) -> &'static str {
        match self {
            Kind::State => "state",
            Kind::Eager => "eager",
            Kind::Lazy => "lazy",
            Kind::Mutation => "mutation",
            Kind::Screen => "screen",
        }
    }

    /// The options each declaration accepts (README.md, "Options").
    fn options(self) -> &'static [&'static str] {
        match self {
            Kind::State => &["persist"],
            Kind::Eager => &["persist", "refresh", "blocking"],
            Kind::Lazy => &["sync", "stale", "evict", "key", "page", "persist"],
            Kind::Mutation => &["optimistic", "invalidates"],
            Kind::Screen => &["needs", "prefetch"],
        }
    }
}

struct Decl {
    kind: Kind,
    params: Vec<String>,
    manual: bool,
}

/// Names visible to an expression: the declaration's parameters and every
/// state, eager and lazy entry of the store.
struct Scope<'d> {
    params: Vec<String>,
    decls: &'d HashMap<String, Decl>,
}

impl Module for Store {
    fn id(&self) -> &'static str {
        "delight/store"
    }

    fn language(&self) -> Language {
        delight_grammars::STORE.into()
    }

    fn lower(&self, cx: &mut Cx<'_>, root: Node<'_>) -> Value {
        let items: Vec<(Kind, Node)> = named_children(root)
            .into_iter()
            .filter_map(|n| Some((Kind::of(n)?, n)))
            .collect();

        // Declarations first, so any item may refer to any other.
        let mut decls: HashMap<String, Decl> = HashMap::new();
        let mut screens: HashSet<String> = HashSet::new();
        for &(kind, node) in &items {
            let Some(name_node) = node.child_by_field_name("name") else {
                continue;
            };
            let name = cx.text(name_node).to_string();
            let fresh = if kind == Kind::Screen {
                screens.insert(name.clone())
            } else {
                let decl = Decl {
                    kind,
                    params: parameter_names(cx, node),
                    manual: kind == Kind::Lazy && sync_is_manual(cx, node),
                };
                decls.insert(name.clone(), decl).is_none()
            };
            if !fresh {
                cx.error(
                    name_node,
                    "store.duplicate",
                    format!("`{name}` is declared twice"),
                );
                continue;
            }
            cx.export(
                &name,
                match kind {
                    Kind::State => "state",
                    Kind::Eager | Kind::Lazy => "data",
                    Kind::Mutation => "mutation",
                    Kind::Screen => "screen",
                },
            );
        }

        let mut out: HashMap<&str, Vec<Value>> = HashMap::new();
        let mut loaded_by_screens: HashSet<String> = HashSet::new();
        for &(kind, node) in &items {
            let lowered = lower_item(cx, kind, node, &decls, &mut loaded_by_screens);
            out.entry(kind.word()).or_default().push(lowered);
        }

        for &(kind, node) in &items {
            let Some(name_node) = node.child_by_field_name("name") else {
                continue;
            };
            let name = cx.text(name_node);
            if kind == Kind::Lazy
                && !decls.get(name).is_some_and(|d| d.manual)
                && !loaded_by_screens.contains(name)
            {
                cx.warning(
                    name_node,
                    "store.never-synced",
                    format!(
                        "`{name}` syncs when a screen opens, but no screen needs or prefetches it; \
                         add it to a screen or set `sync: manual`"
                    ),
                );
            }
        }

        let mut ast = Map::new();
        for (key, word) in [
            ("state", "state"),
            ("eager", "eager"),
            ("lazy", "lazy"),
            ("mutations", "mutation"),
            ("screens", "screen"),
        ] {
            ast.insert(
                key.into(),
                Value::Array(out.remove(word).unwrap_or_default()),
            );
        }
        Value::Object(ast)
    }
}

fn lower_item(
    cx: &mut Cx<'_>,
    kind: Kind,
    node: Node<'_>,
    decls: &HashMap<String, Decl>,
    loaded_by_screens: &mut HashSet<String>,
) -> Value {
    let mut out = Map::new();
    let name = node
        .child_by_field_name("name")
        .map(|n| cx.text(n).to_string());
    out.insert("name".into(), name.map_or(Value::Null, Value::from));
    out.insert("doc".into(), cx.doc(node));

    let (params, param_names) = parameters(cx, node);
    if matches!(kind, Kind::Lazy | Kind::Mutation | Kind::Screen) {
        out.insert("params".into(), params);
    }
    let scope = Scope {
        params: param_names,
        decls,
    };

    if let Some(ty) = node.child_by_field_name("type") {
        let lowered = cx.ty(ty, &|_| None);
        out.insert("type".into(), lowered);
    }

    match kind {
        Kind::State => {
            let optional = node
                .child_by_field_name("type")
                .and_then(|t| t.named_child(0))
                .is_some_and(|t| t.kind() == "optional_type");
            let default = match node.child_by_field_name("default") {
                Some(d) => literal(cx, d),
                None => {
                    if !optional && let Some(name) = node.child_by_field_name("name") {
                        cx.error(
                            name,
                            "store.state-default",
                            "state needs a default value unless its type is optional (`T?`)",
                        );
                    }
                    Value::Null
                }
            };
            out.insert("default".into(), default);
        }
        Kind::Eager | Kind::Lazy => {
            if let Some(source) = node.child_by_field_name("source") {
                let lowered = endpoint_call(cx, source, &scope);
                out.insert("source".into(), lowered);
            }
        }
        Kind::Mutation => {
            if let Some(target) = node.child_by_field_name("target") {
                let lowered = endpoint_call(cx, target, &scope);
                out.insert("target".into(), lowered);
            }
        }
        Kind::Screen => {}
    }

    let options = options(cx, kind, node);
    match kind {
        Kind::State => {
            out.insert("persist".into(), flag(cx, options.get("persist"), false));
        }
        Kind::Eager => {
            out.insert("blocking".into(), flag(cx, options.get("blocking"), true));
            out.insert("persist".into(), flag(cx, options.get("persist"), false));
            out.insert("refresh".into(), refresh(cx, options.get("refresh")));
        }
        Kind::Lazy => {
            let sync = word(cx, options.get("sync"), &["open", "manual"]);
            out.insert("sync".into(), Value::from(sync.unwrap_or("open")));
            out.insert("staleMs".into(), duration(cx, options.get("stale")));
            out.insert("evictMs".into(), duration(cx, options.get("evict")));
            let key = options.get("key").and_then(|n| bare_name(cx, *n));
            if let (Some(n), None) = (options.get("key"), &key) {
                cx.error(
                    *n,
                    "store.option-value",
                    "`key` is the name of a field, such as `id`",
                );
            }
            out.insert("key".into(), key.map_or(Value::Null, Value::from));
            let page = word(cx, options.get("page"), &["cursor", "offset"]);
            out.insert("page".into(), page.map_or(Value::Null, Value::from));
            out.insert("persist".into(), flag(cx, options.get("persist"), false));
        }
        Kind::Mutation => {
            for key in ["optimistic", "invalidates"] {
                let refs = data_refs(cx, options.get(key).copied(), &scope);
                out.insert(key.into(), Value::Array(refs));
            }
        }
        Kind::Screen => {
            for key in ["needs", "prefetch"] {
                let Some(&value) = options.get(key) else {
                    out.insert(key.into(), json!([]));
                    continue;
                };
                for item in list_items(value) {
                    let Some(name) = item.child_by_field_name("callee").map(|c| cx.text(c)) else {
                        continue;
                    };
                    match decls.get(name) {
                        Some(d) if d.kind == Kind::Eager => cx.warning(
                            item,
                            "store.needs-eager",
                            format!("`{name}` is eager and already loaded when the app starts"),
                        ),
                        Some(d) if d.manual => cx.warning(
                            item,
                            "store.needs-manual",
                            format!(
                                "`{name}` has `sync: manual`, so opening this screen will not load it"
                            ),
                        ),
                        Some(_) => {
                            loaded_by_screens.insert(name.to_string());
                        }
                        None => {}
                    }
                }
                let refs = data_refs(cx, Some(value), &scope);
                out.insert(key.into(), Value::Array(refs));
            }
        }
    }
    Value::Object(out)
}

fn parameter_names(cx: &Cx<'_>, node: Node<'_>) -> Vec<String> {
    let Some(params) = node.child_by_field_name("parameters") else {
        return Vec::new();
    };
    named_children(params)
        .into_iter()
        .filter_map(|p| p.child_by_field_name("name"))
        .map(|n| cx.text(n).to_string())
        .collect()
}

fn parameters(cx: &mut Cx<'_>, node: Node<'_>) -> (Value, Vec<String>) {
    let Some(params) = node.child_by_field_name("parameters") else {
        return (json!([]), Vec::new());
    };
    let mut names = Vec::new();
    let mut out = Vec::new();
    for p in named_children(params) {
        let (Some(name), Some(ty)) = (p.child_by_field_name("name"), p.child_by_field_name("type"))
        else {
            continue;
        };
        let name_text = cx.text(name).to_string();
        if names.contains(&name_text) {
            cx.error(
                name,
                "store.duplicate",
                format!("parameter `{name_text}` is declared twice"),
            );
        }
        let ty = cx.ty(ty, &|_| None);
        out.push(json!({ "name": name_text, "type": ty }));
        names.push(name_text);
    }
    (Value::Array(out), names)
}

fn sync_is_manual(cx: &Cx<'_>, node: Node<'_>) -> bool {
    let Some(options) = node.child_by_field_name("options") else {
        return false;
    };
    named_children(options).into_iter().any(|o| {
        o.child_by_field_name("key")
            .is_some_and(|k| cx.text(k) == "sync")
            && o.child_by_field_name("value")
                .is_some_and(|v| cx.text(v) == "manual")
    })
}

/// The declaration's options by key, after reporting unknown and repeated keys.
fn options<'t>(cx: &mut Cx<'_>, kind: Kind, node: Node<'t>) -> HashMap<String, Node<'t>> {
    let mut out = HashMap::new();
    let Some(options) = node.child_by_field_name("options") else {
        return out;
    };
    let allowed = kind.options();
    for option in named_children(options) {
        let (Some(key), Some(value)) = (
            option.child_by_field_name("key"),
            option.child_by_field_name("value"),
        ) else {
            continue;
        };
        let name = cx.text(key).to_string();
        if !allowed.contains(&name.as_str()) {
            cx.error(
                key,
                "store.unknown-option",
                format!(
                    "{} has no option `{name}`; it has: {}",
                    kind.word(),
                    allowed.join(", ")
                ),
            );
        } else if out.insert(name.clone(), value).is_some() {
            cx.error(
                key,
                "store.duplicate-option",
                format!("`{name}` is set twice"),
            );
        }
    }
    out
}

fn flag(cx: &mut Cx<'_>, node: Option<&Node<'_>>, default: bool) -> Value {
    let Some(&node) = node else {
        return Value::Bool(default);
    };
    if node.kind() != "boolean" {
        cx.error(node, "store.option-value", "expected `true` or `false`");
        return Value::Bool(default);
    }
    Value::Bool(cx.text(node) == "true")
}

fn duration(cx: &mut Cx<'_>, node: Option<&Node<'_>>) -> Value {
    let Some(&node) = node else {
        return Value::Null;
    };
    if node.kind() != "duration" {
        cx.error(
            node,
            "store.option-value",
            "expected a duration, such as `30s`, `5m` or `1h`",
        );
        return Value::Null;
    }
    Value::from(cx.duration_ms(node))
}

/// One of `allowed`, written as a bare name.
fn word<'a>(cx: &mut Cx<'a>, node: Option<&Node<'_>>, allowed: &[&str]) -> Option<&'a str> {
    let &node = node?;
    match bare_name(cx, node) {
        Some(w) if allowed.contains(&w) => Some(w),
        _ => {
            let options: Vec<String> = allowed.iter().map(|a| format!("`{a}`")).collect();
            cx.error(
                node,
                "store.option-value",
                format!("expected {}", options.join(" or ")),
            );
            None
        }
    }
}

/// `refresh: foreground`, `refresh: 10m` or `refresh: [foreground, 10m]`.
fn refresh(cx: &mut Cx<'_>, node: Option<&Node<'_>>) -> Value {
    let mut every = Value::Null;
    let mut foreground = false;
    if let Some(&node) = node {
        for item in list_items(node) {
            if item.kind() == "duration" {
                every = Value::from(cx.duration_ms(item));
            } else if bare_name(cx, item) == Some("foreground") {
                foreground = true;
            } else {
                cx.error(
                    item,
                    "store.option-value",
                    "expected `foreground` or a duration",
                );
            }
        }
    }
    json!({ "everyMs": every, "onForeground": foreground })
}

/// The items of a `list`, or the node itself when it is not a list.
fn list_items(node: Node<'_>) -> Vec<Node<'_>> {
    if node.kind() == "list" {
        named_children(node)
    } else {
        vec![node]
    }
}

/// The text of a call that is just one undotted name, such as `id`.
fn bare_name<'a>(cx: &Cx<'a>, node: Node<'_>) -> Option<&'a str> {
    if node.kind() != "call" || node.child_by_field_name("arguments").is_some() {
        return None;
    }
    let name = cx.text(node.child_by_field_name("callee")?);
    (!name.contains('.')).then_some(name)
}

/// A call of an endpoint of another block, such as `api.todos.get(id: id)`.
fn endpoint_call(cx: &mut Cx<'_>, node: Node<'_>, scope: &Scope<'_>) -> Value {
    let Some(callee) = node.child_by_field_name("callee") else {
        return Value::Null;
    };
    let name = cx.text(callee);
    if name.contains('.') {
        cx.reference(callee, name, &["endpoint"]);
    } else {
        cx.error(
            callee,
            "store.endpoint",
            format!(
                "`{name}` is not an endpoint; name one of an API block, such as `api.todos.list`"
            ),
        );
    }
    let args = arguments(cx, node, scope);
    json!({ "endpoint": name, "args": args })
}

/// `todos` or `todo(id)`: entries of this store that are eager or lazy, with
/// an argument for every parameter.
fn data_refs(cx: &mut Cx<'_>, node: Option<Node<'_>>, scope: &Scope<'_>) -> Vec<Value> {
    let Some(node) = node else { return Vec::new() };
    let mut out = Vec::new();
    for item in list_items(node) {
        let callee = item
            .child_by_field_name("callee")
            .filter(|_| item.kind() == "call");
        let Some(callee) = callee else {
            cx.error(
                item,
                "store.data-ref",
                "expected an eager or lazy entry, such as `todos`",
            );
            continue;
        };
        let name = cx.text(callee);
        let Some(decl) = scope
            .decls
            .get(name)
            .filter(|d| matches!(d.kind, Kind::Eager | Kind::Lazy))
        else {
            cx.error(
                callee,
                "store.data-ref",
                format!("`{name}` is not an eager or lazy entry of this store"),
            );
            continue;
        };
        let args = arguments(cx, item, scope);
        let given: HashSet<&str> = args
            .as_object()
            .map(|m| m.keys().map(String::as_str).collect())
            .unwrap_or_default();
        let expected: HashSet<&str> = decl.params.iter().map(String::as_str).collect();
        if given != expected {
            let list = |set: &HashSet<&str>| {
                let mut v: Vec<&str> = set.iter().copied().collect();
                v.sort();
                v.join(", ")
            };
            cx.error(
                item,
                "store.arguments",
                format!(
                    "`{name}` takes ({}), given ({})",
                    list(&expected),
                    list(&given)
                ),
            );
        }
        out.push(json!({ "ref": name, "args": args }));
    }
    out
}

/// The `arguments` of a call as `{ name: expression }`. `todo(id)` is short
/// for `todo(id: id)`.
fn arguments(cx: &mut Cx<'_>, call: Node<'_>, scope: &Scope<'_>) -> Value {
    let mut out = Map::new();
    let Some(args) = call.child_by_field_name("arguments") else {
        return Value::Object(out);
    };
    for arg in named_children(args) {
        let Some(value) = arg.child_by_field_name("value") else {
            continue;
        };
        let name = match arg.child_by_field_name("name") {
            Some(n) => cx.text(n).to_string(),
            None => match bare_name(cx, value) {
                Some(n) => n.to_string(),
                None => {
                    cx.error(
                        arg,
                        "store.argument-name",
                        "name this argument: `name: value`",
                    );
                    continue;
                }
            },
        };
        let lowered = expression(cx, value, scope);
        if out.insert(name.clone(), lowered).is_some() {
            cx.error(
                arg,
                "store.duplicate",
                format!("argument `{name}` is given twice"),
            );
        }
    }
    Value::Object(out)
}

/// An expression: `{ "ref", "args"? }` for a name, `{ "value" }` for a
/// literal, `{ "list" }` and `{ "object" }` for the rest.
fn expression(cx: &mut Cx<'_>, node: Node<'_>, scope: &Scope<'_>) -> Value {
    match node.kind() {
        "call" => {
            let Some(callee) = node.child_by_field_name("callee") else {
                return Value::Null;
            };
            let name = cx.text(callee);
            let has_args = node.child_by_field_name("arguments").is_some();
            if scope.params.iter().any(|p| p == name) && !has_args {
                return json!({ "ref": name });
            }
            match scope.decls.get(name) {
                Some(d) if matches!(d.kind, Kind::State | Kind::Eager | Kind::Lazy) => {
                    let args = arguments(cx, node, scope);
                    json!({ "ref": name, "args": args })
                }
                _ => {
                    cx.error(
                        callee,
                        "store.unknown-name",
                        format!("`{name}` is not a parameter or a state, eager or lazy entry"),
                    );
                    Value::Null
                }
            }
        }
        "list" => {
            let items = named_children(node)
                .into_iter()
                .map(|n| expression(cx, n, scope));
            json!({ "list": items.collect::<Vec<_>>() })
        }
        "object" => {
            let mut map = Map::new();
            for entry in named_children(node) {
                let (Some(k), Some(v)) = (
                    entry.child_by_field_name("key"),
                    entry.child_by_field_name("value"),
                ) else {
                    continue;
                };
                let key = if k.kind() == "string" {
                    cx.string(k)
                } else {
                    cx.text(k).to_string()
                };
                let value = expression(cx, v, scope);
                map.insert(key, value);
            }
            json!({ "object": map })
        }
        "duration" => json!({ "value": cx.duration_ms(node) }),
        _ => json!({ "value": cx.value(node) }),
    }
}

/// A state's default: a literal, written as plain JSON.
fn literal(cx: &mut Cx<'_>, node: Node<'_>) -> Value {
    match node.kind() {
        "call" => {
            cx.error(
                node,
                "store.state-default",
                "a default is a literal, not a name",
            );
            Value::Null
        }
        "list" => Value::Array(
            named_children(node)
                .into_iter()
                .map(|n| literal(cx, n))
                .collect(),
        ),
        "object" => {
            let mut map = Map::new();
            for entry in named_children(node) {
                let (Some(k), Some(v)) = (
                    entry.child_by_field_name("key"),
                    entry.child_by_field_name("value"),
                ) else {
                    continue;
                };
                let key = if k.kind() == "string" {
                    cx.string(k)
                } else {
                    cx.text(k).to_string()
                };
                let value = literal(cx, v);
                map.insert(key, value);
            }
            Value::Object(map)
        }
        "duration" => Value::from(cx.duration_ms(node)),
        _ => cx.value(node),
    }
}
