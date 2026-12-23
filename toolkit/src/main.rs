#![forbid(unsafe_code)]

use std::process::ExitCode;

const USAGE: &str = "usage: delight [--yaml | --check] <file.delight>

Compiles a Delight file and prints the result as JSON (or YAML). Problems are
printed to stderr as well; the exit code is 1 when there is an error.";

fn main() -> ExitCode {
    let mut yaml = false;
    let mut check = false;
    let mut path = None;
    for arg in std::env::args().skip(1) {
        match arg.as_str() {
            "--yaml" => yaml = true,
            "--check" => check = true,
            "-h" | "--help" => {
                println!("{USAGE}");
                return ExitCode::SUCCESS;
            }
            _ if path.is_none() && !arg.starts_with('-') => path = Some(arg),
            _ => {
                eprintln!("{USAGE}");
                return ExitCode::from(2);
            }
        }
    }
    let Some(path) = path else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    let src = match std::fs::read_to_string(&path) {
        Ok(src) => src,
        Err(e) => {
            eprintln!("{path}: {e}");
            return ExitCode::from(2);
        }
    };

    let output = delight::compile(&src, &delight::builtin());
    for d in &output.diagnostics {
        let start = d.range.start;
        eprintln!(
            "{path}:{}:{}: {}[{}]: {}",
            start.line,
            start.column,
            d.severity.as_str(),
            d.code,
            d.message
        );
    }
    if !check {
        if yaml {
            print!("{}", delight::yaml::to_string(&output.json));
        } else {
            println!(
                "{}",
                serde_json::to_string_pretty(&output.json).expect("JSON values")
            );
        }
    }
    if output.has_errors() {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    }
}
