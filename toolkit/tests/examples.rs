//! Every `examples/**/*.delight` compiles without errors to the JSON and YAML
//! committed next to it. Run with `UPDATE_EXPECT=1` to rewrite them.

use std::path::{Path, PathBuf};

fn delight_files(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            delight_files(&path, out);
        } else if path.extension().is_some_and(|e| e == "delight") {
            out.push(path);
        }
    }
}

#[test]
fn examples_match_their_output() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples");
    let mut files = Vec::new();
    delight_files(&root, &mut files);
    assert!(!files.is_empty());
    let update = std::env::var_os("UPDATE_EXPECT").is_some();
    for file in files {
        let src = std::fs::read_to_string(&file).unwrap();
        let output = delight::compile(&src, &delight::builtin());
        assert!(
            output.diagnostics.is_empty(),
            "{}: {:#?}",
            file.display(),
            output.diagnostics
        );
        let json = serde_json::to_string_pretty(&output.json).unwrap() + "\n";
        let yaml = delight::yaml::to_string(&output.json);
        for (ext, actual) in [("json", json), ("yaml", yaml)] {
            let expected_path = file.with_extension(ext);
            if update {
                std::fs::write(&expected_path, &actual).unwrap();
                continue;
            }
            let expected = std::fs::read_to_string(&expected_path).unwrap_or_default();
            assert!(
                expected == actual,
                "{} is out of date; run `UPDATE_EXPECT=1 cargo test`",
                expected_path.display()
            );
        }
    }
}
