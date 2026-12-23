use serde_json::{Value, json};
use tree_sitter::Node;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Severity {
    Error,
    Warning,
}

impl Severity {
    pub fn as_str(self) -> &'static str {
        match self {
            Severity::Error => "error",
            Severity::Warning => "warning",
        }
    }
}

/// A position in the source file: 1-based line and 1-based column, where a
/// column counts characters (Unicode scalar values), not bytes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Position {
    pub line: usize,
    pub column: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Range {
    pub start: Position,
    pub end: Position,
}

impl Range {
    pub fn of(node: Node<'_>, src: &str) -> Range {
        Range {
            start: position(src, node.start_byte()),
            end: position(src, node.end_byte()),
        }
    }

    fn to_json(self) -> Value {
        json!({
            "start": { "line": self.start.line, "column": self.start.column },
            "end": { "line": self.end.line, "column": self.end.column },
        })
    }
}

fn position(src: &str, byte: usize) -> Position {
    let before = &src[..byte.min(src.len())];
    let line_start = before.rfind('\n').map_or(0, |i| i + 1);
    Position {
        line: before.matches('\n').count() + 1,
        column: before[line_start..].chars().count() + 1,
    }
}

/// A problem found while parsing, lowering or linking. `code` is stable and
/// namespaced by who reports it: `syntax.*`, `host.*`, `link.*`, or the
/// module's keyword-independent name such as `store.*` and `api.*`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Diagnostic {
    pub severity: Severity,
    pub code: String,
    pub message: String,
    pub range: Range,
}

impl Diagnostic {
    pub fn to_json(&self) -> Value {
        json!({
            "severity": self.severity.as_str(),
            "code": self.code,
            "message": self.message,
            "range": self.range.to_json(),
        })
    }
}
