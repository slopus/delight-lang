use crate::lexer::Pos;

#[derive(Debug)]
pub struct File {
    pub app: Option<(String, Pos)>,
    pub types: Vec<TypeDecl>,
    pub states: Vec<State>,
    pub view: Option<(Pos, Vec<View>)>,
    pub fns: Vec<Fn>,
    pub tests: Vec<Test>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Type {
    Int,
    Float,
    Bool,
    String,
    /// A design token such as `title` or `accent`.
    Token,
    /// A `type` declared in the file.
    Record(String),
    /// `[T]`.
    List(Box<Type>),
}

impl Type {
    pub fn name(&self) -> String {
        match self {
            Type::Int => "Int".into(),
            Type::Float => "Float".into(),
            Type::Bool => "Bool".into(),
            Type::String => "String".into(),
            Type::Token => "Token".into(),
            Type::Record(name) => name.clone(),
            Type::List(item) => format!("[{}]", item.name()),
        }
    }

    /// Whether a value of this type is copied by reading it, without a clone.
    pub fn is_copy(&self) -> bool {
        matches!(self, Type::Int | Type::Float | Type::Bool)
    }

    /// Whether `text` can show it.
    pub fn is_showable(&self) -> bool {
        matches!(self, Type::Int | Type::Float | Type::Bool | Type::String)
    }
}

/// `type Name` with one `field: Type` or `field: Type = default` per line.
#[derive(Debug)]
pub struct TypeDecl {
    pub name: String,
    pub pos: Pos,
    pub fields: Vec<FieldDecl>,
}

#[derive(Debug)]
pub struct FieldDecl {
    pub name: String,
    pub pos: Pos,
    pub ty: Type,
    pub default: Option<Expr>,
}

#[derive(Debug)]
pub struct State {
    pub name: String,
    pub pos: Pos,
    pub ty: Option<Type>,
    pub init: Expr,
}

#[derive(Debug)]
pub enum View {
    Element(Element),
    If {
        pos: Pos,
        cond: Expr,
        then: Vec<View>,
        otherwise: Vec<View>,
    },
    For(ForView),
}

/// `for item in list, key: item.id` or `for item, i in list`, with its body
/// indented below.
#[derive(Debug)]
pub struct ForView {
    pub pos: Pos,
    pub var: String,
    pub index: Option<String>,
    pub list: Expr,
    pub key: Option<Expr>,
    pub body: Vec<View>,
}

/// One line of a view: `name content, key: value, … -> handler`, with its children
/// indented below.
#[derive(Debug)]
pub struct Element {
    pub name: String,
    pub pos: Pos,
    pub content: Option<Expr>,
    pub props: Vec<Property>,
    pub handler: Option<Vec<Stmt>>,
    pub children: Vec<View>,
}

#[derive(Debug)]
pub struct Property {
    pub name: String,
    pub pos: Pos,
    pub value: PropValue,
}

#[derive(Debug)]
pub enum PropValue {
    Expr(Expr),
    /// The name an `id:` gives its element.
    Id(String),
}

#[derive(Debug)]
pub struct Fn {
    pub name: String,
    pub pos: Pos,
    pub params: Vec<Param>,
    pub body: FnBody,
}

#[derive(Debug)]
pub enum FnBody {
    /// `fn name(…) -> statements`: may change state.
    Stmts(Vec<Stmt>),
    /// `fn name(…): Type = expr`: pure, reads no state.
    Expr { ret: Type, value: Expr },
}

#[derive(Debug)]
pub struct Param {
    pub name: String,
    pub pos: Pos,
    pub ty: Type,
}

#[derive(Debug)]
pub struct Test {
    pub name: String,
    pub pos: Pos,
    pub body: Vec<Stmt>,
}

#[derive(Debug)]
pub enum Stmt {
    /// `place = e`, or `place op= e` when `op` is set. A place is a state, a
    /// `for` item, or a field or index of one.
    Assign {
        pos: Pos,
        target: Expr,
        op: Option<BinOp>,
        value: Expr,
    },
    /// A call of a `fn`.
    Call {
        pos: Pos,
        name: String,
        args: Vec<Expr>,
    },
    If {
        pos: Pos,
        cond: Expr,
        then: Vec<Stmt>,
        otherwise: Vec<Stmt>,
    },
    /// Test commands.
    Tap {
        pos: Pos,
        target: String,
    },
    Enter {
        pos: Pos,
        target: String,
        text: Expr,
    },
    Submit {
        pos: Pos,
        target: String,
    },
    Move {
        pos: Pos,
        target: String,
        from: Expr,
        to: Expr,
    },
    Expect {
        pos: Pos,
        cond: Expr,
    },
    ExpectText {
        pos: Pos,
        text: Expr,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BinOp {
    Add,
    Sub,
    Mul,
    Div,
    Rem,
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
    And,
    Or,
}

impl BinOp {
    pub fn symbol(self) -> &'static str {
        match self {
            BinOp::Add => "+",
            BinOp::Sub => "-",
            BinOp::Mul => "*",
            BinOp::Div => "/",
            BinOp::Rem => "%",
            BinOp::Eq => "==",
            BinOp::Ne => "!=",
            BinOp::Lt => "<",
            BinOp::Le => "<=",
            BinOp::Gt => ">",
            BinOp::Ge => ">=",
            BinOp::And => "&&",
            BinOp::Or => "||",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UnOp {
    Neg,
    Not,
}

#[derive(Debug)]
pub struct Expr {
    pub pos: Pos,
    pub kind: ExprKind,
}

#[derive(Debug)]
pub enum ExprKind {
    Int(i64),
    Float(f64),
    Bool(bool),
    Str(Vec<Piece>),
    /// A state, a parameter or loop variable, or else a design token such as
    /// `title` or `red`.
    Name(String),
    Unary(UnOp, Box<Expr>),
    Binary(BinOp, Box<Expr>, Box<Expr>),
    Ternary(Box<Expr>, Box<Expr>, Box<Expr>),
    /// `[a, b, c]`.
    List(Vec<Expr>),
    /// `[body for var in list]`.
    Comprehension {
        body: Box<Expr>,
        var: String,
        list: Box<Expr>,
    },
    /// `e.field`, and `list.count`.
    Field(Box<Expr>, String),
    /// `list[i]`.
    Index(Box<Expr>, Box<Expr>),
    /// A pure `fn`, a record (`Todo(title: "…")`) or `range(a, b)`.
    Call(String, Vec<Arg>),
    /// A list operation such as `items.add(x)`.
    Method(Box<Expr>, String, Vec<Arg>),
}

/// A call argument, named as in `Todo(title: "Milk")`, or not.
#[derive(Debug)]
pub struct Arg {
    pub name: Option<String>,
    pub value: Expr,
}

#[derive(Debug)]
pub enum Piece {
    Lit(String),
    Expr(Expr),
}
