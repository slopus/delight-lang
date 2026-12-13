//! The entry point of a compiled app: an interactive terminal window, or a snapshot.

use std::io::{BufRead, IsTerminal, Write};

use crate::{App, Ui, encode_ops, render_html, render_text};

const USAGE: &str = "usage: <app> [--tap <button>]... [--snapshot | --html | --ops | --stats]";

/// Runs an app with the command line's arguments.
pub fn main<A: App>() {
    let mut ui = Ui::<A>::new();
    let mut args = std::env::args().skip(1);
    let mut mode = None;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--tap" => {
                let target = args.next().unwrap_or_else(|| fail(USAGE));
                ui.tap(&target).unwrap_or_else(|e| fail(&e));
            }
            "--snapshot" | "--html" | "--ops" | "--stats" => mode = Some(arg),
            _ => fail(USAGE),
        }
    }
    match mode.as_deref() {
        Some("--snapshot") => print!("{}", render_text(ui.roots(), false)),
        Some("--html") => print!("{}", render_html(A::NAME, ui.roots())),
        Some("--ops") => print!("{}", encode_ops(&ui.take_ops())),
        Some("--stats") => println!("{:?}", ui.stats()),
        _ => interactive(&mut ui),
    }
}

fn fail(message: &str) -> ! {
    eprintln!("{message}");
    std::process::exit(2)
}

fn interactive<A: App>(ui: &mut Ui<A>) {
    let tty = std::io::stdout().is_terminal();
    let stdin = std::io::stdin();
    let mut note = String::new();
    loop {
        let mut out = String::new();
        if tty {
            out += "\x1b[2J\x1b[H";
        }
        out += &format!("{}\n\n", A::NAME);
        out += &render_text(ui.roots(), tty);
        let buttons: Vec<String> = ui
            .buttons()
            .into_iter()
            .map(|(id, label)| id.map(str::to_string).unwrap_or(label))
            .collect();
        out += &format!("\n{note}tap: {} · q quits\n> ", buttons.join(", "));
        print!("{out}");
        std::io::stdout().flush().ok();
        let mut line = String::new();
        if stdin.lock().read_line(&mut line).unwrap_or(0) == 0 {
            println!();
            return;
        }
        let line = line.trim();
        if line == "q" {
            return;
        }
        note = match ui.tap(line) {
            Ok(()) => String::new(),
            Err(e) => format!("{e}\n"),
        };
    }
}
