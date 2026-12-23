use std::collections::HashMap;

use serde_json::{Map, Value, json};
use tree_sitter::{Node, Parser, Point, Tree};

use crate::diagnostic::{Diagnostic, Range, Severity};
use crate::link::link;
use crate::lower::{Cx, named_children};
use crate::module::Module;

/// The version of the output format in `docs/toolkit.md`.
pub const FORMAT: u64 = 1;

pub struct Output {
    /// `{ "delight", "uses", "blocks", "diagnostics" }`.
    pub json: Value,
    pub diagnostics: Vec<Diagnostic>,
}

impl Output {
    pub fn has_errors(&self) -> bool {
        self.diagnostics
            .iter()
            .any(|d| d.severity == Severity::Error)
    }
}

/// Compiles the Delight file `src` with the given modules.
pub fn compile(src: &str, modules: &[Box<dyn Module>]) -> Output {
    let mut diagnostics = Vec::new();
    let host = parse(src, &delight_grammars::HOST.into(), None);
    let root = host.root_node();
    syntax_errors(root, src, &mut diagnostics);

    let mut uses = Vec::new();
    let mut by_keyword: HashMap<String, &dyn Module> = HashMap::new();
    let mut blocks = Vec::new();
    let mut linked = Vec::new();
    let mut seen_blocks: HashMap<String, ()> = HashMap::new();

    let mut cx = Cx::new(src);
    for node in named_children(root) {
        match node.kind() {
            "use" => {
                let Some(module_node) = node.child_by_field_name("module") else {
                    continue;
                };
                let id = cx.string(module_node);
                let keyword = match node.child_by_field_name("alias") {
                    Some(alias) => cx.text(alias).to_string(),
                    None => id.rsplit('/').next().unwrap_or(&id).to_string(),
                };
                let Some(module) = modules.iter().find(|m| m.id() == id) else {
                    let known: Vec<_> = modules.iter().map(|m| m.id()).collect();
                    cx.error(
                        module_node,
                        "host.unknown-module",
                        format!("no module `{id}`; known: {}", known.join(", ")),
                    );
                    continue;
                };
                if by_keyword
                    .insert(keyword.clone(), module.as_ref())
                    .is_some()
                {
                    cx.error(
                        node,
                        "host.duplicate-use",
                        format!("`{keyword}` is already used"),
                    );
                    continue;
                }
                uses.push(json!({ "keyword": keyword, "module": id }));
            }
            "block" => {
                let (Some(keyword_node), Some(body)) = (
                    node.child_by_field_name("keyword"),
                    node.child_by_field_name("body"),
                ) else {
                    continue;
                };
                let keyword = cx.text(keyword_node);
                let name = node.child_by_field_name("name").map(|n| cx.text(n));
                let Some(module) = by_keyword.get(keyword).copied() else {
                    cx.error(
                        keyword_node,
                        "host.unknown-keyword",
                        format!(
                            "`{keyword}` is not a module this file uses; add `use \"delight/{keyword}\"`"
                        ),
                    );
                    continue;
                };
                let prefix = match name {
                    Some(name) => format!("{keyword}.{name}"),
                    None => keyword.to_string(),
                };
                if seen_blocks.insert(prefix.clone(), ()).is_some() {
                    cx.error(
                        node,
                        "host.duplicate-block",
                        format!("`{prefix}` is declared twice"),
                    );
                }

                let tree = parse(src, &module.language(), Some(body));
                let body_root = tree.root_node();
                syntax_errors(body_root, src, &mut diagnostics);
                let mut block_cx = Cx::new(src);
                let ast = module.lower(&mut block_cx, body_root);
                diagnostics.append(&mut block_cx.diagnostics);
                linked.push((prefix, block_cx.symbols, block_cx.references));

                let mut block = Map::new();
                block.insert("keyword".into(), keyword.into());
                block.insert("module".into(), module.id().into());
                block.insert("name".into(), name.map_or(Value::Null, Value::from));
                block.insert("doc".into(), cx.doc(node));
                block.insert("ast".into(), ast);
                blocks.push(Value::Object(block));
            }
            _ => {}
        }
    }
    diagnostics.append(&mut cx.diagnostics);
    diagnostics.extend(link(&linked));
    diagnostics.sort_by_key(|d| (d.range, d.severity));
    diagnostics.dedup();

    let json = json!({
        "delight": FORMAT,
        "uses": uses,
        "blocks": blocks,
        "diagnostics": diagnostics.iter().map(Diagnostic::to_json).collect::<Vec<_>>(),
    });
    Output { json, diagnostics }
}

/// Parses `src` with `language`, only inside `body`'s braces when given, so
/// that positions in the tree stay positions in the whole file.
fn parse(src: &str, language: &tree_sitter::Language, body: Option<Node<'_>>) -> Tree {
    let mut parser = Parser::new();
    parser
        .set_language(language)
        .expect("grammar built with a compatible tree-sitter");
    if let Some(body) = body {
        let start = body.start_position();
        let end = body.end_position();
        let range = tree_sitter::Range {
            start_byte: body.start_byte() + 1,
            end_byte: body.end_byte().saturating_sub(1).max(body.start_byte() + 1),
            start_point: Point {
                row: start.row,
                column: start.column + 1,
            },
            end_point: Point {
                row: end.row,
                column: end.column.saturating_sub(1),
            },
        };
        parser
            .set_included_ranges(&[range])
            .expect("body range is ordered");
    }
    parser
        .parse(src, None)
        .expect("parsing without a timeout or cancellation")
}

/// Reports every ERROR and MISSING node under `node`.
fn syntax_errors(node: Node<'_>, src: &str, out: &mut Vec<Diagnostic>) {
    if !node.has_error() {
        return;
    }
    let (code, message) = if node.is_missing() {
        ("syntax.missing", format!("missing `{}`", node.kind()))
    } else if node.is_error() {
        let text = src[node.byte_range()].trim();
        let first = text.split_whitespace().next().unwrap_or(text);
        let shown: String = first.chars().take(40).collect();
        ("syntax.unexpected", format!("unexpected `{shown}`"))
    } else {
        let mut cursor = node.walk();
        for child in node.children(&mut cursor) {
            syntax_errors(child, src, out);
        }
        return;
    };
    out.push(Diagnostic {
        severity: Severity::Error,
        code: code.to_string(),
        message,
        range: Range::of(node, src),
    });
}
