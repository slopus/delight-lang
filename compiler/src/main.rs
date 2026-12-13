use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

use delight::driver;

const USAGE: &str = "\
usage:
  delight check <file.dl>                    check names, types and tokens
  delight emit  <file.dl>                    print the generated Rust
  delight build <file.dl> [-o <out>] [--release]
  delight run   <file.dl> [--release] [-- <app args>]
                                            app args: --tap <button>, --snapshot, --html, --stats
  delight test  <file.dl>                    run the file's `test` blocks
  delight staticlib <file.dl>... -o <lib.a> [--target <rust triple>] [--release]
                                            one C library for native hosts holding every app
                                            (ffi/include/delight.h, docs/protocol.md)";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn run(args: &[String]) -> Result<(), String> {
    let (command, rest) = args.split_first().ok_or(USAGE)?;
    let (ours, app_args) = match rest.iter().position(|a| a == "--") {
        Some(i) => (&rest[..i], &rest[i + 1..]),
        None => (rest, &[][..]),
    };
    let mut files = Vec::new();
    let mut out = None;
    let mut release = false;
    let mut target = None;
    let mut it = ours.iter();
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--release" => release = true,
            "-o" => out = Some(PathBuf::from(it.next().ok_or(USAGE)?)),
            "--target" => target = Some(it.next().ok_or(USAGE)?.clone()),
            _ if !arg.starts_with('-') => files.push(PathBuf::from(arg)),
            _ => return Err(USAGE.into()),
        }
    }
    if command == "staticlib" {
        let out = out.ok_or(USAGE)?;
        if files.is_empty() {
            return Err(USAGE.into());
        }
        let project = driver::write_library(&files)?;
        let lib = driver::build_staticlib(&project, target.as_deref(), release)?;
        std::fs::copy(&lib, &out).map_err(|e| format!("{}: {e}", out.display()))?;
        println!("built {}", out.display());
        return Ok(());
    }
    let [file] = files.as_slice() else {
        return Err(USAGE.into());
    };
    match command.as_str() {
        "check" => {
            let compiled = driver::read_and_compile(file)?;
            println!("{}: ok ({})", file.display(), compiled.app_name);
            Ok(())
        }
        "emit" => {
            print!("{}", driver::read_and_compile(file)?.rust);
            Ok(())
        }
        "build" => {
            let project = driver::write_project(file)?;
            let binary = driver::build(&project, release)?;
            let out = out.unwrap_or_else(|| {
                Path::new(&file.file_stem().unwrap_or_default())
                    .with_extension(std::env::consts::EXE_EXTENSION)
            });
            std::fs::copy(&binary, &out).map_err(|e| format!("{}: {e}", out.display()))?;
            println!("built {}", out.display());
            Ok(())
        }
        "run" => {
            let project = driver::write_project(file)?;
            let binary = driver::build(&project, release)?;
            let mut cmd = Command::new(binary);
            cmd.args(app_args);
            let status = cmd.status().map_err(|e| e.to_string())?;
            if status.success() {
                Ok(())
            } else {
                Err(format!("app exited with {status}"))
            }
        }
        "test" => {
            let project = driver::write_project(file)?;
            driver::status(driver::cargo(&project, &["test"]))
        }
        _ => Err(USAGE.into()),
    }
}
