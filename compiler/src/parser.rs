use crate::Error;
use crate::ast::*;
use crate::lexer::{Pos, StrPart, Tok, Token};

pub fn parse(tokens: Vec<Token>) -> Result<File, Error> {
    let mut p = Parser { tokens, at: 0 };
    let mut file = File {
        app: None,
        types: Vec::new(),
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
        } else if p.eat_word("type") {
            let name = p.ident("a type name")?;
            p.end_line()?;
            let fields = p.block(Parser::field_decl)?;
            file.types.push(TypeDecl { name, pos, fields });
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
            let params = if p.eat_sym("(") {
                p.params()?
            } else {
                Vec::new()
            };
            let body = if p.eat_sym(":") {
                let ret = p.ty()?;
                p.expect_sym("=")?;
                let value = p.expr()?;
                p.end_line()?;
                FnBody::Expr { ret, value }
            } else if p.eat_sym("->") {
                FnBody::Stmts(p.handler_body()?)
            } else {
                return Err(p.unexpected("`->` and statements, or `: Type =` and a value"));
            };
            file.fns.push(Fn {
                name,
                pos,
                params,
                body,
            });
        } else if p.eat_word("test") {
            let name = p.plain_string("a test name")?;
            p.end_line()?;
            let body = p.block(Parser::stmt)?;
            file.tests.push(Test { name, pos, body });
        } else if p.peek() == &Tok::Eof {
            return Ok(file);
        } else {
            return Err(p.unexpected("`app`, `type`, `state`, `view`, `fn` or `test`"));
        }
    }
}

pub const ELEMENTS: [&str; 9] = [
    "column", "row", "stack", "list", "text", "button", "image", "field", "spacer",
];

/// Commands that only tests use.
const COMMANDS: [&str; 6] = ["tap", "enter", "submit", "move", "expect", "expect_text"];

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
        if self.eat_sym("[") {
            let item = self.ty()?;
            self.expect_sym("]")?;
            return Ok(Type::List(Box::new(item)));
        }
        Ok(match self.ident("a type")?.as_str() {
            "Int" => Type::Int,
            "Float" => Type::Float,
            "Bool" => Type::Bool,
            "String" => Type::String,
            other => Type::Record(other.to_string()),
        })
    }

    /// `name: Type` or `name: Type = default`, on its own line.
    fn field_decl(&mut self) -> Result<FieldDecl, Error> {
        let pos = self.pos();
        let name = self.ident("a field name")?;
        self.expect_sym(":")?;
        let ty = self.ty()?;
        let default = if self.eat_sym("=") {
            Some(self.expr()?)
        } else {
            None
        };
        self.end_line()?;
        Ok(FieldDecl {
            name,
            pos,
            ty,
            default,
        })
    }

    /// `name: Type, …)` after the `(`.
    fn params(&mut self) -> Result<Vec<Param>, Error> {
        let mut params = Vec::new();
        while !self.eat_sym(")") {
            if !params.is_empty() {
                self.expect_sym(",")?;
            }
            let pos = self.pos();
            let name = self.ident("a parameter name")?;
            self.expect_sym(":")?;
            let ty = self.ty()?;
            params.push(Param { name, pos, ty });
        }
        Ok(params)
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
        if self.eat_word("for") {
            let var = self.ident("a name for each item")?;
            let index = if self.eat_sym(",") {
                Some(self.ident("a name for the index")?)
            } else {
                None
            };
            if !self.eat_word("in") {
                return Err(self.unexpected("`in`"));
            }
            let list = self.expr()?;
            let key = if self.eat_sym(",") {
                let key_pos = self.pos();
                if !self.eat_word("key") || !self.eat_sym(":") {
                    return Err(Error::new(key_pos, "a `for` takes only `key:`"));
                }
                Some(self.expr()?)
            } else {
                None
            };
            self.end_line()?;
            let body = self.block(Parser::view)?;
            return Ok(View::For(ForView {
                pos,
                var,
                index,
                list,
                key,
                body,
            }));
        }
        let name = self.ident("a view")?;
        if matches!(
            self.peek(),
            Tok::Sym("=" | "+=" | "-=" | "*=" | "/=" | "." | "[")
        ) {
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
        let pos = self.pos();
        if self.eat_word("if") {
            let cond = self.expr()?;
            self.end_line()?;
            let then = self.block(Parser::stmt)?;
            let otherwise = if self.eat_word("else") {
                if matches!(self.peek(), Tok::Ident(w) if w == "if") {
                    vec![self.stmt()?]
                } else {
                    self.end_line()?;
                    self.block(Parser::stmt)?
                }
            } else {
                Vec::new()
            };
            return Ok(Stmt::If {
                pos,
                cond,
                then,
                otherwise,
            });
        }
        let stmt = self.simple_stmt()?;
        self.end_line()?;
        Ok(stmt)
    }

    fn simple_stmt(&mut self) -> Result<Stmt, Error> {
        let pos = self.pos();
        let word = match self.peek() {
            Tok::Ident(word) => word.clone(),
            _ => return Err(self.unexpected("a statement")),
        };
        let plain_word = !matches!(
            self.peek_at(1),
            Tok::Sym("=" | "+=" | "-=" | "*=" | "/=" | "(" | "." | "[" | ";")
                | Tok::Newline
                | Tok::Eof
        );
        if plain_word && COMMANDS.contains(&word.as_str()) {
            self.bump();
            return Ok(match word.as_str() {
                "tap" => Stmt::Tap {
                    pos,
                    target: self.plain_string("an element's id or text")?,
                },
                "enter" => {
                    let target = self.plain_string("a field's id or placeholder")?;
                    self.expect_sym(",")?;
                    Stmt::Enter {
                        pos,
                        target,
                        text: self.expr()?,
                    }
                }
                "submit" => Stmt::Submit {
                    pos,
                    target: self.plain_string("a field's id or placeholder")?,
                },
                "move" => {
                    let target = self.plain_string("a list's id")?;
                    self.expect_sym(",")?;
                    let from = self.expr()?;
                    self.expect_sym(",")?;
                    Stmt::Move {
                        pos,
                        target,
                        from,
                        to: self.expr()?,
                    }
                }
                "expect" => Stmt::Expect {
                    pos,
                    cond: self.expr()?,
                },
                _ => Stmt::ExpectText {
                    pos,
                    text: self.expr()?,
                },
            });
        }
        if plain_word && ELEMENTS.contains(&word.as_str()) {
            return Err(Error::new(
                pos,
                format!("`{word}` is an element; elements go in the `view`"),
            ));
        }
        let target = self.postfix()?;
        let op = match self.peek() {
            Tok::Sym("=") => None,
            Tok::Sym("+=") => Some(BinOp::Add),
            Tok::Sym("-=") => Some(BinOp::Sub),
            Tok::Sym("*=") => Some(BinOp::Mul),
            Tok::Sym("/=") => Some(BinOp::Div),
            _ => {
                if !self.at_line_end() && !self.at_sym(";") {
                    return Err(
                        self.unexpected("`=`, `+=`, `-=`, `*=`, `/=` or the end of the statement")
                    );
                }
                return match target.kind {
                    ExprKind::Name(name) => Ok(Stmt::Call {
                        pos,
                        name,
                        args: Vec::new(),
                    }),
                    ExprKind::Call(name, args) if args.iter().all(|a| a.name.is_none()) => {
                        Ok(Stmt::Call {
                            pos,
                            name,
                            args: args.into_iter().map(|a| a.value).collect(),
                        })
                    }
                    _ => Err(Error::new(
                        pos,
                        "a statement assigns, as in `x = 1`, or calls a `fn`",
                    )),
                };
            }
        };
        self.bump();
        let value = self.expr()?;
        Ok(Stmt::Assign {
            pos,
            target,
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
            return self.postfix();
        };
        Ok(Expr {
            pos,
            kind: ExprKind::Unary(op, Box::new(self.unary()?)),
        })
    }

    /// A primary expression followed by any `.field`, `.method(…)` and `[index]`.
    fn postfix(&mut self) -> Result<Expr, Error> {
        let mut e = self.primary()?;
        loop {
            let pos = self.pos();
            if self.eat_sym(".") {
                let name = self.ident("a field or list operation")?;
                e = if self.eat_sym("(") {
                    let args = self.args()?;
                    Expr {
                        pos,
                        kind: ExprKind::Method(Box::new(e), name, args),
                    }
                } else {
                    Expr {
                        pos,
                        kind: ExprKind::Field(Box::new(e), name),
                    }
                };
            } else if self.eat_sym("[") {
                let index = self.expr()?;
                self.expect_sym("]")?;
                e = Expr {
                    pos,
                    kind: ExprKind::Index(Box::new(e), Box::new(index)),
                };
            } else {
                return Ok(e);
            }
        }
    }

    /// Arguments after the `(`, up to and including the `)`.
    fn args(&mut self) -> Result<Vec<Arg>, Error> {
        let mut args = Vec::new();
        while !self.eat_sym(")") {
            if !args.is_empty() {
                self.expect_sym(",")?;
            }
            let name = if self.at_property() {
                let name = self.ident("an argument name")?;
                self.bump();
                Some(name)
            } else {
                None
            };
            args.push(Arg {
                name,
                value: self.expr()?,
            });
        }
        Ok(args)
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
                    _ if self.eat_sym("(") => ExprKind::Call(name, self.args()?),
                    _ => ExprKind::Name(name),
                }
            }
            Tok::Sym("[") => {
                self.bump();
                if self.eat_sym("]") {
                    ExprKind::List(Vec::new())
                } else {
                    let first = self.expr()?;
                    if self.eat_word("for") {
                        let var = self.ident("a name for each item")?;
                        if !self.eat_word("in") {
                            return Err(self.unexpected("`in`"));
                        }
                        let list = self.expr()?;
                        self.expect_sym("]")?;
                        ExprKind::Comprehension {
                            body: Box::new(first),
                            var,
                            list: Box::new(list),
                        }
                    } else {
                        let mut items = vec![first];
                        while self.eat_sym(",") {
                            if self.at_sym("]") {
                                break;
                            }
                            items.push(self.expr()?);
                        }
                        self.expect_sym("]")?;
                        ExprKind::List(items)
                    }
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
