//! The Delight runtime: the view templates the compiler emits, the live tree they
//! mount into, and the backends that draw it.
//!
//! Dependencies are found at compile time. Every dynamic property carries the bit
//! mask of the state it reads, so an update re-evaluates only the properties whose
//! mask meets the changed state, and skips whole subtrees that read none of it.
//! Inside a `for`, two more bits stand for the row's item and its index, a pair
//! for each depth of nesting: a row is re-evaluated only when its own item
//! changed, and a reorder moves rows without evaluating anything in them.

#![forbid(unsafe_code)]

mod event;
mod html;
mod layout;
mod list;
mod ops;
mod term;
mod ui;

pub use event::Event;
pub use html::render_html;
pub use layout::{Canvas, render_text};
pub use list::{ItemRef, List, same_item};
pub use ops::{Op, encode_ops};
pub use term::main;
pub use ui::{DEFAULT_WINDOW, Live, LiveElement, Row, Stats, Ui, Window};

use std::fmt;

/// How deeply `for`s nest. Each depth has its own item and index bits, above
/// the state's.
pub const MAX_LOOPS: usize = 4;
/// How many states an app holds: the mask bits below the loops'.
pub const MAX_STATES: usize = 64 - 2 * MAX_LOOPS;

/// The mask bit of the item of a row of the `for` at `depth` (0 is outermost):
/// set when that row's item changed.
pub const fn item_bit(depth: usize) -> u64 {
    1 << (MAX_STATES + 2 * depth)
}

/// The mask bit of the index of a row of the `for` at `depth`: set when the
/// row moved.
pub const fn index_bit(depth: usize) -> u64 {
    1 << (MAX_STATES + 2 * depth + 1)
}

/// The item bit of the outermost `for`.
pub const ITEM: u64 = item_bit(0);
/// The index bit of the outermost `for`.
pub const INDEX: u64 = index_bit(0);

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
    Stack,
    Image,
    Field,
    List,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Column => "column",
            Kind::Row => "row",
            Kind::Text => "text",
            Kind::Button => "button",
            Kind::Spacer => "spacer",
            Kind::Stack => "stack",
            Kind::Image => "image",
            Kind::Field => "field",
            Kind::List => "list",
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
    /// The asset an `image` shows.
    Source,
    Fit,
    /// The text of a `field`.
    Value,
    Placeholder,
    Editing,
    Reorderable,
    Animate,
    Opacity,
    Scale,
    OffsetX,
    OffsetY,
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
            Prop::Source => "source",
            Prop::Fit => "fit",
            Prop::Value => "value",
            Prop::Placeholder => "placeholder",
            Prop::Editing => "editing",
            Prop::Reorderable => "reorderable",
            Prop::Animate => "animate",
            Prop::Opacity => "opacity",
            Prop::Scale => "scale",
            Prop::OffsetX => "offset_x",
            Prop::OffsetY => "offset_y",
        }
    }

    /// Whether a change to this property can change the size of its element.
    /// Colour, corner, focus and transform changes repaint only.
    pub fn affects_layout(self) -> bool {
        !matches!(
            self,
            Prop::Color
                | Prop::Background
                | Prop::Radius
                | Prop::Editing
                | Prop::Reorderable
                | Prop::Animate
                | Prop::Opacity
                | Prop::Scale
                | Prop::OffsetX
                | Prop::OffsetY
        )
    }
}

/// Where a property's value comes from. `at` holds the index of the row of each
/// enclosing `for`, outermost first.
pub enum Source<S> {
    Const(Value),
    Dyn {
        mask: u64,
        eval: fn(&S, &[usize]) -> Value,
    },
}

/// What a tap (or a field's submit) runs.
pub type Action<S> = fn(&mut S, &[usize]);
/// Writes a `field`'s new text where its value comes from.
pub type Bind<S> = fn(&mut S, &[usize], String);
/// Runs a reorderable list's `fn` with `from` and `to`.
pub type Move<S> = fn(&mut S, &[usize], i64, i64);

pub struct Element<S> {
    pub kind: Kind,
    pub id: Option<&'static str>,
    pub props: Vec<(Prop, Source<S>)>,
    pub action: Option<Action<S>>,
    pub bind: Option<Bind<S>>,
    pub on_move: Option<Move<S>>,
    pub children: Vec<Template<S>>,
}

impl<S> Element<S> {
    /// An element with no handlers.
    pub fn new(kind: Kind, props: Vec<(Prop, Source<S>)>, children: Vec<Template<S>>) -> Self {
        Element {
            kind,
            id: None,
            props,
            action: None,
            bind: None,
            on_move: None,
            children,
        }
    }
}

/// `for item in list, key: …`: the body once per item, keyed by identity.
pub struct For<S> {
    /// What the list reads.
    pub mask: u64,
    pub len: fn(&S, &[usize]) -> usize,
    /// The identity of the item at the last index of `at`.
    pub item: fn(&S, &[usize]) -> ItemRef,
    /// Whether the item at the last index of `at` is this one.
    pub is: fn(&S, &[usize], &ItemRef) -> bool,
    /// The row's key, an `Int` or a `String`, read from its item.
    pub key: Option<fn(&S, &[usize]) -> Value>,
    pub body: Vec<Template<S>>,
}

/// One node of a compiled view.
pub enum Template<S> {
    Element(Element<S>),
    If {
        mask: u64,
        cond: fn(&S, &[usize]) -> bool,
        then: Vec<Template<S>>,
        otherwise: Vec<Template<S>>,
    },
    For(For<S>),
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
