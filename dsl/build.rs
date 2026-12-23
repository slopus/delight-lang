//! Compiles the generated parser of every grammar. Run `tree-sitter generate`
//! in a grammar's folder after changing its grammar.js; parser.c is committed.

const GRAMMARS: &[&str] = &["host", "store", "api"];

fn main() {
    for grammar in GRAMMARS {
        let src = std::path::Path::new(grammar).join("src");
        cc::Build::new()
            .include(&src)
            .file(src.join("parser.c"))
            .std("c11")
            .warnings(false)
            .compile(&format!("tree-sitter-{grammar}"));
        println!("cargo:rerun-if-changed={}", src.join("parser.c").display());
    }
}
