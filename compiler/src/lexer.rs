//! Tokens, with the layout of lines turned into `Newline`, `Indent` and `Dedent`.

use crate::Error;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Pos {
    pub line: u32,
    pub col: u32,
}

#[derive(Clone, Debug, PartialEq)]
pub enum StrPart {
    Lit(String),
    /// The tokens of a `{ … }` interpolation, ending in `Eof`.
    Interp(Vec<Token>),
}

#[derive(Clone, Debug, PartialEq)]
pub enum Tok {
    Ident(String),
    Int(i64),
    Float(f64),
    Str(Vec<StrPart>),
    Sym(&'static str),
    Newline,
    Indent,
    Dedent,
    Eof,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Token {
    pub tok: Tok,
    pub pos: Pos,
}

const SYMBOLS: [&str; 29] = [
    "->", "&&", "||", "==", "!=", "<=", ">=", "+=", "-=", "*=", "/=", "(", ")", "[", "]", ",", ":",
    "=", "+", "-", "*", "/", "%", "<", ">", "!", ";", "?", ".",
];

/// Lexes a whole file: a line that starts deeper than the one before opens a block.
pub fn lex(source: &str) -> Result<Vec<Token>, Error> {
    Lexer::new(source, Pos { line: 1, col: 1 }).run(true)
}

struct Lexer {
    chars: Vec<char>,
    at: usize,
    pos: Pos,
}

impl Lexer {
    fn new(source: &str, pos: Pos) -> Self {
        Lexer {
            chars: source.chars().collect(),
            at: 0,
            pos,
        }
    }

    fn peek(&self, ahead: usize) -> Option<char> {
        self.chars.get(self.at + ahead).copied()
    }

    fn bump(&mut self) -> Option<char> {
        let c = self.peek(0)?;
        self.at += 1;
        if c == '\n' {
            self.pos.line += 1;
            self.pos.col = 1;
        } else {
            self.pos.col += 1;
        }
        Some(c)
    }

    fn run(mut self, layout: bool) -> Result<Vec<Token>, Error> {
        let mut tokens: Vec<Token> = Vec::new();
        let mut indents = vec![0usize];
        let mut parens = 0usize;
        let mut line_start = layout;
        loop {
            if line_start {
                line_start = false;
                if let Some(width) = self.line_indent()? {
                    let pos = self.pos;
                    let current = *indents.last().unwrap_or(&0);
                    if width > current {
                        indents.push(width);
                        tokens.push(Token {
                            tok: Tok::Indent,
                            pos,
                        });
                    } else {
                        while width < *indents.last().unwrap_or(&0) {
                            indents.pop();
                            tokens.push(Token {
                                tok: Tok::Dedent,
                                pos,
                            });
                        }
                        if width != *indents.last().unwrap_or(&0) {
                            return Err(Error::new(
                                pos,
                                "this line's indentation matches no outer block",
                            ));
                        }
                    }
                }
            }
            while let Some(c) = self.peek(0) {
                if c == ' ' || c == '\r' || (c == '\n' && (!layout || parens > 0)) {
                    self.bump();
                } else if c == '/' && self.peek(1) == Some('/') {
                    while self.peek(0).is_some_and(|c| c != '\n') {
                        self.bump();
                    }
                } else {
                    break;
                }
            }
            let pos = self.pos;
            let Some(c) = self.peek(0) else {
                if layout
                    && tokens
                        .last()
                        .is_some_and(|t| !matches!(t.tok, Tok::Newline))
                {
                    tokens.push(Token {
                        tok: Tok::Newline,
                        pos,
                    });
                }
                for _ in 1..indents.len() {
                    tokens.push(Token {
                        tok: Tok::Dedent,
                        pos,
                    });
                }
                tokens.push(Token { tok: Tok::Eof, pos });
                return Ok(tokens);
            };
            let tok = if c == '\n' {
                self.bump();
                line_start = true;
                if tokens
                    .last()
                    .is_none_or(|t| matches!(t.tok, Tok::Newline | Tok::Indent | Tok::Dedent))
                {
                    continue;
                }
                Tok::Newline
            } else if c == '\t' {
                return Err(Error::new(pos, "indent with spaces, not tabs"));
            } else if c.is_alphabetic() || c == '_' {
                let mut name = String::new();
                while let Some(c) = self.peek(0).filter(|c| c.is_alphanumeric() || *c == '_') {
                    name.push(c);
                    self.bump();
                }
                Tok::Ident(name)
            } else if c.is_ascii_digit() {
                self.number(pos)?
            } else if c == '"' {
                self.bump();
                Tok::Str(self.string(pos)?)
            } else {
                let sym = SYMBOLS
                    .iter()
                    .find(|s| {
                        s.chars()
                            .enumerate()
                            .all(|(i, sc)| self.peek(i) == Some(sc))
                    })
                    .ok_or_else(|| Error::new(pos, format!("unexpected character `{c}`")))?;
                for _ in 0..sym.len() {
                    self.bump();
                }
                match *sym {
                    "(" | "[" => parens += 1,
                    ")" | "]" => parens = parens.saturating_sub(1),
                    _ => {}
                }
                Tok::Sym(sym)
            };
            tokens.push(Token { tok, pos });
        }
    }

    /// Skips blank and comment-only lines, and returns the indentation of the next
    /// line with code, or `None` at the end of the file.
    fn line_indent(&mut self) -> Result<Option<usize>, Error> {
        loop {
            let mut width = 0;
            while let Some(c) = self.peek(0) {
                match c {
                    ' ' => width += 1,
                    '\t' => return Err(Error::new(self.pos, "indent with spaces, not tabs")),
                    '\r' => {}
                    _ => break,
                }
                self.bump();
            }
            match self.peek(0) {
                None => return Ok(None),
                Some('\n') => {
                    self.bump();
                }
                Some('/') if self.peek(1) == Some('/') => {
                    while self.peek(0).is_some_and(|c| c != '\n') {
                        self.bump();
                    }
                }
                Some(_) => return Ok(Some(width)),
            }
        }
    }

    fn number(&mut self, pos: Pos) -> Result<Tok, Error> {
        let mut text = String::new();
        let mut float = false;
        while let Some(c) = self.peek(0) {
            if c.is_ascii_digit() || c == '_' {
                text.push(c);
            } else if c == '.' && !float && self.peek(1).is_some_and(|d| d.is_ascii_digit()) {
                float = true;
                text.push(c);
            } else {
                break;
            }
            self.bump();
        }
        let text = text.replace('_', "");
        if float {
            text.parse()
                .map(Tok::Float)
                .map_err(|_| Error::new(pos, "bad number"))
        } else {
            text.parse()
                .map(Tok::Int)
                .map_err(|_| Error::new(pos, "integer out of range"))
        }
    }

    fn string(&mut self, start: Pos) -> Result<Vec<StrPart>, Error> {
        let mut parts = Vec::new();
        let mut lit = String::new();
        loop {
            match self.bump() {
                None | Some('\n') => return Err(Error::new(start, "unterminated string")),
                Some('"') => break,
                Some('{') => {
                    if !lit.is_empty() {
                        parts.push(StrPart::Lit(std::mem::take(&mut lit)));
                    }
                    parts.push(StrPart::Interp(self.interpolation()?));
                }
                Some('\\') => {
                    let escape_pos = self.pos;
                    match self.bump() {
                        Some('n') => lit.push('\n'),
                        Some('t') => lit.push('\t'),
                        Some(c @ ('"' | '\\' | '{' | '}')) => lit.push(c),
                        _ => return Err(Error::new(escape_pos, "unknown escape")),
                    }
                }
                Some(c) => lit.push(c),
            }
        }
        if !lit.is_empty() || parts.is_empty() {
            parts.push(StrPart::Lit(lit));
        }
        Ok(parts)
    }

    /// Lexes the inside of `{ … }` up to its closing brace.
    fn interpolation(&mut self) -> Result<Vec<Token>, Error> {
        let start = self.pos;
        let from = self.at;
        loop {
            match self.bump() {
                None | Some('\n') => return Err(Error::new(start, "unterminated `{`")),
                Some('}') => break,
                Some('"' | '{') => {
                    return Err(Error::new(
                        start,
                        "strings and braces inside `{ }` are not supported",
                    ));
                }
                _ => {}
            }
        }
        let inner: String = self.chars[from..self.at - 1].iter().collect();
        Lexer::new(&inner, start).run(false)
    }
}
