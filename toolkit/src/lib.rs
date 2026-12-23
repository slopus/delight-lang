//! The Delight toolkit: parses a Delight file, hands each block to the DSL
//! module its keyword names, links names across blocks and returns the
//! result as JSON. See `docs/toolkit.md`.

#![forbid(unsafe_code)]

mod compile;
mod diagnostic;
mod link;
mod lower;
mod module;
pub mod modules;
pub mod yaml;

pub use compile::{Output, compile};
pub use diagnostic::{Diagnostic, Position, Range, Severity};
pub use lower::{BUILTIN_TYPES, Cx, Reference, Symbol, children_by_field, named_children};
pub use module::{Module, builtin};
