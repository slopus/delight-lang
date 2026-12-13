//! Layout and drawing in character cells, for terminals and text snapshots.
//!
//! Sizes are in points. A cell stands for 8 points across and 16 points down, and
//! any non-zero length takes at least one cell.

use crate::ui::{Live, LiveElement};
use crate::{Kind, Prop, Value};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Style {
    pub bold: bool,
    pub dim: bool,
    pub fg: Option<u8>,
    pub bg: Option<u8>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Cell {
    pub ch: char,
    pub style: Style,
}

/// A grid of styled cells that grows as it is drawn on.
#[derive(Default)]
pub struct Canvas {
    pub rows: Vec<Vec<Cell>>,
}

impl Canvas {
    fn put(&mut self, x: usize, y: usize, ch: char, style: Style) {
        while self.rows.len() <= y {
            self.rows.push(Vec::new());
        }
        let row = &mut self.rows[y];
        while row.len() <= x {
            row.push(Cell {
                ch: ' ',
                style: Style::default(),
            });
        }
        row[x] = Cell { ch, style };
    }

    fn fill(&mut self, x: usize, y: usize, w: usize, h: usize, bg: u8) {
        for row in y..y + h {
            for col in x..x + w {
                self.put(
                    col,
                    row,
                    ' ',
                    Style {
                        bg: Some(bg),
                        ..Style::default()
                    },
                );
            }
        }
    }

    fn write(&mut self, x: usize, y: usize, text: &str, style: Style) {
        for (i, ch) in text.chars().enumerate() {
            let bg = self
                .rows
                .get(y)
                .and_then(|r| r.get(x + i))
                .and_then(|c| c.style.bg);
            self.put(
                x + i,
                y,
                ch,
                Style {
                    bg: style.bg.or(bg),
                    ..style
                },
            );
        }
    }

    /// The canvas as text, with ANSI styles when `ansi` is set.
    pub fn to_string(&self, ansi: bool) -> String {
        let mut out = String::new();
        for row in &self.rows {
            let mut current = Style::default();
            let mut line = String::new();
            for cell in row {
                if ansi && cell.style != current {
                    line.push_str(&sgr(cell.style));
                    current = cell.style;
                }
                line.push(cell.ch);
            }
            if ansi && current != Style::default() {
                line.push_str("\x1b[0m");
            }
            if !ansi {
                line.truncate(line.trim_end().len());
            }
            out.push_str(&line);
            out.push('\n');
        }
        out
    }
}

fn sgr(style: Style) -> String {
    let mut codes = vec!["0".to_string()];
    if style.bold {
        codes.push("1".into());
    }
    if style.dim {
        codes.push("2".into());
    }
    if let Some(fg) = style.fg {
        codes.push(format!("{}", 30 + fg));
    }
    if let Some(bg) = style.bg {
        codes.push(format!("{}", 40 + bg));
    }
    format!("\x1b[{}m", codes.join(";"))
}

/// The ANSI colour number of a colour token.
pub fn ansi_color(token: &str) -> Option<u8> {
    Some(match token {
        "red" => 1,
        "green" => 2,
        "yellow" => 3,
        "accent" | "blue" => 4,
        "purple" => 5,
        "teal" => 6,
        "surface" => 7,
        "secondary" => 0,
        _ => return None,
    })
}

/// Lays the tree out and draws it.
pub fn render_text<S>(roots: &[Live<S>], ansi: bool) -> String {
    let mut canvas = Canvas::default();
    let mut y = 0;
    for e in flatten(roots) {
        let size = measure(e);
        place(e, 0, y, size.0, Style::default(), &mut canvas);
        y += size.1;
    }
    canvas.to_string(ansi)
}

/// The elements of a child list, with conditional blocks spliced in.
pub(crate) fn flatten<S>(lives: &[Live<S>]) -> Vec<&LiveElement<S>> {
    let mut out = Vec::new();
    for live in lives {
        match live {
            Live::Element(e) => out.push(e),
            Live::If { children, .. } => out.extend(flatten(children)),
            Live::For { rows, .. } => {
                for row in rows {
                    out.extend(flatten(&row.children));
                }
            }
        }
    }
    out
}

fn int_prop<S>(e: &LiveElement<S>, prop: Prop, default: usize) -> usize {
    e.prop(prop)
        .map(|v| v.as_int().max(0) as usize)
        .unwrap_or(default)
}

fn cells(points: usize, per_cell: usize) -> usize {
    points.div_ceil(per_cell)
}

/// The gap between children, in cells along the stack's axis.
fn gap<S>(e: &LiveElement<S>) -> usize {
    match e.kind {
        Kind::Row => cells(int_prop(e, Prop::Gap, 8), 8),
        _ => cells(int_prop(e, Prop::Gap, 0), 16),
    }
}

/// Padding in cells: (across, down).
fn padding<S>(e: &LiveElement<S>) -> (usize, usize) {
    let points = int_prop(e, Prop::Padding, 0);
    (cells(points, 8), cells(points, 16))
}

fn content<S>(e: &LiveElement<S>) -> String {
    e.prop(Prop::Content).map(Value::as_str).unwrap_or_default()
}

fn label<S>(e: &LiveElement<S>) -> String {
    format!("[ {} ]", content(e))
}

fn text_of<S>(e: &LiveElement<S>, prop: Prop) -> String {
    e.prop(prop).map(Value::as_str).unwrap_or_default()
}

/// A field as `[ text_ ]`, or its placeholder when empty; a caret while editing.
fn field_label<S>(e: &LiveElement<S>) -> (String, bool) {
    let value = text_of(e, Prop::Value);
    let caret = if e.prop(Prop::Editing) == Some(&Value::Bool(true)) {
        "_"
    } else {
        ""
    };
    if value.is_empty() {
        (
            format!("[ {}{caret} ]", text_of(e, Prop::Placeholder)),
            true,
        )
    } else {
        (format!("[ {value}{caret} ]"), false)
    }
}

fn image_label<S>(e: &LiveElement<S>) -> String {
    format!("<image {}>", text_of(e, Prop::Source))
}

/// The natural (width, height) of an element, padding included.
fn measure<S>(e: &LiveElement<S>) -> (usize, usize) {
    let (pad_x, pad_y) = padding(e);
    let (w, h) = match e.kind {
        Kind::Text => {
            let text = content(e);
            let w = text.lines().map(|l| l.chars().count()).max().unwrap_or(0);
            (w, text.lines().count().max(1))
        }
        Kind::Button => (label(e).chars().count(), 1),
        Kind::Field => (field_label(e).0.chars().count(), 1),
        Kind::Image => (image_label(e).chars().count(), 1),
        Kind::Spacer => (0, 1),
        Kind::Stack => {
            let kids: Vec<_> = flatten(&e.children).into_iter().map(measure).collect();
            (
                kids.iter().map(|k| k.0).max().unwrap_or(0),
                kids.iter().map(|k| k.1).max().unwrap_or(0),
            )
        }
        Kind::Column | Kind::Row | Kind::List => {
            let kids: Vec<_> = flatten(&e.children).into_iter().map(measure).collect();
            let gaps = gap(e) * kids.len().saturating_sub(1);
            if e.kind != Kind::Row {
                let w = kids.iter().map(|k| k.0).max().unwrap_or(0);
                (w, kids.iter().map(|k| k.1).sum::<usize>() + gaps)
            } else {
                let h = kids.iter().map(|k| k.1).max().unwrap_or(0);
                (kids.iter().map(|k| k.0).sum::<usize>() + gaps, h)
            }
        }
    };
    (w + 2 * pad_x, h + 2 * pad_y)
}

fn place<S>(
    e: &LiveElement<S>,
    x: usize,
    y: usize,
    width: usize,
    inherited: Style,
    canvas: &mut Canvas,
) {
    let (natural_w, h) = measure(e);
    let width = width.max(natural_w);
    let mut style = inherited;
    if let Some(font) = e.prop(Prop::Font) {
        let font = font.as_str();
        style.bold = matches!(font.as_str(), "title" | "headline");
        style.dim = font == "caption";
    }
    if let Some(fg) = e.prop(Prop::Color).and_then(|v| ansi_color(&v.as_str())) {
        style.fg = Some(fg);
    }
    if let Some(bg) = e
        .prop(Prop::Background)
        .and_then(|v| ansi_color(&v.as_str()))
    {
        canvas.fill(x, y, width, h, bg);
    }
    let (pad_x, pad_y) = padding(e);
    let (ix, iy, inner_w) = (x + pad_x, y + pad_y, width - 2 * pad_x);
    match e.kind {
        Kind::Text => {
            for (i, line) in content(e).lines().enumerate() {
                canvas.write(ix, iy + i, line, style);
            }
        }
        Kind::Button => {
            let style = Style {
                bold: true,
                fg: style.fg.or(Some(4)),
                ..style
            };
            canvas.write(ix, iy, &label(e), style);
        }
        Kind::Field => {
            let (text, placeholder) = field_label(e);
            let style = Style {
                dim: placeholder,
                ..style
            };
            canvas.write(ix, iy, &text, style);
        }
        Kind::Image => canvas.write(ix, iy, &image_label(e), Style { dim: true, ..style }),
        Kind::Spacer => {}
        Kind::Stack => {
            // Back to front, each from the top-left corner: later children
            // draw over earlier ones.
            for kid in flatten(&e.children) {
                place(kid, ix, iy, inner_w, style, canvas);
            }
        }
        Kind::Column | Kind::List => {
            let mut cy = iy;
            for kid in flatten(&e.children) {
                place(kid, ix, cy, inner_w, style, canvas);
                cy += measure(kid).1 + gap(e);
            }
        }
        Kind::Row => {
            let kids = flatten(&e.children);
            let spacers = kids.iter().filter(|k| k.kind == Kind::Spacer).count();
            let extra = inner_w - (natural_w - 2 * pad_x);
            let mut cx = ix;
            let mut handed = 0;
            for kid in kids {
                let mut w = measure(kid).0;
                if kid.kind == Kind::Spacer {
                    handed += 1;
                    w += extra / spacers + usize::from(handed <= extra % spacers);
                }
                place(kid, cx, iy, w, style, canvas);
                cx += w + gap(e);
            }
        }
    }
}
