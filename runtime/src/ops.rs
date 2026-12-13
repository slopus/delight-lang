//! The changes a native host applies to its own view tree.
//!
//! A host keeps one view per node. Node 0 is the root container; every other node
//! is created before it is set or placed. Ops arrive in batches, and a host applies
//! a batch in one transaction.

use crate::{Kind, Prop, Value};

#[derive(Clone, Debug, PartialEq)]
pub enum Op {
    Create {
        node: u32,
        kind: Kind,
        tappable: bool,
    },
    Set {
        node: u32,
        prop: Prop,
        value: Value,
    },
    /// The complete, ordered child list of a node.
    Children {
        node: u32,
        children: Vec<u32>,
    },
    /// The node and everything under it are gone.
    Remove {
        node: u32,
    },
}

/// A batch as JSON lines, one op per line:
/// `{"op":"create","node":1,"kind":"column","tappable":false}`
/// `{"op":"set","node":1,"prop":"gap","value":8}`
/// `{"op":"children","node":0,"children":[1]}`
/// `{"op":"remove","node":4}`
pub fn encode_ops(ops: &[Op]) -> String {
    let mut out = String::new();
    for op in ops {
        match op {
            Op::Create {
                node,
                kind,
                tappable,
            } => {
                out += &format!(
                    "{{\"op\":\"create\",\"node\":{node},\"kind\":\"{}\",\"tappable\":{tappable}}}",
                    kind.name()
                )
            }
            Op::Set { node, prop, value } => {
                out += &format!(
                    "{{\"op\":\"set\",\"node\":{node},\"prop\":\"{}\",\"value\":{}}}",
                    prop.name(),
                    json_value(value)
                )
            }
            Op::Children { node, children } => {
                let list: Vec<String> = children.iter().map(u32::to_string).collect();
                out += &format!(
                    "{{\"op\":\"children\",\"node\":{node},\"children\":[{}]}}",
                    list.join(",")
                );
            }
            Op::Remove { node } => out += &format!("{{\"op\":\"remove\",\"node\":{node}}}"),
        }
        out.push('\n');
    }
    out
}

fn json_value(value: &Value) -> String {
    match value {
        Value::Int(n) => n.to_string(),
        Value::Float(x) if x.is_finite() => format!("{x:?}"),
        Value::Float(_) => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Str(s) => json_string(s),
    }
}

fn json_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out += "\\\"",
            '\\' => out += "\\\\",
            '\n' => out += "\\n",
            '\r' => out += "\\r",
            '\t' => out += "\\t",
            c if (c as u32) < 0x20 => out += &format!("\\u{:04x}", c as u32),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}
