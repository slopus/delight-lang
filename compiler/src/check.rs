//! Names, types, design tokens and ids. Everything the emitter relies on is checked
//! here, so the generated Rust always compiles.

use std::collections::{HashMap, HashSet};

use crate::Error;
use crate::ast::*;
use crate::lexer::Pos;

pub const FONTS: [&str; 4] = ["title", "headline", "body", "caption"];
pub const COLORS: [&str; 10] = [
    "primary",
    "secondary",
    "accent",
    "blue",
    "red",
    "green",
    "yellow",
    "purple",
    "teal",
    "surface",
];
pub const ALIGNS: [&str; 4] = ["start", "center", "end", "stretch"];
pub const JUSTIFIES: [&str; 4] = ["start", "center", "end", "between"];

/// State is tracked in one 64-bit mask.
pub const MAX_STATES: usize = 64;

const RUST_KEYWORDS: [&str; 39] = [
    "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum", "extern",
    "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub",
    "ref", "return", "self", "Self", "static", "struct", "super", "trait", "true", "type",
    "unsafe", "use", "where", "while", "gen",
];
const RESERVED_APP_NAMES: [&str; 12] = [
    "State", "App", "Element", "Kind", "Prop", "Source", "Template", "Value", "Ui", "Stats", "Op",
    "Session",
];
const CONTAINERS: [&str; 2] = ["column", "row"];

fn is_token(name: &str) -> bool {
    [&FONTS[..], &COLORS, &ALIGNS, &JUSTIFIES]
        .iter()
        .any(|set| set.contains(&name))
}

/// The app's state slots, in declaration order (slot `i` is bit `i` of a mask), and
/// its functions.
pub struct Env {
    pub states: Vec<(String, Type)>,
    index: HashMap<String, usize>,
    fns: HashSet<String>,
}

impl Env {
    pub fn slot(&self, name: &str) -> Option<(usize, Type)> {
        self.index.get(name).map(|&i| (i, self.states[i].1))
    }

    /// The mask of the state an expression reads.
    pub fn deps(&self, e: &Expr) -> u64 {
        match &e.kind {
            ExprKind::Name(name) => self.slot(name).map_or(0, |(i, _)| 1 << i),
            ExprKind::Str(pieces) => pieces.iter().fold(0, |m, p| match p {
                Piece::Expr(e) => m | self.deps(e),
                Piece::Lit(_) => m,
            }),
            ExprKind::Unary(_, a) => self.deps(a),
            ExprKind::Binary(_, a, b) => self.deps(a) | self.deps(b),
            ExprKind::Ternary(a, b, c) => self.deps(a) | self.deps(b) | self.deps(c),
            _ => 0,
        }
    }

    pub fn infer(&self, e: &Expr) -> Result<Type, Error> {
        let err = |msg: String| Err(Error::new(e.pos, msg));
        Ok(match &e.kind {
            ExprKind::Int(_) => Type::Int,
            ExprKind::Float(_) => Type::Float,
            ExprKind::Bool(_) => Type::Bool,
            ExprKind::Str(pieces) => {
                for piece in pieces {
                    if let Piece::Expr(inner) = piece
                        && self.infer(inner)? == Type::Token
                    {
                        return err("a token can't be shown as text".into());
                    }
                }
                Type::String
            }
            ExprKind::Name(name) => match self.slot(name) {
                Some((_, ty)) => ty,
                None if is_token(name) => Type::Token,
                None => return err(format!("unknown name `{name}`")),
            },
            ExprKind::Unary(op, a) => {
                let ty = self.infer(a)?;
                match (op, ty) {
                    (UnOp::Neg, Type::Int | Type::Float) | (UnOp::Not, Type::Bool) => ty,
                    (UnOp::Neg, _) => return err(format!("can't negate {}", ty.name())),
                    (UnOp::Not, _) => return err(format!("`!` needs a Bool, found {}", ty.name())),
                }
            }
            ExprKind::Binary(op, a, b) => {
                let (l, r) = (self.infer(a)?, self.infer(b)?);
                let mismatch = || {
                    Err(Error::new(
                        e.pos,
                        format!("`{}` can't take {} and {}", op.symbol(), l.name(), r.name()),
                    ))
                };
                if l != r {
                    return mismatch();
                }
                match op {
                    BinOp::Add if l == Type::String => Type::String,
                    BinOp::Add | BinOp::Sub | BinOp::Mul | BinOp::Div | BinOp::Rem => {
                        if !matches!(l, Type::Int | Type::Float) {
                            return mismatch();
                        }
                        l
                    }
                    BinOp::Eq | BinOp::Ne => Type::Bool,
                    BinOp::Lt | BinOp::Le | BinOp::Gt | BinOp::Ge => {
                        if !matches!(l, Type::Int | Type::Float | Type::String) {
                            return mismatch();
                        }
                        Type::Bool
                    }
                    BinOp::And | BinOp::Or => {
                        if l != Type::Bool {
                            return mismatch();
                        }
                        Type::Bool
                    }
                }
            }
            ExprKind::Ternary(c, a, b) => {
                expect_type(self.infer(c)?, Type::Bool, c.pos)?;
                let (l, r) = (self.infer(a)?, self.infer(b)?);
                if l != r {
                    return err(format!("the branches are {} and {}", l.name(), r.name()));
                }
                l
            }
        })
    }
}

fn expect_type(found: Type, wanted: Type, pos: Pos) -> Result<(), Error> {
    if found == wanted {
        Ok(())
    } else {
        Err(Error::new(
            pos,
            format!("expected {}, found {}", wanted.name(), found.name()),
        ))
    }
}

pub fn check(file: &File) -> Result<Env, Error> {
    let (app_name, app_pos) = file
        .app
        .as_ref()
        .ok_or_else(|| Error::new(Pos::default(), "no `app` line in this file"))?;
    if RESERVED_APP_NAMES.contains(&app_name.as_str()) || RUST_KEYWORDS.contains(&app_name.as_str())
    {
        return Err(Error::new(
            *app_pos,
            format!("`{app_name}` is reserved; name the app something else"),
        ));
    }
    let mut env = Env {
        states: Vec::new(),
        index: HashMap::new(),
        fns: HashSet::new(),
    };
    for state in &file.states {
        let name = state.name.as_str();
        if RUST_KEYWORDS.contains(&name) || is_token(name) {
            return Err(Error::new(state.pos, format!("`{name}` is reserved")));
        }
        if env.index.contains_key(name) {
            return Err(Error::new(state.pos, format!("`{name}` is declared twice")));
        }
        if env.states.len() == MAX_STATES {
            return Err(Error::new(
                state.pos,
                format!("an app holds at most {MAX_STATES} states"),
            ));
        }
        let ty = env.infer(&state.init)?;
        if env.deps(&state.init) != 0 {
            return Err(Error::new(state.init.pos, "a state starts from a constant"));
        }
        if ty == Type::Token {
            return Err(Error::new(state.init.pos, "a state can't hold a token yet"));
        }
        if let Some(declared) = state.ty {
            expect_type(ty, declared, state.init.pos)?;
        }
        env.index.insert(state.name.clone(), env.states.len());
        env.states.push((state.name.clone(), ty));
    }
    for f in &file.fns {
        if RUST_KEYWORDS.contains(&f.name.as_str()) || env.index.contains_key(&f.name) {
            return Err(Error::new(
                f.pos,
                format!("`{}` is reserved or already a state", f.name),
            ));
        }
        if !env.fns.insert(f.name.clone()) {
            return Err(Error::new(
                f.pos,
                format!("`fn {}` is declared twice", f.name),
            ));
        }
    }
    for f in &file.fns {
        for stmt in &f.body {
            check_stmt(&env, stmt, None)?;
        }
    }
    let (view_pos, views) = file
        .view
        .as_ref()
        .ok_or_else(|| Error::new(*app_pos, "the app has no `view`"))?;
    if views.len() != 1 {
        return Err(Error::new(*view_pos, "a view has exactly one root element"));
    }
    let mut facts = ViewFacts::default();
    for view in views {
        check_view(&env, view, &mut facts)?;
    }
    for test in &file.tests {
        for stmt in &test.body {
            check_stmt(&env, stmt, Some(&facts))?;
        }
    }
    Ok(env)
}

/// What tests may refer to: element ids and constant button labels.
#[derive(Default)]
struct ViewFacts {
    ids: HashSet<String>,
    labels: HashSet<String>,
    dynamic_labels: bool,
}

fn check_view(env: &Env, view: &View, facts: &mut ViewFacts) -> Result<(), Error> {
    let e = match view {
        View::If {
            cond,
            then,
            otherwise,
            ..
        } => {
            expect_type(env.infer(cond)?, Type::Bool, cond.pos)?;
            for v in then.iter().chain(otherwise) {
                check_view(env, v, facts)?;
            }
            return Ok(());
        }
        View::Element(e) => e,
    };
    let name = e.name.as_str();
    let container = CONTAINERS.contains(&name);
    match (name, &e.content) {
        ("column" | "row" | "spacer", Some(content)) => {
            return Err(Error::new(content.pos, format!("`{name}` has no content")));
        }
        ("column" | "row" | "spacer", None) => {}
        ("text" | "button", None) => {
            return Err(Error::new(
                e.pos,
                format!("`{name}` needs its text, as in `{name} \"Hi\"`"),
            ));
        }
        ("text", Some(content)) => {
            if env.infer(content)? == Type::Token {
                return Err(Error::new(content.pos, "a token can't be shown as text"));
            }
        }
        ("button", Some(content)) => {
            expect_type(env.infer(content)?, Type::String, content.pos)?;
            match const_string(content) {
                Some(label) => {
                    facts.labels.insert(label);
                }
                None => facts.dynamic_labels = true,
            }
        }
        _ => return Err(Error::new(e.pos, format!("unknown element `{name}`"))),
    }
    match (name, &e.handler) {
        ("button", None) => {
            return Err(Error::new(e.pos, "a `button` needs `->` and what it does"));
        }
        ("button", Some(stmts)) => {
            for stmt in stmts {
                check_stmt(env, stmt, None)?;
            }
        }
        (_, Some(_)) => return Err(Error::new(e.pos, format!("`{name}` takes no `->` handler"))),
        _ => {}
    }
    if !container && !e.children.is_empty() {
        return Err(Error::new(e.pos, format!("`{name}` has no children")));
    }
    let mut seen = HashSet::new();
    for p in &e.props {
        if !seen.insert(p.name.as_str()) {
            return Err(Error::new(p.pos, format!("`{}` is set twice", p.name)));
        }
        let value = match &p.value {
            PropValue::Id(id) => {
                if !facts.ids.insert(id.clone()) {
                    return Err(Error::new(p.pos, format!("id `{id}` is used twice")));
                }
                continue;
            }
            PropValue::Expr(value) => value,
        };
        let ty = env.infer(value)?;
        let text_like = matches!(name, "text" | "button");
        match p.name.as_str() {
            "gap" if container => expect_type(ty, Type::Int, value.pos)?,
            "padding" | "radius" | "flex" => expect_type(ty, Type::Int, value.pos)?,
            "align" if container => tokens_in(value, &ALIGNS, "alignment", ty)?,
            "justify" if container => tokens_in(value, &JUSTIFIES, "justification", ty)?,
            "font" if text_like => tokens_in(value, &FONTS, "font", ty)?,
            "color" if text_like => tokens_in(value, &COLORS, "colour", ty)?,
            "background" => tokens_in(value, &COLORS, "colour", ty)?,
            other => return Err(Error::new(p.pos, format!("`{name}` has no `{other}`"))),
        }
    }
    for child in &e.children {
        check_view(env, child, facts)?;
    }
    Ok(())
}

pub fn const_string(e: &Expr) -> Option<String> {
    match &e.kind {
        ExprKind::Str(pieces) => match pieces.as_slice() {
            [Piece::Lit(text)] => Some(text.clone()),
            _ => None,
        },
        _ => None,
    }
}

/// Checks that a token expression only ever produces tokens from `allowed`.
fn tokens_in(e: &Expr, allowed: &[&str], what: &str, ty: Type) -> Result<(), Error> {
    if ty != Type::Token {
        return Err(Error::new(
            e.pos,
            format!("expected a {what} such as `{}`", allowed[0]),
        ));
    }
    match &e.kind {
        ExprKind::Name(name) if !allowed.contains(&name.as_str()) => Err(Error::new(
            e.pos,
            format!(
                "`{name}` is not a {what}; use one of {}",
                allowed.join(", ")
            ),
        )),
        ExprKind::Ternary(_, a, b) => {
            tokens_in(a, allowed, what, ty)?;
            tokens_in(b, allowed, what, ty)
        }
        _ => Ok(()),
    }
}

/// Checks a handler or `fn` statement, or a test statement when `views` is set.
fn check_stmt(env: &Env, stmt: &Stmt, views: Option<&ViewFacts>) -> Result<(), Error> {
    let test_only = |pos: Pos, what: &str| -> Result<&ViewFacts, Error> {
        views.ok_or_else(|| Error::new(pos, format!("`{what}` can only be used in a test")))
    };
    match stmt {
        Stmt::Assign {
            pos,
            target,
            op,
            value,
        } => {
            let (_, ty) = env
                .slot(target)
                .ok_or_else(|| Error::new(*pos, format!("`{target}` is not a state")))?;
            expect_type(env.infer(value)?, ty, value.pos)?;
            let ok = match op {
                None => true,
                Some(BinOp::Add) => matches!(ty, Type::Int | Type::Float | Type::String),
                Some(_) => matches!(ty, Type::Int | Type::Float),
            };
            if !ok {
                let symbol = op.map(BinOp::symbol).unwrap_or("");
                return Err(Error::new(
                    *pos,
                    format!("`{symbol}=` can't change a {}", ty.name()),
                ));
            }
            Ok(())
        }
        Stmt::Call { pos, name } => {
            if env.fns.contains(name) {
                Ok(())
            } else {
                Err(Error::new(*pos, format!("unknown function `{name}`")))
            }
        }
        Stmt::Tap { pos, target } => {
            let views = test_only(*pos, "tap")?;
            let known = views.ids.contains(target) || views.labels.contains(target);
            if !known && !views.dynamic_labels {
                return Err(Error::new(
                    *pos,
                    format!("no button has id or label \"{target}\""),
                ));
            }
            Ok(())
        }
        Stmt::Expect { pos, cond } => {
            test_only(*pos, "expect")?;
            expect_type(env.infer(cond)?, Type::Bool, cond.pos)
        }
        Stmt::ExpectText { pos, text } => {
            test_only(*pos, "expect_text")?;
            expect_type(env.infer(text)?, Type::String, text.pos)
        }
    }
}
