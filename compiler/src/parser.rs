use crate::Error;
use crate::ast::*;
use crate::lexer::{Pos, StrPart, Tok, Token};

pub fn parse(tokens: Vec<Token>) -> Result<File, Error> {
    let mut p = Parser { tokens, at: 0 };
    let mut file = File {
        app: None,
        states: Vec::new(),
        view: None,
        fns: Vec::new(),
        tests: Vec::new(),
    };
    loop {
        let pos = p.pos();
        if p.eat_word("app") {
            if file.app.is_some() {
                return Err(Error::new(pos, "a file holds one `app`"));
            }
            file.app = Some((p.ident("the app's name")?, pos));
            p.end_line()?;
        } else if p.eat_word("state") {
            let name = p.ident("a state name")?;
            let ty = if p.eat_sym(":") { Some(p.ty()?) } else { None };
            p.expect_sym("=")?;
            let init = p.expr()?;
            if p.eat_word("on") {
                return Err(Error::new(
                    pos,
                    "state lanes (`on main`) are not implemented yet",
                ));
            }
            p.end_line()?;
            file.states.push(State {
                name,
                pos,
                ty,
                init,
            });
        } else if p.eat_word("view") {
            if file.view.is_some() {
                return Err(Error::new(pos, "a file holds one `view`"));
            }
            p.end_line()?;
            file.view = Some((pos, p.block(Parser::view)?));
        } else if p.eat_word("fn") {
            let name = p.ident("a function name")?;
            p.expect_sym("->")?;
            let body = p.handler_body()?;
            file.fns.push(Fn { name, pos, body });
        } else if p.eat_word("test") {
            let name = p.plain_string("a test name")?;
            p.end_line()?;
            let body = p.block(Parser::stmt)?;
            file.tests.push(Test { name, pos, body });
        } else if p.peek() == &Tok::Eof {
            return Ok(file);
        } else {
            return Err(p.unexpected("`app`, `state`, `view`, `fn` or `test`"));
        }
    }
}

const ELEMENTS: [&str; 5] = ["column", "row", "text", "button", "spacer"];

struct Parser {
    tokens: Vec<Token>,
    at: usize,
}

impl Parser {
    fn peek(&self) -> &Tok {
        &self.tokens[self.at].tok
    }

    fn peek_at(&self, ahead: usize) -> &Tok {
        let last = self.tokens.len() - 1;
        &self.tokens[(self.at + ahead).min(last)].tok
    }

    fn pos(&self) -> Pos {
        self.tokens[self.at].pos
    }

    fn bump(&mut self) -> Tok {
        let tok = self.tokens[self.at].tok.clone();
        if self.at < self.tokens.len() - 1 {
            self.at += 1;
        }
        tok
    }

    fn unexpected(&self, wanted: &str) -> Error {
        let found = match self.peek() {
            Tok::Ident(name) => format!("`{name}`"),
            Tok::Int(n) => format!("`{n}`"),
            Tok::Float(x) => format!("`{x}`"),
            Tok::Str(_) => "a string".into(),
            Tok::Sym(s) => format!("`{s}`"),
            Tok::Newline => "the end of the line".into(),
            Tok::Indent => "an indented block".into(),
            Tok::Dedent => "the end of the block".into(),
            Tok::Eof => "the end of the file".into(),
        };
        Error::new(self.pos(), format!("expected {wanted}, found {found}"))
    }

    fn at_sym(&self, sym: &str) -> bool {
        matches!(self.peek(), Tok::Sym(s) if *s == sym)
    }

    fn eat_sym(&mut self, sym: &str) -> bool {
        let hit = self.at_sym(sym);
        if hit {
            self.bump();
        }
        hit
    }

    fn expect_sym(&mut self, sym: &str) -> Result<(), Error> {
        if self.eat_sym(sym) {
            Ok(())
        } else {
            Err(self.unexpected(&format!("`{sym}`")))
        }
    }

    fn eat_word(&mut self, word: &str) -> bool {
        let hit = matches!(self.peek(), Tok::Ident(w) if w == word);
        if hit {
            self.bump();
        }
        hit
    }

    fn end_line(&mut self) -> Result<(), Error> {
        match self.peek() {
            Tok::Newline => {
                self.bump();
                Ok(())
            }
            Tok::Eof => Ok(()),
            _ => Err(self.unexpected("the end of the line")),
        }
    }

    /// An indented block of items, each parsed by `item`.
    fn block<T>(&mut self, item: fn(&mut Self) -> Result<T, Error>) -> Result<Vec<T>, Error> {
        if self.peek() != &Tok::Indent {
            return Err(self.unexpected("an indented block"));
        }
        self.bump();
        let mut items = Vec::new();
        while !matches!(self.peek(), Tok::Dedent | Tok::Eof) {
            items.push(item(self)?);
        }
        self.bump();
        Ok(items)
    }

    fn ident(&mut self, what: &str) -> Result<String, Error> {
        match self.peek() {
            Tok::Ident(name) => {
                let name = name.clone();
                self.bump();
                Ok(name)
            }
            _ => Err(self.unexpected(what)),
        }
    }

    fn plain_string(&mut self, what: &str) -> Result<String, Error> {
        if let Tok::Str(parts) = self.peek()
            && let [StrPart::Lit(text)] = parts.as_slice()
        {
            let text = text.clone();
            self.bump();
            return Ok(text);
        }
        Err(self.unexpected(what))
    }

    fn ty(&mut self) -> Result<Type, Error> {
        let pos = self.pos();
        Ok(match self.ident("a type")?.as_str() {
            "Int" => Type::Int,
            "Float" => Type::Float,
            "Bool" => Type::Bool,
            "String" => Type::String,
            other => return Err(Error::new(pos, format!("unknown type `{other}`"))),
        })
    }

    fn view(&mut self) -> Result<View, Error> {
        let pos = self.pos();
        if self.eat_word("if") {
            let cond = self.expr()?;
            self.end_line()?;
            let then = self.block(Parser::view)?;
            let otherwise = if self.eat_word("else") {
                if matches!(self.peek(), Tok::Ident(w) if w == "if") {
                    vec![self.view()?]
                } else {
                    self.end_line()?;
                    self.block(Parser::view)?
                }
            } else {
                Vec::new()
            };
            return Ok(View::If {
                pos,
                cond,
                then,
                otherwise,
            });
        }
        let name = self.ident("a view")?;
        if matches!(self.peek(), Tok::Sym("=" | "+=" | "-=" | "*=" | "/=")) {
            return Err(Error::new(
                pos,
                "a view holds elements only; put statements after `->` or in a `fn`",
            ));
        }
        let content =
            if self.at_line_end() || self.at_property() || self.at_sym("->") || self.at_sym(",") {
                None
            } else {
                Some(self.expr()?)
            };
        let mut props = Vec::new();
        loop {
            if self.at_property() {
                let pos = self.pos();
                let name = self.ident("a property")?;
                self.bump();
                let value = if name == "id" {
                    let pos = self.pos();
                    match self.bump() {
                        Tok::Ident(id) => PropValue::Id(id),
                        Tok::Str(parts) => match parts.as_slice() {
                            [StrPart::Lit(id)] => PropValue::Id(id.clone()),
                            _ => return Err(Error::new(pos, "an id is a name or a plain string")),
                        },
                        _ => return Err(Error::new(pos, "an id is a name or a plain string")),
                    }
                } else {
                    PropValue::Expr(self.expr()?)
                };
                props.push(Property { name, pos, value });
            } else if !self.eat_sym(",") {
                break;
            }
        }
        let handler = if self.eat_sym("->") {
            Some(self.inline_stmts()?)
        } else {
            None
        };
        self.end_line()?;
        let children = if self.peek() == &Tok::Indent {
            self.block(Parser::view)?
        } else {
            Vec::new()
        };
        Ok(View::Element(Element {
            name,
            pos,
            content,
            props,
            handler,
            children,
        }))
    }

    fn at_line_end(&self) -> bool {
        matches!(self.peek(), Tok::Newline | Tok::Eof)
    }

    fn at_property(&self) -> bool {
        matches!(self.peek(), Tok::Ident(_)) && matches!(self.peek_at(1), Tok::Sym(":"))
    }

    /// The body after `->`: statements on the same line, or an indented block.
    fn handler_body(&mut self) -> Result<Vec<Stmt>, Error> {
        if self.at_line_end() {
            self.end_line()?;
            return self.block(Parser::stmt);
        }
        let stmts = self.inline_stmts()?;
        self.end_line()?;
        Ok(stmts)
    }

    /// Statements up to the end of the line, separated by `;`.
    fn inline_stmts(&mut self) -> Result<Vec<Stmt>, Error> {
        let mut stmts = vec![self.simple_stmt()?];
        while self.eat_sym(";") {
            stmts.push(self.simple_stmt()?);
        }
        Ok(stmts)
    }

    fn stmt(&mut self) -> Result<Stmt, Error> {
        let stmt = self.simple_stmt()?;
        self.end_line()?;
        Ok(stmt)
    }

    fn simple_stmt(&mut self) -> Result<Stmt, Error> {
        let pos = self.pos();
        let name = self.ident("a statement")?;
        let op = match self.peek() {
            Tok::Sym("=") => None,
            Tok::Sym("+=") => Some(BinOp::Add),
            Tok::Sym("-=") => Some(BinOp::Sub),
            Tok::Sym("*=") => Some(BinOp::Mul),
            Tok::Sym("/=") => Some(BinOp::Div),
            _ => {
                return Ok(match name.as_str() {
                    "tap" => Stmt::Tap {
                        pos,
                        target: self.plain_string("a button's id or label")?,
                    },
                    "expect" => Stmt::Expect {
                        pos,
                        cond: self.expr()?,
                    },
                    "expect_text" => Stmt::ExpectText {
                        pos,
                        text: self.expr()?,
                    },
                    _ if ELEMENTS.contains(&name.as_str()) => {
                        return Err(Error::new(
                            pos,
                            format!("`{name}` is an element; elements go in the `view`"),
                        ));
                    }
                    _ if !self.at_line_end() && !self.at_sym(";") => {
                        return Err(self.unexpected(
                            "`=`, `+=`, `-=`, `*=`, `/=` or the end of the statement",
                        ));
                    }
                    _ => Stmt::Call { pos, name },
                });
            }
        };
        self.bump();
        let value = self.expr()?;
        Ok(Stmt::Assign {
            pos,
            target: name,
            op,
            value,
        })
    }

    fn expr(&mut self) -> Result<Expr, Error> {
        let cond = self.binary(0)?;
        if !self.at_sym("?") {
            return Ok(cond);
        }
        self.bump();
        let then = self.binary(0)?;
        self.expect_sym(":")?;
        let otherwise = self.expr()?;
        Ok(Expr {
            pos: cond.pos,
            kind: ExprKind::Ternary(Box::new(cond), Box::new(then), Box::new(otherwise)),
        })
    }

    fn binary(&mut self, min_level: u8) -> Result<Expr, Error> {
        let mut left = self.unary()?;
        loop {
            let Some((op, level)) = (match self.peek() {
                Tok::Sym(s) => binop(s),
                _ => None,
            }) else {
                return Ok(left);
            };
            if level < min_level {
                return Ok(left);
            }
            self.bump();
            let right = self.binary(level + 1)?;
            left = Expr {
                pos: left.pos,
                kind: ExprKind::Binary(op, Box::new(left), Box::new(right)),
            };
        }
    }

    fn unary(&mut self) -> Result<Expr, Error> {
        let pos = self.pos();
        let op = if self.eat_sym("-") {
            UnOp::Neg
        } else if self.eat_sym("!") {
            UnOp::Not
        } else {
            return self.primary();
        };
        Ok(Expr {
            pos,
            kind: ExprKind::Unary(op, Box::new(self.unary()?)),
        })
    }

    fn primary(&mut self) -> Result<Expr, Error> {
        let pos = self.pos();
        let kind = match self.peek().clone() {
            Tok::Int(n) => {
                self.bump();
                ExprKind::Int(n)
            }
            Tok::Float(x) => {
                self.bump();
                ExprKind::Float(x)
            }
            Tok::Str(parts) => {
                self.bump();
                let mut pieces = Vec::new();
                for part in parts {
                    pieces.push(match part {
                        StrPart::Lit(text) => Piece::Lit(text),
                        StrPart::Interp(tokens) => {
                            let mut inner = Parser { tokens, at: 0 };
                            let expr = inner.expr()?;
                            if inner.peek() != &Tok::Eof {
                                return Err(inner.unexpected("`}`"));
                            }
                            Piece::Expr(expr)
                        }
                    });
                }
                ExprKind::Str(pieces)
            }
            Tok::Ident(name) => {
                self.bump();
                match name.as_str() {
                    "true" => ExprKind::Bool(true),
                    "false" => ExprKind::Bool(false),
                    _ => ExprKind::Name(name),
                }
            }
            Tok::Sym("(") => {
                self.bump();
                let inner = self.expr()?;
                self.expect_sym(")")?;
                return Ok(inner);
            }
            _ => return Err(self.unexpected("an expression")),
        };
        Ok(Expr { pos, kind })
    }
}

fn binop(sym: &str) -> Option<(BinOp, u8)> {
    Some(match sym {
        "||" => (BinOp::Or, 1),
        "&&" => (BinOp::And, 2),
        "==" => (BinOp::Eq, 3),
        "!=" => (BinOp::Ne, 3),
        "<" => (BinOp::Lt, 3),
        "<=" => (BinOp::Le, 3),
        ">" => (BinOp::Gt, 3),
        ">=" => (BinOp::Ge, 3),
        "+" => (BinOp::Add, 4),
        "-" => (BinOp::Sub, 4),
        "*" => (BinOp::Mul, 5),
        "/" => (BinOp::Div, 5),
        "%" => (BinOp::Rem, 5),
        _ => return None,
    })
}
