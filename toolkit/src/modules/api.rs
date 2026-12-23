//! `delight/api`: lowers `dsl/api/grammar.js` to the AST in
//! `dsl/api/README.md`.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};
use tree_sitter::{Language, Node};

use crate::lower::{Cx, named_children};
use crate::module::Module;

pub struct Api;

/// Attributes of fields, parameters and type aliases (README.md, "Attributes").
const ATTRIBUTES: &[&str] = &[
    "min",
    "max",
    "minLength",
    "maxLength",
    "pattern",
    "format",
    "json",
    "deprecated",
];

#[derive(Clone, Copy, PartialEq, Eq)]
enum TypeKind {
    Object,
    Alias,
    Enum,
    Error,
}

/// A name declared by `type`, `enum` or `error`, which share one namespace.
struct Named {
    kind: TypeKind,
    arity: usize,
    members: Vec<String>,
}

impl Module for Api {
    fn id(&self) -> &'static str {
        "delight/api"
    }

    fn language(&self) -> Language {
        delight_grammars::API.into()
    }

    fn lower(&self, cx: &mut Cx<'_>, root: Node<'_>) -> Value {
        let items = named_children(root);

        let mut named: HashMap<String, Named> = HashMap::new();
        let mut endpoints: HashSet<String> = HashSet::new();
        for &node in &items {
            let Some(name_node) = node.child_by_field_name("name") else {
                continue;
            };
            let name = cx.text(name_node).to_string();
            let (fresh, kind) = match node.kind() {
                "endpoint" => (endpoints.insert(name.clone()), "endpoint"),
                "type_declaration" | "enum_declaration" | "error_declaration" => {
                    let entry = Named {
                        kind: match node.kind() {
                            "enum_declaration" => TypeKind::Enum,
                            "error_declaration" => TypeKind::Error,
                            _ if node.child_by_field_name("alias").is_some() => TypeKind::Alias,
                            _ => TypeKind::Object,
                        },
                        arity: node
                            .child_by_field_name("parameters")
                            .map_or(0, |p| named_children(p).len()),
                        members: enum_members(cx, node),
                    };
                    let kind = if entry.kind == TypeKind::Error {
                        "error"
                    } else {
                        "type"
                    };
                    (named.insert(name.clone(), entry).is_none(), kind)
                }
                _ => continue,
            };
            if fresh {
                cx.export(&name, kind);
            } else {
                cx.error(
                    name_node,
                    "api.duplicate",
                    format!("`{name}` is declared twice"),
                );
            }
        }

        let mut settings = Map::new();
        let mut types = Vec::new();
        let mut enums = Vec::new();
        let mut errors = Vec::new();
        let mut lowered_endpoints = Vec::new();
        let mut routes: HashMap<(String, String), ()> = HashMap::new();
        for node in items {
            match node.kind() {
                "setting" => setting(cx, node, &mut settings),
                "type_declaration" => types.push(type_declaration(cx, node, &named)),
                "enum_declaration" => enums.push(enum_declaration(cx, node)),
                "error_declaration" => errors.push(error_declaration(cx, node, &named)),
                "endpoint" => {
                    let endpoint = endpoint(cx, node, &named);
                    let route = (
                        endpoint["method"].as_str().unwrap_or_default().to_string(),
                        normalize_path(endpoint["path"].as_str().unwrap_or_default()),
                    );
                    if routes.insert(route.clone(), ()).is_some() {
                        cx.error(
                            node,
                            "api.duplicate-route",
                            format!("another endpoint is already `{} {}`", route.0, route.1),
                        );
                    }
                    lowered_endpoints.push(endpoint);
                }
                _ => {}
            }
        }

        json!({
            "settings": settings,
            "types": types,
            "enums": enums,
            "errors": errors,
            "endpoints": lowered_endpoints,
        })
    }
}

fn enum_members(cx: &Cx<'_>, node: Node<'_>) -> Vec<String> {
    if node.kind() != "enum_declaration" {
        return Vec::new();
    }
    named_children(node)
        .into_iter()
        .filter(|n| n.kind() == "enum_member")
        .filter_map(|m| m.child_by_field_name("name"))
        .map(|n| cx.text(n).to_string())
        .collect()
}

fn setting(cx: &mut Cx<'_>, node: Node<'_>, out: &mut Map<String, Value>) {
    let (Some(key), Some(value)) = (
        node.child_by_field_name("key"),
        node.child_by_field_name("value"),
    ) else {
        return;
    };
    let name = cx.text(key).to_string();
    let value = cx.value(value);
    if out.insert(name.clone(), value).is_some() {
        cx.error(key, "api.duplicate", format!("`{name}` is set twice"));
    }
}

/// A resolver for `Cx::ty`: the block's own types, then type parameters.
fn resolver<'n>(
    named: &'n HashMap<String, Named>,
    params: &'n [String],
) -> impl Fn(&str) -> Option<usize> + 'n {
    move |name| {
        if params.iter().any(|p| p == name) {
            return Some(0);
        }
        named
            .get(name)
            .filter(|n| n.kind != TypeKind::Error)
            .map(|n| n.arity)
    }
}

fn type_declaration(cx: &mut Cx<'_>, node: Node<'_>, named: &HashMap<String, Named>) -> Value {
    let mut out = Map::new();
    let name = node.child_by_field_name("name").map(|n| cx.text(n));
    out.insert("name".into(), name.map_or(Value::Null, Value::from));
    out.insert("doc".into(), cx.doc(node));
    let params: Vec<String> = node
        .child_by_field_name("parameters")
        .map(named_children)
        .unwrap_or_default()
        .into_iter()
        .map(|p| cx.text(p).to_string())
        .collect();
    out.insert("params".into(), json!(params));
    let resolve = resolver(named, &params);
    if let Some(alias) = node.child_by_field_name("alias") {
        let ty = cx.ty(alias, &resolve);
        out.insert("alias".into(), ty);
        let attributes = cx.attributes(node, ATTRIBUTES);
        out.insert("attributes".into(), attributes);
    } else if let Some(fields) = node.child_by_field_name("fields") {
        let fields = lower_fields(cx, fields, named, &resolve);
        out.insert("fields".into(), fields);
    }
    Value::Object(out)
}

fn lower_fields(
    cx: &mut Cx<'_>,
    node: Node<'_>,
    named: &HashMap<String, Named>,
    resolve: &dyn Fn(&str) -> Option<usize>,
) -> Value {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for field in named_children(node) {
        let (Some(name), Some(ty)) = (
            field.child_by_field_name("name"),
            field.child_by_field_name("type"),
        ) else {
            continue;
        };
        let name_text = cx.text(name);
        if !seen.insert(name_text) {
            cx.error(
                name,
                "api.duplicate",
                format!("field `{name_text}` is declared twice"),
            );
        }
        let lowered_type = cx.ty(ty, resolve);
        let default = field.child_by_field_name("default").map(|d| {
            let value = cx.value(d);
            check_default(cx, d, &lowered_type, &value, named);
            value
        });
        let attributes = cx.attributes(field, ATTRIBUTES);
        out.push(json!({
            "name": name_text,
            "doc": cx.doc(field),
            "type": lowered_type,
            "default": default,
            "attributes": attributes,
        }));
    }
    Value::Array(out)
}

fn enum_declaration(cx: &mut Cx<'_>, node: Node<'_>) -> Value {
    let mut seen = HashSet::new();
    let mut members = Vec::new();
    for member in named_children(node)
        .into_iter()
        .filter(|n| n.kind() == "enum_member")
    {
        let Some(name) = member.child_by_field_name("name") else {
            continue;
        };
        let name_text = cx.text(name);
        let value = member
            .child_by_field_name("value")
            .map_or(name_text.to_string(), |v| cx.string(v));
        if !seen.insert(value.clone()) {
            cx.error(
                member,
                "api.duplicate",
                format!("`{value}` is in this enum twice"),
            );
        }
        members.push(json!({ "name": name_text, "value": value, "doc": cx.doc(member) }));
    }
    json!({
        "name": node.child_by_field_name("name").map(|n| cx.text(n)),
        "doc": cx.doc(node),
        "members": members,
    })
}

fn error_declaration(cx: &mut Cx<'_>, node: Node<'_>, named: &HashMap<String, Named>) -> Value {
    let status = node.child_by_field_name("status").and_then(|s| {
        let code = cx.text(s).parse::<u16>().ok();
        if !code.is_some_and(|c| (400..600).contains(&c)) {
            cx.warning(s, "api.status", "an error's status is usually 4xx or 5xx");
        }
        code
    });
    let resolve = resolver(named, &[]);
    let fields = match node.child_by_field_name("fields") {
        Some(fields) => lower_fields(cx, fields, named, &resolve),
        None => json!([]),
    };
    json!({
        "name": node.child_by_field_name("name").map(|n| cx.text(n)),
        "doc": cx.doc(node),
        "status": status,
        "fields": fields,
    })
}

fn endpoint(cx: &mut Cx<'_>, node: Node<'_>, named: &HashMap<String, Named>) -> Value {
    let resolve = resolver(named, &[]);
    let method = node
        .child_by_field_name("method")
        .map(|m| cx.text(m))
        .unwrap_or_default();
    let path_node = node.child_by_field_name("path");
    let path = path_node.map(|p| cx.string(p)).unwrap_or_default();

    let mut params = Vec::new();
    let mut param_names: HashMap<String, &str> = HashMap::new();
    let mut body = Value::Null;
    let mut returns = None;
    let mut errors = Vec::new();
    let mut settings = Map::new();
    let mut cursor = node.walk();
    let parts: Vec<Node> = node.named_children(&mut cursor).collect();
    for part in parts {
        match part.kind() {
            "parameter" => {
                let (Some(name), Some(ty)) = (
                    part.child_by_field_name("name"),
                    part.child_by_field_name("type"),
                ) else {
                    continue;
                };
                let location = part
                    .child_by_field_name("location")
                    .map(|l| cx.text(l))
                    .unwrap_or("query");
                let name_text = cx.text(name);
                if param_names
                    .insert(name_text.to_string(), location)
                    .is_some()
                {
                    cx.error(
                        name,
                        "api.duplicate",
                        format!("parameter `{name_text}` is declared twice"),
                    );
                }
                let lowered_type = cx.ty(ty, &resolve);
                if location == "path" && lowered_type.get("optional").is_some() {
                    cx.error(
                        ty,
                        "api.path-optional",
                        "a path parameter is always present",
                    );
                }
                let default = part.child_by_field_name("default").map(|d| {
                    let value = cx.value(d);
                    check_default(cx, d, &lowered_type, &value, named);
                    value
                });
                let attributes = cx.attributes(part, ATTRIBUTES);
                params.push(json!({
                    "name": name_text,
                    "in": location,
                    "doc": cx.doc(part),
                    "type": lowered_type,
                    "default": default,
                    "attributes": attributes,
                }));
            }
            "body" => {
                if !body.is_null() {
                    cx.error(part, "api.duplicate", "an endpoint has one `body`");
                }
                if matches!(method, "GET" | "DELETE") {
                    cx.warning(
                        part,
                        "api.body-on-get",
                        format!("{method} requests usually have no body"),
                    );
                }
                if let Some(ty) = part.child_by_field_name("type") {
                    body = cx.ty(ty, &resolve);
                }
            }
            "returns" => {
                if returns.is_some() {
                    cx.error(part, "api.duplicate", "an endpoint has one `returns`");
                }
                let ty = part.child_by_field_name("type").map(|t| cx.ty(t, &resolve));
                let status = match part.child_by_field_name("status") {
                    Some(s) => {
                        let code = cx.text(s).parse::<u16>().unwrap_or(0);
                        if !(200..400).contains(&code) {
                            cx.warning(
                                s,
                                "api.status",
                                "a success status is 2xx or 3xx; declare failures with `error`",
                            );
                        }
                        if code == 204 && ty.is_some() {
                            cx.error(part, "api.status", "204 No Content has no body");
                        }
                        code
                    }
                    None => 200,
                };
                returns = Some(json!({ "status": status, "type": ty }));
            }
            "errors" => {
                for name in named_children(part) {
                    let text = cx.text(name);
                    if text.contains('.') {
                        cx.reference(name, text, &["error"]);
                    } else if !named.get(text).is_some_and(|n| n.kind == TypeKind::Error) {
                        cx.error(
                            name,
                            "api.unknown-error",
                            format!("`{text}` is not an `error` of this API"),
                        );
                    }
                    errors.push(Value::from(text));
                }
            }
            "setting" => setting(cx, part, &mut settings),
            _ => {}
        }
    }

    if let Some(path_node) = path_node {
        let placeholders = placeholders(&path);
        for p in &placeholders {
            if param_names.get(p.as_str()) != Some(&"path") {
                cx.error(
                    path_node,
                    "api.path-param",
                    format!("`{{{p}}}` needs `path {p}: Type`"),
                );
            }
        }
        for (name, location) in &param_names {
            if *location == "path" && !placeholders.contains(name) {
                cx.error(
                    path_node,
                    "api.path-param",
                    format!("the path has no `{{{name}}}`"),
                );
            }
        }
        if !path.starts_with('/') {
            cx.error(path_node, "api.path", "a path starts with `/`");
        }
    }
    if returns.is_none()
        && let Some(name) = node.child_by_field_name("name")
    {
        cx.error(
            name,
            "api.returns",
            "an endpoint needs `returns`, such as `returns Todo` or `returns 204`",
        );
    }

    json!({
        "name": node.child_by_field_name("name").map(|n| cx.text(n)),
        "doc": cx.doc(node),
        "method": method,
        "path": path,
        "params": params,
        "body": body,
        "returns": returns,
        "errors": errors,
        "settings": settings,
    })
}

/// The names in `{...}` of a path, in order.
fn placeholders(path: &str) -> Vec<String> {
    path.split('{')
        .skip(1)
        .filter_map(|s| s.split_once('}'))
        .map(|(n, _)| n.to_string())
        .collect()
}

/// `/todos/{id}` and `/todos/{todoId}` are the same route.
fn normalize_path(path: &str) -> String {
    let mut out = String::new();
    let mut rest = path;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        out.push_str("{}");
        rest = rest[start..].split_once('}').map_or("", |(_, after)| after);
    }
    out.push_str(rest);
    out
}

/// A shallow check that a default fits its type: strings for strings and
/// enums (one of their members), numbers, booleans, lists and null.
fn check_default(
    cx: &mut Cx<'_>,
    node: Node<'_>,
    ty: &Value,
    value: &Value,
    named: &HashMap<String, Named>,
) {
    if let Some(inner) = ty.get("optional") {
        if !value.is_null() {
            check_default(cx, node, inner, value, named);
        }
        return;
    }
    let ok = if ty.get("list").is_some() {
        value.is_array()
    } else {
        match ty.get("name").and_then(Value::as_str).unwrap_or_default() {
            "String" | "Date" | "Timestamp" => value.is_string(),
            "Int" => value.is_i64(),
            "Float" => value.is_number(),
            "Bool" => value.is_boolean(),
            name => match named.get(name) {
                Some(n) if n.kind == TypeKind::Enum => {
                    let ok = value
                        .as_str()
                        .is_some_and(|v| n.members.iter().any(|m| m == v));
                    if !ok {
                        cx.error(
                            node,
                            "api.default",
                            format!("expected one of `{name}`: {}", n.members.join(", ")),
                        );
                        return;
                    }
                    true
                }
                _ => true,
            },
        }
    };
    if !ok {
        cx.error(node, "api.default", "this default does not fit the type");
    }
}
