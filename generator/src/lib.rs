//! tree-sitter's parser generator, called from JavaScript in the same process.
//! `src/generator.ts` has the other side; `npm run generator` builds it.

use serde_json::{Value, json};
use tree_sitter_generate::{
    ALLOC_HEADER, ARRAY_HEADER, OptLevel, PARSER_HEADER, generate_parser_for_grammar,
};

/// Room for `len` bytes, which the caller fills and hands to `generate`.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// Takes `{ grammar, version }` as JSON, `grammar` being a grammar.json's text,
/// and returns where the answer is: its length in 4 bytes, little-endian, then
/// `{ files }` or `{ error, message }` as JSON. It lives as long as the instance.
///
/// # Safety
///
/// `input` must come from `alloc(len)` and not have been given before.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn generate(input: *mut u8, len: usize) -> *const u8 {
    // SAFETY: the caller hands over an allocation of `alloc(len)`, once.
    let input = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(input, len)) };
    let answer = run(&input).to_string();
    let mut out = (answer.len() as u32).to_le_bytes().to_vec();
    out.extend(answer.into_bytes());
    out.leak().as_ptr()
}

fn run(input: &[u8]) -> Value {
    let input: Value = match serde_json::from_slice(input) {
        Ok(v) => v,
        Err(e) => return json!({ "error": null, "message": e.to_string() }),
    };
    let part = |i: usize| input["version"][i].as_u64().unwrap_or(0) as u8;
    let version = Some((part(0), part(1), part(2)));
    let grammar = input["grammar"].as_str().unwrap_or_default();
    match generate_parser_for_grammar(grammar, version, OptLevel::default(), &mut Vec::new()) {
        Ok((_, parser)) => json!({ "files": {
            "parser.c": parser,
            "tree_sitter/alloc.h": ALLOC_HEADER,
            "tree_sitter/array.h": ARRAY_HEADER,
            "tree_sitter/parser.h": PARSER_HEADER,
        }}),
        Err(e) => json!({ "error": e, "message": e.to_string() }),
    }
}
