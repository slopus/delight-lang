use serde_json::Value;
use tree_sitter::{Language, Node};

use crate::lower::Cx;

/// A DSL module: a grammar and the lowering of its parse tree to an AST.
///
/// `lower` gets the root of one block's body, parsed with `language`, and
/// returns the block's AST. It reports problems through `cx` and declares the
/// names other blocks may use with `cx.export`. It never fails: a body with
/// syntax errors still lowers to whatever it could read.
pub trait Module: Sync {
    /// What a `use` line names, such as `delight/store`.
    fn id(&self) -> &'static str;
    fn language(&self) -> Language;
    fn lower(&self, cx: &mut Cx<'_>, root: Node<'_>) -> Value;
}

/// The modules this toolkit ships.
pub fn builtin() -> Vec<Box<dyn Module>> {
    vec![
        Box::new(crate::modules::store::Store),
        Box::new(crate::modules::api::Api),
    ]
}
