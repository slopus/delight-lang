//! The entry point of a compiled app: an interactive terminal window, or a snapshot.

use std::io::{BufRead, IsTerminal, Write};
use std::time::Instant;

use crate::{App, Ui, encode_ops, render_html, render_text};

const USAGE: &str = "usage: <app> [--timing] [--tap <button> | --window <list> <from> <to>]... [--snapshot | --html | --ops | --stats]";

/// Runs an app with the command line's arguments.
pub fn main<A: App>() {
    let mut args = std::env::args().skip(1).peekable();
    let timing = args.next_if(|a| a == "--timing").is_some();
    let started = Instant::now();
    let mut ui = Ui::<A>::new();
    if timing {
        report("open", started, &mut ui);
    }
    let mut mode = None;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--tap" => {
                let target = args.next().unwrap_or_else(|| fail(USAGE));
                let started = Instant::now();
                ui.tap(&target).unwrap_or_else(|e| fail(&e));
                if timing {
                    report(&format!("tap {target}"), started, &mut ui);
                }
            }
            "--window" => {
                let mut arg = || args.next().unwrap_or_else(|| fail(USAGE));
                let target = arg();
                let mut row = || arg().parse().unwrap_or_else(|_| fail(USAGE));
                let (from, to) = (row(), row());
                let started = Instant::now();
                ui.window(&target, from, to).unwrap_or_else(|e| fail(&e));
                if timing {
                    report(&format!("window {target} {from}..{to}"), started, &mut ui);
                }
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
        _ if timing => {}
        _ => interactive(&mut ui),
    }
}

/// What a host would pay for the last step: the core's time, including
/// encoding the ops it sends, and the ops' count and size.
fn report<A: App>(what: &str, started: Instant, ui: &mut Ui<A>) {
    let ops = ui.take_ops();
    let bytes = encode_ops(&ops).len();
    let elapsed = started.elapsed();
    println!(
        "{what}: {:.2} ms, {} ops, {bytes} bytes",
        elapsed.as_secs_f64() * 1000.0,
        ops.len()
    );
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
