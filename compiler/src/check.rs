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
pub const FITS: [&str; 2] = ["fill", "fit"];
pub const ANIMATIONS: [&str; 4] = ["none", "spring", "quick", "gentle"];

/// State is tracked in one 64-bit mask; the top bits stand for the item and the
/// index of a `for` row, a pair for each depth of nesting
/// (`delight_runtime::item_bit` and `index_bit`).
pub const MAX_LOOPS: usize = 4;
pub const MAX_STATES: usize = 64 - 2 * MAX_LOOPS;

pub const fn item_bit(depth: usize) -> u64 {
    1 << (MAX_STATES + 2 * depth)
}

pub const fn index_bit(depth: usize) -> u64 {
    1 << (MAX_STATES + 2 * depth + 1)
}

/// The item bits of every depth.
const ITEMS: u64 = 0x5555_5555_5555_5555 & !((1 << MAX_STATES) - 1);

const RUST_KEYWORDS: [&str; 39] = [
    "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum", "extern",
    "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub",
    "ref", "return", "self", "Self", "static", "struct", "super", "trait", "true", "type",
    "unsafe", "use", "where", "while", "gen",
];
const RESERVED_APP_NAMES: [&str; 14] = [
    "State", "App", "Element", "Kind", "Prop", "Source", "Template", "Value", "Ui", "Stats", "Op",
    "Session", "List", "For",
];
/// Words a name can't be: they mean something in a statement or expression.
const RESERVED_WORDS: [&str; 10] = [
    "tap",
    "enter",
    "submit",
    "expect",
    "expect_text",
    "range",
    "key",
    "true",
    "false",
    "else",
];
const CONTAINERS: [&str; 4] = ["column", "row", "stack", "list"];

fn is_token(name: &str) -> bool {
    [&FONTS[..], &COLORS, &ALIGNS, &JUSTIFIES, &FITS, &ANIMATIONS]
        .iter()
        .any(|set| set.contains(&name))
}

/// A field of a record: its name, type, and whether it has a default.
pub type FieldInfo = (String, Type, bool);

pub struct FnSig {
    pub params: Vec<(String, Type)>,
    /// The result of a pure `fn`; `None` for one with statements.
    pub ret: Option<Type>,
    /// Whether it changes state, itself or through the `fn`s it calls.
    pub writes: bool,
}

/// The app's state slots, in declaration order (slot `i` is bit `i` of a mask),
/// its records and its functions.
pub struct Env {
    pub states: Vec<(String, Type)>,
    index: HashMap<String, usize>,
    pub records: HashMap<String, Vec<FieldInfo>>,
    pub fns: HashMap<String, FnSig>,
}

impl Env {
    pub fn slot(&self, name: &str) -> Option<(usize, &Type)> {
        self.index.get(name).map(|&i| (i, &self.states[i].1))
    }

    pub fn field(&self, record: &str, field: &str) -> Option<&FieldInfo> {
        self.records.get(record)?.iter().find(|f| f.0 == field)
    }
}

/// What a local name stands for.
#[derive(Clone)]
pub enum Local<'a> {
    /// A `fn` parameter: an owned value.
    Param(Type),
    /// The item of the `for` at `depth`, a place in `list`.
    Item {
        ty: Type,
        depth: usize,
        list: &'a Expr,
    },
    /// The index of the row of the `for` at `depth`.
    Index { depth: usize },
    /// The item of a `[… for x in list]`, borrowed.
    Each(Type),
}

/// The names an expression can see.
#[derive(Clone)]
pub struct Scope<'a> {
    pub env: &'a Env,
    pub locals: Vec<(String, Local<'a>)>,
    /// Whether state can be read: not in pure `fn`s, defaults or state starts.
    pub state: bool,
    /// How many `for`s enclose this point of the view.
    pub loops: usize,
}

impl<'a> Scope<'a> {
    pub fn new(env: &'a Env, state: bool) -> Self {
        Scope {
            env,
            locals: Vec::new(),
            state,
            loops: 0,
        }
    }

    pub fn local(&self, name: &str) -> Option<&Local<'a>> {
        self.locals
            .iter()
            .rev()
            .find(|(n, _)| n == name)
            .map(|(_, l)| l)
    }

    pub fn with(&self, name: &str, local: Local<'a>) -> Scope<'a> {
        let mut inner = self.clone();
        inner.locals.push((name.to_string(), local));
        inner
    }

    /// Checks that `name` can be a new local here.
    fn fresh(&self, name: &str, pos: Pos) -> Result<(), Error> {
        reserved(name, pos)?;
        if self.env.index.contains_key(name) {
            return Err(Error::new(pos, format!("`{name}` is already a state")));
        }
        if self.local(name).is_some() {
            return Err(Error::new(pos, format!("`{name}` is already defined here")));
        }
        Ok(())
    }

    /// The mask of the state an expression reads, with the item bit of each `for`
    /// whose item it reads and the index bit of each row index.
    pub fn deps(&self, e: &Expr) -> u64 {
        match &e.kind {
            ExprKind::Name(name) => match self.local(name) {
                Some(Local::Item { depth, .. }) => item_bit(*depth),
                Some(Local::Index { depth }) => index_bit(*depth),
                Some(_) => 0,
                None => self.env.slot(name).map_or(0, |(i, _)| 1 << i),
            },
            ExprKind::Str(pieces) => pieces.iter().fold(0, |m, p| match p {
                Piece::Expr(e) => m | self.deps(e),
                Piece::Lit(_) => m,
            }),
            ExprKind::Unary(_, a) | ExprKind::Field(a, _) => self.deps(a),
            ExprKind::Binary(_, a, b) | ExprKind::Index(a, b) => self.deps(a) | self.deps(b),
            ExprKind::Ternary(a, b, c) => self.deps(a) | self.deps(b) | self.deps(c),
            ExprKind::List(items) => items.iter().fold(0, |m, e| m | self.deps(e)),
            ExprKind::Comprehension { body, var, list } => {
                self.deps(list) | self.with(var, Local::Each(Type::Int)).deps(body)
            }
            ExprKind::Call(_, args) => args.iter().fold(0, |m, a| m | self.deps(&a.value)),
            ExprKind::Method(recv, _, args) => args
                .iter()
                .fold(self.deps(recv), |m, a| m | self.deps(&a.value)),
            ExprKind::Int(_) | ExprKind::Float(_) | ExprKind::Bool(_) => 0,
        }
    }

    pub fn infer(&self, e: &Expr) -> Result<Type, Error> {
        self.infer_as(e, None)
    }

    /// The type of `e`, where `expected` (when known) types an empty `[]`.
    pub fn infer_as(&self, e: &Expr, expected: Option<&Type>) -> Result<Type, Error> {
        let err = |msg: String| Err(Error::new(e.pos, msg));
        Ok(match &e.kind {
            ExprKind::Int(_) => Type::Int,
            ExprKind::Float(_) => Type::Float,
            ExprKind::Bool(_) => Type::Bool,
            ExprKind::Str(pieces) => {
                for piece in pieces {
                    if let Piece::Expr(inner) = piece {
                        let ty = self.infer(inner)?;
                        if !ty.is_showable() {
                            return Err(Error::new(
                                inner.pos,
                                format!("a {} can't be shown as text", ty.name()),
                            ));
                        }
                    }
                }
                Type::String
            }
            ExprKind::Name(name) => match self.local(name) {
                Some(Local::Param(ty) | Local::Each(ty) | Local::Item { ty, .. }) => ty.clone(),
                Some(Local::Index { .. }) => Type::Int,
                None => match self.env.slot(name) {
                    Some(_) if !self.state => {
                        return err(format!(
                            "`{name}` is a state; this can't read state, so pass it in"
                        ));
                    }
                    Some((_, ty)) => ty.clone(),
                    None if is_token(name) => Type::Token,
                    None if self.env.fns.contains_key(name) => {
                        return err(format!("call `{name}` with `( )` to use its result"));
                    }
                    None => return err(format!("unknown name `{name}`")),
                },
            },
            ExprKind::Unary(op, a) => {
                let ty = self.infer(a)?;
                match (op, &ty) {
                    (UnOp::Neg, Type::Int | Type::Float) | (UnOp::Not, Type::Bool) => ty,
                    (UnOp::Neg, _) => return err(format!("can't negate {}", ty.name())),
                    (UnOp::Not, _) => return err(format!("`!` needs a Bool, found {}", ty.name())),
                }
            }
            ExprKind::Binary(op, a, b) => {
                let l = self.infer(a)?;
                let r = self.infer_as(b, Some(&l))?;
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
                    BinOp::Eq | BinOp::Ne => {
                        if l == Type::Token {
                            return mismatch();
                        }
                        Type::Bool
                    }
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
                expect_type(&self.infer(c)?, &Type::Bool, c.pos)?;
                let l = self.infer_as(a, expected)?;
                let r = self.infer_as(b, Some(&l))?;
                if l != r {
                    return err(format!("the branches are {} and {}", l.name(), r.name()));
                }
                l
            }
            ExprKind::List(items) => {
                let wanted = match expected {
                    Some(Type::List(item)) => Some(&**item),
                    _ => None,
                };
                let Some(first) = items.first() else {
                    return match expected {
                        Some(ty @ Type::List(_)) => Ok(ty.clone()),
                        _ => err(
                            "an empty list needs a type, as in `state items: [Todo] = []`".into(),
                        ),
                    };
                };
                let item = self.infer_as(first, wanted)?;
                if item == Type::Token {
                    return err("a list can't hold tokens".into());
                }
                for other in &items[1..] {
                    expect_type(&self.infer_as(other, Some(&item))?, &item, other.pos)?;
                }
                Type::List(Box::new(item))
            }
            ExprKind::Comprehension { body, var, list } => {
                let item = self.list_item(list)?;
                self.fresh(var, e.pos)?;
                let inner = self.with(var, Local::Each(item));
                let wanted = match expected {
                    Some(Type::List(item)) => Some(&**item),
                    _ => None,
                };
                let ty = inner.infer_as(body, wanted)?;
                if ty == Type::Token {
                    return err("a list can't hold tokens".into());
                }
                Type::List(Box::new(ty))
            }
            ExprKind::Field(recv, field) => match self.infer(recv)? {
                Type::Record(record) => match self.env.field(&record, field) {
                    Some((_, ty, _)) => ty.clone(),
                    None => return err(format!("`{record}` has no field `{field}`")),
                },
                Type::List(_) if field == "count" => Type::Int,
                Type::List(_) => {
                    return err(format!(
                        "lists have `count` and operations such as `add(x)`, not `{field}`"
                    ));
                }
                other => return err(format!("a {} has no field `{field}`", other.name())),
            },
            ExprKind::Index(list, index) => {
                let item = self.list_item(list)?;
                expect_type(&self.infer(index)?, &Type::Int, index.pos)?;
                item
            }
            ExprKind::Call(name, args) => self.call(e.pos, name, args)?,
            ExprKind::Method(recv, name, args) => self.method(e.pos, recv, name, args)?,
        })
    }

    /// The item type of an expression that must be a list.
    fn list_item(&self, list: &Expr) -> Result<Type, Error> {
        match self.infer(list)? {
            Type::List(item) => Ok(*item),
            other => Err(Error::new(
                list.pos,
                format!("expected a list, found {}", other.name()),
            )),
        }
    }

    fn call(&self, pos: Pos, name: &str, args: &[Arg]) -> Result<Type, Error> {
        if let Some(fields) = self.env.records.get(name) {
            let mut given = HashSet::new();
            for arg in args {
                let Some(field) = &arg.name else {
                    return Err(Error::new(
                        arg.value.pos,
                        format!("name each field, as in `{name}({}: …)`", fields[0].0),
                    ));
                };
                let Some((_, ty, _)) = fields.iter().find(|f| f.0 == *field) else {
                    return Err(Error::new(
                        arg.value.pos,
                        format!("`{name}` has no field `{field}`"),
                    ));
                };
                if !given.insert(field.as_str()) {
                    return Err(Error::new(
                        arg.value.pos,
                        format!("`{field}` is given twice"),
                    ));
                }
                expect_type(&self.infer_as(&arg.value, Some(ty))?, ty, arg.value.pos)?;
            }
            if let Some((missing, _, _)) = fields
                .iter()
                .find(|(f, _, default)| !default && !given.contains(f.as_str()))
            {
                return Err(Error::new(
                    pos,
                    format!("`{name}` needs `{missing}`, which has no default"),
                ));
            }
            return Ok(Type::Record(name.to_string()));
        }
        if name == "range" {
            let params = [
                ("from".to_string(), Type::Int),
                ("to".to_string(), Type::Int),
            ];
            self.args(pos, "range", &params, args)?;
            return Ok(Type::List(Box::new(Type::Int)));
        }
        let Some(sig) = self.env.fns.get(name) else {
            return Err(Error::new(pos, format!("unknown function `{name}`")));
        };
        let Some(ret) = &sig.ret else {
            return Err(Error::new(
                pos,
                format!("`{name}` changes state, so it is a statement, not a value"),
            ));
        };
        self.args(pos, name, &sig.params, args)?;
        Ok(ret.clone())
    }

    /// Checks positional arguments against parameters.
    fn args(
        &self,
        pos: Pos,
        name: &str,
        params: &[(String, Type)],
        args: &[Arg],
    ) -> Result<(), Error> {
        if args.len() != params.len() {
            return Err(Error::new(
                pos,
                format!(
                    "`{name}` takes {} argument{}, found {}",
                    params.len(),
                    if params.len() == 1 { "" } else { "s" },
                    args.len()
                ),
            ));
        }
        for (arg, (_, ty)) in args.iter().zip(params) {
            if arg.name.is_some() {
                return Err(Error::new(
                    arg.value.pos,
                    format!("`{name}` takes its arguments in order, without names"),
                ));
            }
            expect_type(&self.infer_as(&arg.value, Some(ty))?, ty, arg.value.pos)?;
        }
        Ok(())
    }

    fn method(&self, pos: Pos, recv: &Expr, name: &str, args: &[Arg]) -> Result<Type, Error> {
        let list = self.infer(recv)?;
        let Type::List(item) = &list else {
            return Err(Error::new(
                pos,
                format!("a {} has no `{name}`", list.name()),
            ));
        };
        let item = (**item).clone();
        let int = || ("index".to_string(), Type::Int);
        let value = || ("item".to_string(), item.clone());
        match name {
            "add" => self.args(pos, name, &[value()], args)?,
            "insert" => self.args(pos, name, &[int(), value()], args)?,
            "removeAt" => self.args(pos, name, &[int()], args)?,
            "move" => self.args(pos, name, &[int(), int()], args)?,
            "shuffle" => self.args(pos, name, &[("seed".into(), Type::Int)], args)?,
            "sortBy" | "sortByDesc" => {
                let field = self.field_arg(pos, name, &item, args)?;
                let ty = &field.1;
                if !matches!(ty, Type::Int | Type::Float | Type::String | Type::Bool) {
                    return Err(Error::new(pos, format!("can't sort by a {}", ty.name())));
                }
                if args[0].name.is_some() {
                    return Err(Error::new(
                        pos,
                        format!("`{name}` takes a field name, as in `{name}({})`", field.0),
                    ));
                }
            }
            "indexOf" | "count" => {
                let Some(field_name) = args.first().and_then(|a| a.name.as_ref()) else {
                    return Err(Error::new(
                        pos,
                        format!("`{name}` takes a field and a value, as in `{name}(id: 3)`"),
                    ));
                };
                let (_, ty, _) = self.record_field(pos, &item, field_name)?;
                if args.len() != 1 {
                    return Err(Error::new(
                        pos,
                        format!("`{name}` takes one field and value"),
                    ));
                }
                expect_type(
                    &self.infer_as(&args[0].value, Some(&ty))?,
                    &ty,
                    args[0].value.pos,
                )?;
                return Ok(Type::Int);
            }
            _ => {
                return Err(Error::new(
                    pos,
                    format!(
                        "lists have no `{name}`; they have add, insert, removeAt, move, \
                         sortBy, sortByDesc, shuffle, indexOf, count and count(field: value)"
                    ),
                ));
            }
        }
        Ok(list)
    }

    /// The field named by the one argument of `sortBy(likes)`.
    fn field_arg(
        &self,
        pos: Pos,
        method: &str,
        item: &Type,
        args: &[Arg],
    ) -> Result<FieldInfo, Error> {
        match args {
            [Arg { value, .. }] => match &value.kind {
                ExprKind::Name(field) => self.record_field(value.pos, item, field),
                _ => Err(Error::new(
                    value.pos,
                    format!("`{method}` takes a field name, as in `{method}(likes)`"),
                )),
            },
            _ => Err(Error::new(pos, format!("`{method}` takes one field name"))),
        }
    }

    fn record_field(&self, pos: Pos, item: &Type, field: &str) -> Result<FieldInfo, Error> {
        let Type::Record(record) = item else {
            return Err(Error::new(
                pos,
                format!("a list of {} has no fields", item.name()),
            ));
        };
        self.env
            .field(record, field)
            .cloned()
            .ok_or_else(|| Error::new(pos, format!("`{record}` has no field `{field}`")))
    }

    /// The type of a place that can be assigned: a state, a `for` item, or a
    /// field or index of one.
    pub fn place(&self, e: &Expr) -> Result<Type, Error> {
        match &e.kind {
            ExprKind::Name(name) => match self.local(name) {
                Some(Local::Item { .. }) => self.infer(e),
                Some(_) => Err(Error::new(
                    e.pos,
                    format!("`{name}` is a value here; it can't be changed"),
                )),
                None if self.env.slot(name).is_some() => self.infer(e),
                None => Err(Error::new(e.pos, format!("`{name}` is not a state"))),
            },
            ExprKind::Field(recv, _) => {
                if matches!(self.infer(recv)?, Type::List(_)) {
                    return Err(Error::new(e.pos, "a list's `count` can't be changed"));
                }
                self.place(recv)?;
                self.infer(e)
            }
            ExprKind::Index(recv, _) => {
                self.place(recv)?;
                self.infer(e)
            }
            _ => Err(Error::new(
                e.pos,
                "only a state, a `for` item, or a field or index of one can be changed",
            )),
        }
    }

    /// Whether a place is rooted in a state (and not in a `for` item).
    fn root_is_state(&self, e: &Expr) -> bool {
        match &e.kind {
            ExprKind::Name(name) => self.local(name).is_none(),
            ExprKind::Field(recv, _) | ExprKind::Index(recv, _) => self.root_is_state(recv),
            _ => false,
        }
    }
}

fn expect_type(found: &Type, wanted: &Type, pos: Pos) -> Result<(), Error> {
    if found == wanted {
        Ok(())
    } else {
        Err(Error::new(
            pos,
            format!("expected {}, found {}", wanted.name(), found.name()),
        ))
    }
}

fn reserved(name: &str, pos: Pos) -> Result<(), Error> {
    if RUST_KEYWORDS.contains(&name)
        || RESERVED_WORDS.contains(&name)
        || is_token(name)
        || name.starts_with("__")
    {
        return Err(Error::new(pos, format!("`{name}` is reserved")));
    }
    Ok(())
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
        records: HashMap::new(),
        fns: HashMap::new(),
    };

    // Records, then their field types, which may name each other.
    for decl in &file.types {
        reserved(&decl.name, decl.pos)?;
        if matches!(
            decl.name.as_str(),
            "Int" | "Float" | "Bool" | "String" | "Token"
        ) {
            return Err(Error::new(
                decl.pos,
                format!("`{}` is a built-in type", decl.name),
            ));
        }
        if env.records.insert(decl.name.clone(), Vec::new()).is_some() {
            return Err(Error::new(
                decl.pos,
                format!("`type {}` is declared twice", decl.name),
            ));
        }
    }
    for decl in &file.types {
        let mut fields: Vec<FieldInfo> = Vec::new();
        if decl.fields.is_empty() {
            return Err(Error::new(decl.pos, "a type needs at least one field"));
        }
        for field in &decl.fields {
            // Fields are always read after a `.`, so only Rust's words are taken.
            if RUST_KEYWORDS.contains(&field.name.as_str()) || field.name.starts_with("__") {
                return Err(Error::new(
                    field.pos,
                    format!("`{}` is reserved", field.name),
                ));
            }
            if fields.iter().any(|f| f.0 == field.name) {
                return Err(Error::new(
                    field.pos,
                    format!("`{}` is declared twice", field.name),
                ));
            }
            known_type(&env, &field.ty, field.pos)?;
            fields.push((
                field.name.clone(),
                field.ty.clone(),
                field.default.is_some(),
            ));
        }
        env.records.insert(decl.name.clone(), fields);
    }
    for decl in &file.types {
        if contains_itself(
            &env,
            &decl.name,
            &Type::Record(decl.name.clone()),
            &mut Vec::new(),
        ) {
            return Err(Error::new(
                decl.pos,
                format!(
                    "`{}` contains itself; hold it in a list (`[{}]`) instead",
                    decl.name, decl.name
                ),
            ));
        }
    }

    // Function signatures, before any body, so bodies can call any of them.
    for f in &file.fns {
        reserved(&f.name, f.pos)?;
        if env.records.contains_key(&f.name) {
            return Err(Error::new(f.pos, format!("`{}` is already a type", f.name)));
        }
        let mut params = Vec::new();
        for p in &f.params {
            known_type(&env, &p.ty, p.pos)?;
            if params.iter().any(|(n, _)| n == &p.name) {
                return Err(Error::new(p.pos, format!("`{}` is declared twice", p.name)));
            }
            params.push((p.name.clone(), p.ty.clone()));
        }
        let ret = match &f.body {
            FnBody::Expr { ret, .. } => {
                known_type(&env, ret, f.pos)?;
                Some(ret.clone())
            }
            FnBody::Stmts(_) => None,
        };
        let sig = FnSig {
            params,
            ret,
            writes: false,
        };
        if env.fns.insert(f.name.clone(), sig).is_some() {
            return Err(Error::new(
                f.pos,
                format!("`fn {}` is declared twice", f.name),
            ));
        }
    }

    // Field defaults are constants.
    for decl in &file.types {
        for field in &decl.fields {
            if let Some(default) = &field.default {
                let scope = Scope::new(&env, false);
                expect_type(
                    &scope.infer_as(default, Some(&field.ty))?,
                    &field.ty,
                    default.pos,
                )?;
            }
        }
    }

    for state in &file.states {
        let name = state.name.as_str();
        reserved(name, state.pos)?;
        if env.index.contains_key(name) {
            return Err(Error::new(state.pos, format!("`{name}` is declared twice")));
        }
        if env.fns.contains_key(name) || env.records.contains_key(name) {
            return Err(Error::new(
                state.pos,
                format!("`{name}` is already a `fn` or a type"),
            ));
        }
        if env.states.len() == MAX_STATES {
            return Err(Error::new(
                state.pos,
                format!("an app holds at most {MAX_STATES} states"),
            ));
        }
        if let Some(ty) = &state.ty {
            known_type(&env, ty, state.pos)?;
        }
        let scope = Scope::new(&env, true);
        let ty = scope.infer_as(&state.init, state.ty.as_ref())?;
        if scope.deps(&state.init) != 0 {
            return Err(Error::new(state.init.pos, "a state starts from a constant"));
        }
        if ty == Type::Token {
            return Err(Error::new(state.init.pos, "a state can't hold a token yet"));
        }
        if let Some(declared) = &state.ty {
            expect_type(&ty, declared, state.init.pos)?;
        }
        env.index.insert(state.name.clone(), env.states.len());
        env.states.push((state.name.clone(), ty));
    }

    for f in &file.fns {
        let mut scope = Scope::new(&env, matches!(f.body, FnBody::Stmts(_)));
        for p in &f.params {
            scope.fresh(&p.name, p.pos)?;
            scope = scope.with(&p.name, Local::Param(p.ty.clone()));
        }
        match &f.body {
            FnBody::Expr { ret, value } => {
                expect_type(&scope.infer_as(value, Some(ret))?, ret, value.pos)?;
            }
            FnBody::Stmts(body) => {
                for stmt in body {
                    check_stmt(&scope, stmt, None)?;
                }
            }
        }
    }
    infer_writes(file, &mut env);

    let (view_pos, views) = file
        .view
        .as_ref()
        .ok_or_else(|| Error::new(*app_pos, "the app has no `view`"))?;
    if views.len() != 1 || !matches!(views[0], View::Element(_)) {
        return Err(Error::new(*view_pos, "a view has exactly one root element"));
    }
    let mut facts = ViewFacts::default();
    let scope = Scope::new(&env, true);
    for view in views {
        check_view(&scope, view, &mut facts)?;
    }
    for test in &file.tests {
        for stmt in &test.body {
            check_stmt(&scope, stmt, Some(&facts))?;
        }
    }
    Ok(env)
}

/// Records which `fn`s change state, through the `fn`s they call too.
fn infer_writes(file: &File, env: &mut Env) {
    fn direct(stmts: &[Stmt], env: &Env, calls: &mut Vec<String>) -> bool {
        let mut writes = false;
        for stmt in stmts {
            match stmt {
                Stmt::Assign { target, .. } => {
                    writes |= Scope::new(env, true).root_is_state(target);
                }
                Stmt::Call { name, .. } => calls.push(name.clone()),
                Stmt::If {
                    then, otherwise, ..
                } => {
                    writes |= direct(then, env, calls);
                    writes |= direct(otherwise, env, calls);
                }
                _ => {}
            }
        }
        writes
    }
    let mut graph = Vec::new();
    for f in &file.fns {
        if let FnBody::Stmts(body) = &f.body {
            let mut calls = Vec::new();
            let writes = direct(body, env, &mut calls);
            graph.push((f.name.clone(), writes, calls));
        }
    }
    let mut writing: HashSet<String> = graph
        .iter()
        .filter(|(_, w, _)| *w)
        .map(|(n, _, _)| n.clone())
        .collect();
    loop {
        let before = writing.len();
        for (name, _, calls) in &graph {
            if calls.iter().any(|c| writing.contains(c)) {
                writing.insert(name.clone());
            }
        }
        if writing.len() == before {
            break;
        }
    }
    for name in writing {
        if let Some(sig) = env.fns.get_mut(&name) {
            sig.writes = true;
        }
    }
}

fn known_type(env: &Env, ty: &Type, pos: Pos) -> Result<(), Error> {
    match ty {
        Type::Record(name) if !env.records.contains_key(name) => {
            Err(Error::new(pos, format!("unknown type `{name}`")))
        }
        Type::List(item) => known_type(env, item, pos),
        _ => Ok(()),
    }
}

/// Whether a record holds itself directly (not through a list), which would
/// make it infinitely large.
fn contains_itself(env: &Env, target: &str, ty: &Type, seen: &mut Vec<String>) -> bool {
    let Type::Record(name) = ty else {
        return false;
    };
    if seen.contains(name) {
        return false;
    }
    seen.push(name.clone());
    env.records[name].iter().any(|(_, field, _)| match field {
        Type::Record(inner) if inner == target => true,
        other => contains_itself(env, target, other, seen),
    })
}

/// What tests may refer to: element ids, constant texts of tappable elements
/// and constant placeholders of fields.
#[derive(Default)]
struct ViewFacts {
    ids: HashMap<String, String>,
    labels: HashSet<String>,
    dynamic_labels: bool,
    placeholders: HashSet<String>,
}

fn check_view(scope: &Scope, view: &View, facts: &mut ViewFacts) -> Result<(), Error> {
    let e = match view {
        View::If {
            cond,
            then,
            otherwise,
            ..
        } => {
            expect_type(&scope.infer(cond)?, &Type::Bool, cond.pos)?;
            for v in then.iter().chain(otherwise) {
                check_view(scope, v, facts)?;
            }
            return Ok(());
        }
        View::For(f) => {
            if scope.loops == MAX_LOOPS {
                return Err(Error::new(
                    f.pos,
                    format!("`for`s nest at most {MAX_LOOPS} deep"),
                ));
            }
            let item = scope.list_item(&f.list)?;
            scope.fresh(&f.var, f.pos)?;
            let mut inner = scope.with(
                &f.var,
                Local::Item {
                    ty: item,
                    depth: scope.loops,
                    list: &f.list,
                },
            );
            if let Some(index) = &f.index {
                inner.fresh(index, f.pos)?;
                inner = inner.with(index, Local::Index { depth: scope.loops });
            }
            inner.loops += 1;
            if let Some(key) = &f.key {
                let ty = inner.infer(key)?;
                if !matches!(ty, Type::Int | Type::String) {
                    return Err(Error::new(
                        key.pos,
                        format!("a key is an Int or a String, found {}", ty.name()),
                    ));
                }
                if inner.deps(key) & !ITEMS != 0 {
                    return Err(Error::new(
                        key.pos,
                        "a key comes from the item alone, as in `key: item.id`",
                    ));
                }
            }
            for v in &f.body {
                check_view(&inner, v, facts)?;
            }
            return Ok(());
        }
        View::Element(e) => e,
    };
    let name = e.name.as_str();
    let container = CONTAINERS.contains(&name);
    match (name, &e.content) {
        ("column" | "row" | "stack" | "list" | "spacer", Some(content)) => {
            return Err(Error::new(content.pos, format!("`{name}` has no content")));
        }
        ("column" | "row" | "stack" | "list" | "spacer", None) => {}
        ("text" | "button" | "image" | "field", None) => {
            let example = match name {
                "image" => "image \"photo\"",
                "field" => "field draft",
                "button" => "button \"Hi\" -> …",
                _ => "text \"Hi\"",
            };
            return Err(Error::new(
                e.pos,
                format!("`{name}` needs its content, as in `{example}`"),
            ));
        }
        ("text", Some(content)) => {
            let ty = scope.infer(content)?;
            if !ty.is_showable() {
                return Err(Error::new(
                    content.pos,
                    format!("a {} can't be shown as text", ty.name()),
                ));
            }
        }
        ("button" | "image", Some(content)) => {
            expect_type(&scope.infer(content)?, &Type::String, content.pos)?;
        }
        ("field", Some(content)) => {
            let ty = scope.place(content).map_err(|err| {
                Error::new(
                    err.pos,
                    format!(
                        "a field edits a place, such as a state or `item.title`: {}",
                        err.message
                    ),
                )
            })?;
            expect_type(&ty, &Type::String, content.pos)?;
        }
        _ => return Err(Error::new(e.pos, format!("unknown element `{name}`"))),
    }
    let tappable = !matches!(name, "field" | "list");
    match (name, &e.handler) {
        ("button", None) => {
            return Err(Error::new(e.pos, "a `button` needs `->` and what it does"));
        }
        ("spacer", Some(_)) => {
            return Err(Error::new(e.pos, "`spacer` takes no `->` handler"));
        }
        ("list", Some(stmts)) => {
            let fits = match stmts.as_slice() {
                [Stmt::Call { name, args, .. }] if args.is_empty() => {
                    scope.env.fns.get(name).is_some_and(|sig| {
                        sig.ret.is_none()
                            && sig.params.iter().map(|p| &p.1).eq([&Type::Int, &Type::Int])
                    })
                }
                _ => false,
            };
            if !fits {
                return Err(Error::new(
                    e.pos,
                    "a list's `->` names a `fn` that takes `(from: Int, to: Int)`",
                ));
            }
            let shape = match e.children.as_slice() {
                [View::For(f)] => matches!(f.body.as_slice(), [View::Element(_)]),
                _ => false,
            };
            if !shape {
                return Err(Error::new(
                    e.pos,
                    "a reorderable list holds one `for` with one element per item",
                ));
            }
        }
        (_, Some(stmts)) => {
            for stmt in stmts {
                check_stmt(scope, stmt, None)?;
            }
            if tappable && let Some(content) = &e.content {
                match const_string(content) {
                    Some(label) => {
                        facts.labels.insert(label);
                    }
                    None => facts.dynamic_labels = true,
                }
            }
        }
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
                if facts.ids.insert(id.clone(), name.to_string()).is_some() {
                    return Err(Error::new(p.pos, format!("id `{id}` is used twice")));
                }
                continue;
            }
            PropValue::Expr(value) => value,
        };
        let ty = scope.infer(value)?;
        let text_like = matches!(name, "text" | "button" | "field");
        let stacks = matches!(name, "column" | "row");
        match p.name.as_str() {
            "gap" if stacks || name == "list" => expect_type(&ty, &Type::Int, value.pos)?,
            "padding" | "radius" | "flex" => expect_type(&ty, &Type::Int, value.pos)?,
            "align" if stacks => tokens_in(value, &ALIGNS, "alignment", &ty)?,
            "justify" if stacks => tokens_in(value, &JUSTIFIES, "justification", &ty)?,
            "font" if text_like => tokens_in(value, &FONTS, "font", &ty)?,
            "color" if text_like => tokens_in(value, &COLORS, "colour", &ty)?,
            "background" => tokens_in(value, &COLORS, "colour", &ty)?,
            "fit" if name == "image" => tokens_in(value, &FITS, "fit", &ty)?,
            "animate" => tokens_in(value, &ANIMATIONS, "animation", &ty)?,
            "placeholder" if name == "field" => {
                expect_type(&ty, &Type::String, value.pos)?;
                if let Some(text) = const_string(value) {
                    facts.placeholders.insert(text);
                }
            }
            "editing" if name == "field" => expect_type(&ty, &Type::Bool, value.pos)?,
            "reorderable" if name == "list" => {
                expect_type(&ty, &Type::Bool, value.pos)?;
                if e.handler.is_none() {
                    return Err(Error::new(
                        p.pos,
                        "a reorderable list needs `->` and the `fn` that moves its items",
                    ));
                }
            }
            "opacity" | "scale" | "offset_x" | "offset_y" => {
                if !matches!(ty, Type::Float | Type::Int) {
                    return Err(Error::new(
                        value.pos,
                        format!("expected Float, found {}", ty.name()),
                    ));
                }
            }
            other => return Err(Error::new(p.pos, format!("`{name}` has no `{other}`"))),
        }
    }
    for child in &e.children {
        check_view(scope, child, facts)?;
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
fn tokens_in(e: &Expr, allowed: &[&str], what: &str, ty: &Type) -> Result<(), Error> {
    if *ty != Type::Token {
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
fn check_stmt(scope: &Scope, stmt: &Stmt, views: Option<&ViewFacts>) -> Result<(), Error> {
    let test_only = |pos: Pos, what: &str| -> Result<&ViewFacts, Error> {
        views.ok_or_else(|| Error::new(pos, format!("`{what}` can only be used in a test")))
    };
    let element = |pos: Pos, target: &str, kind: &str, known: bool| -> Result<(), Error> {
        let views = test_only(pos, "this")?;
        if views.ids.get(target).is_some_and(|k| k == kind) || known {
            Ok(())
        } else {
            Err(Error::new(pos, format!("no {kind} has id \"{target}\"")))
        }
    };
    match stmt {
        Stmt::Assign {
            pos,
            target,
            op,
            value,
        } => {
            let ty = scope.place(target)?;
            expect_type(&scope.infer_as(value, Some(&ty))?, &ty, value.pos)?;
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
        Stmt::Call { pos, name, args } => {
            let Some(sig) = scope.env.fns.get(name) else {
                return Err(Error::new(*pos, format!("unknown function `{name}`")));
            };
            if sig.ret.is_some() {
                return Err(Error::new(
                    *pos,
                    format!("`{name}` only makes a value; use it in an expression"),
                ));
            }
            if args.len() != sig.params.len() {
                return Err(Error::new(
                    *pos,
                    format!(
                        "`{name}` takes {} argument{}, found {}",
                        sig.params.len(),
                        if sig.params.len() == 1 { "" } else { "s" },
                        args.len()
                    ),
                ));
            }
            for (arg, (_, ty)) in args.iter().zip(&sig.params) {
                expect_type(&scope.infer_as(arg, Some(ty))?, ty, arg.pos)?;
            }
            Ok(())
        }
        Stmt::If {
            cond,
            then,
            otherwise,
            ..
        } => {
            expect_type(&scope.infer(cond)?, &Type::Bool, cond.pos)?;
            for s in then.iter().chain(otherwise) {
                check_stmt(scope, s, views)?;
            }
            Ok(())
        }
        Stmt::Tap { pos, target } => {
            let views = test_only(*pos, "tap")?;
            let known = views.ids.contains_key(target) || views.labels.contains(target);
            if !known && !views.dynamic_labels {
                return Err(Error::new(
                    *pos,
                    format!("nothing tappable has id or text \"{target}\""),
                ));
            }
            Ok(())
        }
        Stmt::Enter { pos, target, text } => {
            let placeholder = views.is_some_and(|v| v.placeholders.contains(target));
            element(*pos, target, "field", placeholder)?;
            expect_type(&scope.infer(text)?, &Type::String, text.pos)
        }
        Stmt::Submit { pos, target } => {
            let placeholder = views.is_some_and(|v| v.placeholders.contains(target));
            element(*pos, target, "field", placeholder)
        }
        Stmt::Move {
            pos,
            target,
            from,
            to,
        } => {
            element(*pos, target, "list", false)?;
            expect_type(&scope.infer(from)?, &Type::Int, from.pos)?;
            expect_type(&scope.infer(to)?, &Type::Int, to.pos)
        }
        Stmt::Expect { pos, cond } => {
            test_only(*pos, "expect")?;
            expect_type(&scope.infer(cond)?, &Type::Bool, cond.pos)
        }
        Stmt::ExpectText { pos, text } => {
            test_only(*pos, "expect_text")?;
            expect_type(&scope.infer(text)?, &Type::String, text.pos)
        }
    }
}
