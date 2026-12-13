//! The Delight runtime: the view templates the compiler emits, the live tree they
//! mount into, and the backends that draw it.
//!
//! Dependencies are found at compile time. Every dynamic property carries the bit
//! mask of the state it reads, so an update re-evaluates only the properties whose
//! mask meets the changed state, and skips whole subtrees that read none of it.

#![forbid(unsafe_code)]

mod event;
mod html;
mod layout;
mod ops;
mod term;
mod ui;

pub use event::Event;
pub use html::render_html;
pub use layout::{Canvas, render_text};
pub use ops::{Op, encode_ops};
pub use term::main;
pub use ui::{Live, LiveElement, Stats, Ui};

use std::fmt;

/// A value a property or an expression produces.
#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Int(i64),
    Float(f64),
    Bool(bool),
    Str(String),
}

impl Value {
    pub fn as_int(&self) -> i64 {
        match self {
            Value::Int(n) => *n,
            Value::Float(x) => *x as i64,
            Value::Bool(b) => *b as i64,
            Value::Str(_) => 0,
        }
    }

    pub fn as_str(&self) -> String {
        self.to_string()
    }
}

impl fmt::Display for Value {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Value::Int(n) => write!(f, "{n}"),
            Value::Float(x) => write!(f, "{x}"),
            Value::Bool(b) => write!(f, "{b}"),
            Value::Str(s) => f.write_str(s),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Column,
    Row,
    Text,
    Button,
    Spacer,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Column => "column",
            Kind::Row => "row",
            Kind::Text => "text",
            Kind::Button => "button",
            Kind::Spacer => "spacer",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Prop {
    /// The text of a `text` or the label of a `button`.
    Content,
    Gap,
    Padding,
    Radius,
    Flex,
    Align,
    Justify,
    Font,
    Color,
    Background,
}

impl Prop {
    pub fn name(self) -> &'static str {
        match self {
            Prop::Content => "content",
            Prop::Gap => "gap",
            Prop::Padding => "padding",
            Prop::Radius => "radius",
            Prop::Flex => "flex",
            Prop::Align => "align",
            Prop::Justify => "justify",
            Prop::Font => "font",
            Prop::Color => "color",
            Prop::Background => "background",
        }
    }

    /// Whether a change to this property can change the size of its element.
    /// Colour and corner changes repaint only.
    pub fn affects_layout(self) -> bool {
        !matches!(self, Prop::Color | Prop::Background | Prop::Radius)
    }
}

/// Where a property's value comes from.
pub enum Source<S> {
    Const(Value),
    Dyn { mask: u64, eval: fn(&S) -> Value },
}

pub struct Element<S> {
    pub kind: Kind,
    pub id: Option<&'static str>,
    pub props: Vec<(Prop, Source<S>)>,
    pub action: Option<fn(&mut S)>,
    pub children: Vec<Template<S>>,
}

/// One node of a compiled view.
pub enum Template<S> {
    Element(Element<S>),
    If {
        mask: u64,
        cond: fn(&S) -> bool,
        then: Vec<Template<S>>,
        otherwise: Vec<Template<S>>,
    },
}

/// What the compiler generates for each `app`.
pub trait App {
    type State: Clone;
    const NAME: &'static str;
    fn init() -> Self::State;
    fn view() -> Vec<Template<Self::State>>;
    /// The mask of the state fields that differ between two states.
    fn changed(old: &Self::State, new: &Self::State) -> u64;
}
