use crate::lexer::Pos;

#[derive(Debug)]
pub struct File {
    pub app: Option<(String, Pos)>,
    pub states: Vec<State>,
    pub view: Option<(Pos, Vec<View>)>,
    pub fns: Vec<Fn>,
    pub tests: Vec<Test>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Type {
    Int,
    Float,
    Bool,
    String,
    /// A design token such as `title` or `accent`.
    Token,
}

impl Type {
    pub fn name(self) -> &'static str {
        match self {
            Type::Int => "Int",
            Type::Float => "Float",
            Type::Bool => "Bool",
            Type::String => "String",
            Type::Token => "Token",
        }
    }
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
    pub body: Vec<Stmt>,
}

#[derive(Debug)]
pub struct Test {
    pub name: String,
    pub pos: Pos,
    pub body: Vec<Stmt>,
}

#[derive(Debug)]
pub enum Stmt {
    /// `x = e`, or `x op= e` when `op` is set.
    Assign {
        pos: Pos,
        target: String,
        op: Option<BinOp>,
        value: Expr,
    },
    /// A call of a `fn`.
    Call {
        pos: Pos,
        name: String,
    },
    /// Test commands.
    Tap {
        pos: Pos,
        target: String,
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
    /// A state, or else a design token such as `title` or `red`.
    Name(String),
    Unary(UnOp, Box<Expr>),
    Binary(BinOp, Box<Expr>, Box<Expr>),
    Ternary(Box<Expr>, Box<Expr>, Box<Expr>),
}

#[derive(Debug)]
pub enum Piece {
    Lit(String),
    Expr(Expr),
}
