//! Builds every example and runs its `test` blocks, through the `delight` binary.

use std::path::Path;
use std::process::Command;

#[test]
fn every_example_passes_its_own_tests() {
    let examples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples");
    let mut ran = 0;
    for entry in std::fs::read_dir(&examples).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_some_and(|e| e == "dl") {
            let output = Command::new(env!("CARGO_BIN_EXE_delight"))
                .arg("test")
                .arg(&path)
                .output()
                .unwrap();
            assert!(
                output.status.success(),
                "{} failed:\n{}{}",
                path.display(),
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            );
            ran += 1;
        }
    }
    assert!(ran > 0, "no examples found");
}
