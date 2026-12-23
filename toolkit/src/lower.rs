//! The lowering context every module gets, with helpers for the nodes all
//! grammars share (`dsl/common/common.js`): doc comments, strings, values,
//! types and attributes.

use serde_json::{Map, Value, json};
use tree_sitter::Node;

use crate::diagnostic::{Diagnostic, Range, Severity};

/// Types every module knows, with the number of type arguments they take.
pub const BUILTIN_TYPES: &[(&str, usize)] = &[
    ("String", 0),
    ("Int", 0),
    ("Float", 0),
    ("Bool", 0),
    ("Date", 0),
    ("Timestamp", 0),
    ("Json", 0),
    ("Map", 2),
];

/// A name a block declares, visible to other blocks as `<keyword>.<block>.<name>`.
#[derive(Clone, Debug)]
pub struct Symbol {
    pub name: String,
    pub kind: &'static str,
}

/// A dotted name a block uses that another block must declare.
#[derive(Clone, Debug)]
pub struct Reference {
    pub name: String,
    pub kinds: &'static [&'static str],
    pub range: Range,
}

pub struct Cx<'a> {
    src: &'a str,
    pub(crate) diagnostics: Vec<Diagnostic>,
    pub(crate) symbols: Vec<Symbol>,
    pub(crate) references: Vec<Reference>,
}

impl<'a> Cx<'a> {
    pub(crate) fn new(src: &'a str) -> Self {
        Cx {
            src,
            diagnostics: Vec::new(),
            symbols: Vec::new(),
            references: Vec::new(),
        }
    }

    pub fn text(&self, node: Node<'_>) -> &'a str {
        &self.src[node.byte_range()]
    }

    pub fn error(&mut self, node: Node<'_>, code: &str, message: impl Into<String>) {
        self.report(Severity::Error, node, code, message);
    }

    pub fn warning(&mut self, node: Node<'_>, code: &str, message: impl Into<String>) {
        self.report(Severity::Warning, node, code, message);
    }

    fn report(
        &mut self,
        severity: Severity,
        node: Node<'_>,
        code: &str,
        message: impl Into<String>,
    ) {
        self.diagnostics.push(Diagnostic {
            severity,
            code: code.to_string(),
            message: message.into(),
            range: Range::of(node, self.src),
        });
    }

    /// Declares `name` for other blocks. `kind` is what references ask for,
    /// such as `type` or `endpoint`.
    pub fn export(&mut self, name: &str, kind: &'static str) {
        self.symbols.push(Symbol {
            name: name.to_string(),
            kind,
        });
    }

    /// Asks the linker to find `name` (dotted, such as `api.todos.Todo`) in
    /// another block, declared as one of `kinds`.
    pub fn reference(&mut self, node: Node<'_>, name: &str, kinds: &'static [&'static str]) {
        self.references.push(Reference {
            name: name.to_string(),
            kinds,
            range: Range::of(node, self.src),
        });
    }

    /// The `///` comments right before `node`, without the slashes, or null.
    pub fn doc(&self, node: Node<'_>) -> Value {
        let mut lines = Vec::new();
        let mut prev = node.prev_sibling();
        while let Some(p) = prev {
            if p.kind() != "doc_comment" {
                break;
            }
            let line = self.text(p).trim_start_matches("///");
            lines.push(
                line.strip_prefix(' ')
                    .unwrap_or(line)
                    .trim_end()
                    .to_string(),
            );
            prev = p.prev_sibling();
        }
        if lines.is_empty() {
            return Value::Null;
        }
        lines.reverse();
        Value::String(lines.join("\n"))
    }

    /// The contents of a `string` node, unescaped.
    pub fn string(&self, node: Node<'_>) -> String {
        unescape(self.text(node))
    }

    /// A `duration` node in milliseconds.
    pub fn duration_ms(&self, node: Node<'_>) -> u64 {
        let text = self.text(node);
        let split = text
            .find(|c: char| !c.is_ascii_digit())
            .unwrap_or(text.len());
        let n: u64 = text[..split].parse().unwrap_or(0);
        let unit = match &text[split..] {
            "ms" => 1,
            "s" => 1_000,
            "m" => 60_000,
            "h" => 3_600_000,
            _ => 86_400_000,
        };
        n.saturating_mul(unit)
    }

    /// A common `value` node (or one of its alternatives) as plain JSON. A
    /// bare name such as `bearer` lowers to its text and a duration to its
    /// source text; modules that give these meaning read the node themselves.
    pub fn value(&mut self, node: Node<'_>) -> Value {
        let node = if node.kind() == "value" {
            node.named_child(0)
        } else {
            Some(node)
        };
        let Some(node) = node else { return Value::Null };
        match node.kind() {
            "string" => Value::String(self.string(node)),
            "number" => number(self.text(node)),
            "boolean" => Value::Bool(self.text(node) == "true"),
            "list_value" => {
                let items: Vec<Node> = named_children(node);
                Value::Array(items.into_iter().map(|n| self.value(n)).collect())
            }
            "object_value" => {
                let mut map = Map::new();
                for entry in named_children(node) {
                    let (Some(k), Some(v)) = (
                        entry.child_by_field_name("key"),
                        entry.child_by_field_name("value"),
                    ) else {
                        continue;
                    };
                    let key = if k.kind() == "string" {
                        self.string(k)
                    } else {
                        self.text(k).to_string()
                    };
                    let value = self.value(v);
                    if map.insert(key.clone(), value).is_some() {
                        self.error(k, "value.duplicate-key", format!("`{key}` is set twice"));
                    }
                }
                Value::Object(map)
            }
            "duration" | "qualified_name" => Value::String(self.text(node).to_string()),
            _ => Value::Null,
        }
    }

    /// A `type` node as `{ "name", "args" }`, `{ "list" }` or `{ "optional" }`.
    ///
    /// `local` gives the number of type arguments of a type the block declares
    /// (or a type parameter in scope), or `None`. A dotted name becomes a
    /// reference the linker resolves; any other unknown name is an error.
    pub fn ty(&mut self, node: Node<'_>, local: &dyn Fn(&str) -> Option<usize>) -> Value {
        let node = if node.kind() == "type" {
            node.named_child(0)
        } else {
            Some(node)
        };
        let Some(node) = node else { return Value::Null };
        match node.kind() {
            "optional_type" => match node.child_by_field_name("inner") {
                Some(inner) => json!({ "optional": self.ty(inner, local) }),
                None => Value::Null,
            },
            "list_type" => match node.child_by_field_name("element") {
                Some(element) => json!({ "list": self.ty(element, local) }),
                None => Value::Null,
            },
            "named_type" => {
                let Some(name_node) = node.child_by_field_name("name") else {
                    return Value::Null;
                };
                let name = self.text(name_node);
                let args: Vec<Node> = children_by_field(node, "argument");
                let expected = if name.contains('.') {
                    self.reference(name_node, name, &["type"]);
                    None
                } else if let Some(n) = local(name) {
                    Some(n)
                } else if let Some((_, n)) = BUILTIN_TYPES.iter().find(|(b, _)| *b == name) {
                    Some(*n)
                } else {
                    self.error(name_node, "type.unknown", format!("unknown type `{name}`"));
                    None
                };
                if let Some(n) = expected
                    && n != args.len()
                {
                    self.error(
                        node,
                        "type.arity",
                        format!("`{name}` takes {n} type argument(s), found {}", args.len()),
                    );
                }
                let mut out = Map::new();
                out.insert("name".into(), Value::String(name.to_string()));
                if !args.is_empty() {
                    let args = args.into_iter().map(|a| self.ty(a, local)).collect();
                    out.insert("args".into(), Value::Array(args));
                }
                Value::Object(out)
            }
            _ => Value::Null,
        }
    }

    /// The `attribute` children of `node` in field `attribute`, as
    /// `[{ "name", "args" }]`. Names not in `known` are warned about.
    pub fn attributes(&mut self, node: Node<'_>, known: &[&str]) -> Value {
        let mut out = Vec::new();
        for attr in children_by_field(node, "attribute") {
            let Some(name_node) = attr.child_by_field_name("name") else {
                continue;
            };
            let name = self.text(name_node);
            if !known.contains(&name) {
                self.warning(
                    name_node,
                    "attribute.unknown",
                    format!("unknown attribute `@{name}`; known: {}", known.join(", ")),
                );
            }
            let args: Vec<Value> = children_by_field(attr, "argument")
                .into_iter()
                .map(|a| self.value(a))
                .collect();
            out.push(json!({ "name": name, "args": args }));
        }
        Value::Array(out)
    }
}

pub fn named_children(node: Node<'_>) -> Vec<Node<'_>> {
    let mut cursor = node.walk();
    node.named_children(&mut cursor)
        .filter(|n| !n.is_extra())
        .collect()
}

pub fn children_by_field<'t>(node: Node<'t>, field: &str) -> Vec<Node<'t>> {
    let mut cursor = node.walk();
    node.children_by_field_name(field, &mut cursor).collect()
}

fn number(text: &str) -> Value {
    if let Ok(i) = text.parse::<i64>() {
        return Value::from(i);
    }
    text.parse::<f64>().map(Value::from).unwrap_or(Value::Null)
}

fn unescape(quoted: &str) -> String {
    let inner = quoted
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .unwrap_or(quoted);
    let mut out = String::with_capacity(inner.len());
    let mut chars = inner.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('n') => out.push('\n'),
            Some('t') => out.push('\t'),
            Some(other) => out.push(other),
            None => {}
        }
    }
    out
}
