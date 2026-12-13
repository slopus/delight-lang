//! The Delight compiler: `.dl` source to Rust, built with cargo against `delight-runtime`.

#![forbid(unsafe_code)]

pub mod ast;
pub mod check;
pub mod driver;
pub mod emit;
pub mod lexer;
pub mod parser;

use std::fmt;

use lexer::Pos;

#[derive(Debug, Clone, PartialEq)]
pub struct Error {
    pub pos: Pos,
    pub message: String,
}

impl Error {
    pub fn new(pos: Pos, message: impl Into<String>) -> Self {
        Error {
            pos,
            message: message.into(),
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}:{}: {}", self.pos.line, self.pos.col, self.message)
    }
}

/// A checked program and the Rust it compiles to.
pub struct Compiled {
    pub app_name: String,
    pub rust: String,
}

/// Parses, checks and emits one source file.
pub fn compile(source: &str, source_name: &str) -> Result<Compiled, Error> {
    let file = parser::parse(lexer::lex(source)?)?;
    let env = check::check(&file)?;
    let rust = emit::emit(&file, &env, source_name);
    let app_name = file
        .app
        .as_ref()
        .map(|(name, _)| name.clone())
        .unwrap_or_default();
    Ok(Compiled { app_name, rust })
}
