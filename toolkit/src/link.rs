use std::collections::HashMap;

use crate::diagnostic::{Diagnostic, Severity};
use crate::lower::{Reference, Symbol};

/// Resolves every block's references against every block's symbols. Symbols
/// are global as `<keyword>.<name>` for a block without a name and
/// `<keyword>.<block>.<name>` for one with a name.
pub fn link(blocks: &[(String, Vec<Symbol>, Vec<Reference>)]) -> Vec<Diagnostic> {
    let mut table: HashMap<String, &'static str> = HashMap::new();
    for (prefix, symbols, _) in blocks {
        for symbol in symbols {
            table.insert(format!("{prefix}.{}", symbol.name), symbol.kind);
        }
    }
    let mut out = Vec::new();
    for (_, _, references) in blocks {
        for r in references {
            let message = match table.get(&r.name) {
                Some(kind) if r.kinds.contains(kind) => continue,
                Some(kind) => {
                    format!(
                        "`{}` is a {kind}, expected {}",
                        r.name,
                        r.kinds.join(" or ")
                    )
                }
                None => format!("`{}` is not declared by any block in this file", r.name),
            };
            out.push(Diagnostic {
                severity: Severity::Error,
                code: if table.contains_key(&r.name) {
                    "link.kind"
                } else {
                    "link.unresolved"
                }
                .to_string(),
                message,
                range: r.range,
            });
        }
    }
    out
}
