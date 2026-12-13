use std::collections::HashMap;

use crate::list::item_addr;
use crate::{
    Action, App, Bind, Event, For, INDEX, ITEM, ItemRef, Kind, Move, Op, Prop, Source, Template,
    Value,
};

/// A mounted element: its node id, resolved properties and children.
pub struct LiveElement<S> {
    pub node: u32,
    pub kind: Kind,
    pub id: Option<&'static str>,
    pub props: Vec<(Prop, Value)>,
    pub action: Option<Action<S>>,
    pub bind: Option<Bind<S>>,
    pub on_move: Option<Move<S>>,
    pub children: Vec<Live<S>>,
    /// The state this element and everything under it reads.
    deep: u64,
}

impl<S> LiveElement<S> {
    pub fn prop(&self, prop: Prop) -> Option<&Value> {
        self.props.iter().find(|(p, _)| *p == prop).map(|(_, v)| v)
    }

    /// Whether a host sends taps on it: it has an action that isn't a field's
    /// submit or a list's move.
    pub fn tappable(&self) -> bool {
        self.action.is_some() && !matches!(self.kind, Kind::Field | Kind::List)
    }
}

pub enum Live<S> {
    Element(LiveElement<S>),
    If {
        branch: bool,
        children: Vec<Live<S>>,
        deep: u64,
    },
    For {
        rows: Vec<Row<S>>,
        deep: u64,
    },
}

/// One item of a `for`: the nodes its body made, and the item they show.
pub struct Row<S> {
    key: Option<Key>,
    item: ItemRef,
    pub children: Vec<Live<S>>,
    deep: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
enum Key {
    Int(i64),
    Str(String),
    Other(String),
}

impl Key {
    fn of(value: Value) -> Key {
        match value {
            Value::Int(n) => Key::Int(n),
            Value::Str(s) => Key::Str(s),
            other => Key::Other(other.to_string()),
        }
    }
}

/// Counters that show how much work updates did.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Stats {
    /// Dynamic properties, conditions and row keys evaluated, mounting included.
    pub evaluations: u64,
    /// Elements created.
    pub mounts: u64,
    /// Updates that changed a property affecting size, or the tree's shape.
    pub relayouts: u64,
    /// Updates that changed colours or corners only.
    pub repaints: u64,
}

/// A running app: its state, live tree, and the ops not yet taken by a host.
pub struct Ui<A: App> {
    state: A::State,
    templates: Vec<Template<A::State>>,
    roots: Vec<Live<A::State>>,
    cx: Cx,
}

/// What mounting and updating write to.
#[derive(Default)]
struct Cx {
    stats: Stats,
    ops: Vec<Op>,
    next_node: u32,
    layout: bool,
    paint: bool,
    /// The row index of each enclosing `for`.
    at: Vec<usize>,
}

impl<A: App> Ui<A> {
    pub fn new() -> Self {
        let state = A::init();
        let templates = A::view();
        let mut cx = Cx {
            next_node: 1,
            ..Cx::default()
        };
        let roots = mount_all(&templates, &state, &mut cx);
        cx.ops.push(Op::Children {
            node: 0,
            children: node_ids(&roots),
        });
        Ui {
            state,
            templates,
            roots,
            cx,
        }
    }

    pub fn state(&self) -> &A::State {
        &self.state
    }

    pub fn roots(&self) -> &[Live<A::State>] {
        &self.roots
    }

    pub fn stats(&self) -> Stats {
        self.cx.stats
    }

    /// The ops since the last call: the whole tree the first time.
    pub fn take_ops(&mut self) -> Vec<Op> {
        std::mem::take(&mut self.cx.ops)
    }

    /// Changes state from the host, then updates what depends on the change.
    pub fn set(&mut self, change: impl FnOnce(&mut A::State)) {
        let old = self.state.clone();
        change(&mut self.state);
        let dirty = A::changed(&old, &self.state);
        self.update(dirty);
    }

    /// Taps the tappable element with this id, or else the first one showing
    /// this text.
    pub fn tap(&mut self, target: &str) -> Result<(), String> {
        let (node, _) = self
            .find_target(target, LiveElement::tappable, Prop::Content)
            .ok_or_else(|| format!("nothing tappable is `{target}`"))?;
        self.tap_node(node);
        Ok(())
    }

    /// Types into the field with this id or placeholder: its whole new text.
    pub fn enter(&mut self, target: &str, text: impl Into<String>) -> Result<(), String> {
        let node = self.field(target)?;
        self.text_node(node, text.into());
        Ok(())
    }

    /// Presses return in the field with this id or placeholder.
    pub fn submit(&mut self, target: &str) -> Result<(), String> {
        let node = self.field(target)?;
        self.submit_node(node);
        Ok(())
    }

    /// Drags a row of the list with this id from one index to another.
    pub fn move_rows(&mut self, target: &str, from: i64, to: i64) -> Result<(), String> {
        let (node, _) = self
            .find_target(target, |e| e.kind == Kind::List, Prop::Content)
            .ok_or_else(|| format!("no list `{target}`"))?;
        let (from, to) = (usize::try_from(from), usize::try_from(to));
        match (from, to) {
            (Ok(from), Ok(to)) if self.move_node(node, from, to) => Ok(()),
            _ => Err(format!("list `{target}` can't move those rows")),
        }
    }

    fn field(&self, target: &str) -> Result<u32, String> {
        self.find_target(target, |e| e.kind == Kind::Field, Prop::Placeholder)
            .map(|(node, _)| node)
            .ok_or_else(|| format!("no field `{target}`"))
    }

    /// The first element that passes `fits`, by id and else by the text of `by`.
    fn find_target(
        &self,
        target: &str,
        fits: impl Fn(&LiveElement<A::State>) -> bool,
        by: Prop,
    ) -> Option<(u32, Vec<usize>)> {
        find(&self.roots, &mut |e| fits(e) && e.id == Some(target))
            .or_else(|| {
                find(&self.roots, &mut |e| {
                    fits(e) && e.prop(by).is_some_and(|v| v.as_str() == target)
                })
            })
            .map(|(e, at)| (e.node, at))
    }

    /// Taps the node a host shows. Returns false when it is gone or not tappable.
    pub fn tap_node(&mut self, node: u32) -> bool {
        let Some((action, at)) = find(&self.roots, &mut |e| e.node == node)
            .and_then(|(e, at)| e.tappable().then_some((e.action?, at)))
        else {
            return false;
        };
        self.set(|s| action(s, &at));
        true
    }

    /// A field's whole new text. The field already shows it, so no `set value`
    /// goes back unless the app makes it something else.
    fn text_node(&mut self, node: u32, text: String) -> bool {
        let Some((bind, at)) =
            find(&self.roots, &mut |e| e.node == node).and_then(|(e, at)| Some((e.bind?, at)))
        else {
            return false;
        };
        if let Some(e) = element_mut(&mut self.roots, node)
            && let Some((_, value)) = e.props.iter_mut().find(|(p, _)| *p == Prop::Value)
        {
            *value = Value::Str(text.clone());
        }
        self.set(|s| bind(s, &at, text));
        true
    }

    fn submit_node(&mut self, node: u32) -> bool {
        let Some((e, at)) = find(&self.roots, &mut |e| e.node == node) else {
            return false;
        };
        if e.kind != Kind::Field {
            return false;
        }
        if let Some(action) = e.action {
            self.set(|s| action(s, &at));
        }
        true
    }

    /// A drop in a reorderable list. The list's order always goes back, even
    /// when the app keeps it, so the host ends up showing what the app has.
    fn move_node(&mut self, node: u32, from: usize, to: usize) -> bool {
        let Some((on_move, at, rows)) = find(&self.roots, &mut |e| e.node == node)
            .and_then(|(e, at)| Some((e.on_move?, at, node_ids(&e.children).len())))
        else {
            return false;
        };
        if from >= rows || to >= rows {
            return false;
        }
        let before = self.cx.ops.len();
        self.set(|s| on_move(s, &at, from as i64, to as i64));
        let sent = self.cx.ops[before..]
            .iter()
            .any(|op| matches!(op, Op::Children { node: n, .. } if *n == node));
        if !sent && let Some((e, _)) = find(&self.roots, &mut |e| e.node == node) {
            let children = node_ids(&e.children);
            self.cx.ops.push(Op::Children { node, children });
        }
        true
    }

    /// Handles one event from a host. Returns false when its node is gone or the
    /// event doesn't fit it.
    pub fn event(&mut self, event: &Event) -> bool {
        match event {
            Event::Tap { node } => self.tap_node(*node),
            Event::Text { node, value } => self.text_node(*node, value.clone()),
            Event::Submit { node } => self.submit_node(*node),
            Event::Move { node, from, to } => self.move_node(*node, *from, *to),
        }
    }

    /// What can be tapped, as (id, text), in tree order, each name once.
    pub fn buttons(&self) -> Vec<(Option<&'static str>, String)> {
        let mut out: Vec<(Option<&'static str>, String)> = Vec::new();
        walk(&self.roots, &mut |e| {
            if e.tappable() {
                let label = e.prop(Prop::Content).map(Value::as_str).unwrap_or_default();
                if !out.iter().any(|(id, l)| {
                    (e.id.is_some() && *id == e.id) || (e.id.is_none() && *l == label)
                }) {
                    out.push((e.id, label));
                }
            }
        });
        out
    }

    /// The content of every visible `text`, in tree order.
    pub fn texts(&self) -> Vec<String> {
        let mut out = Vec::new();
        walk(&self.roots, &mut |e| {
            if e.kind == Kind::Text {
                out.push(e.prop(Prop::Content).map(Value::as_str).unwrap_or_default());
            }
        });
        out
    }

    fn update(&mut self, dirty: u64) {
        if dirty == 0 {
            return;
        }
        self.cx.layout = false;
        self.cx.paint = false;
        let cx = &mut self.cx;
        if update_all(&self.templates, &mut self.roots, &self.state, dirty, cx) {
            cx.ops.push(Op::Children {
                node: 0,
                children: node_ids(&self.roots),
            });
        }
        if cx.layout {
            cx.stats.relayouts += 1;
        } else if cx.paint {
            cx.stats.repaints += 1;
        }
    }
}

impl<A: App> Default for Ui<A> {
    fn default() -> Self {
        Self::new()
    }
}

fn mount_all<S>(templates: &[Template<S>], state: &S, cx: &mut Cx) -> Vec<Live<S>> {
    templates.iter().map(|t| mount(t, state, cx)).collect()
}

fn mount<S>(template: &Template<S>, state: &S, cx: &mut Cx) -> Live<S> {
    match template {
        Template::Element(e) => {
            cx.stats.mounts += 1;
            let node = cx.next_node;
            cx.next_node += 1;
            cx.ops.push(Op::Create {
                node,
                kind: e.kind,
                tappable: e.action.is_some() && !matches!(e.kind, Kind::Field | Kind::List),
            });
            let mut deep = 0;
            let props: Vec<(Prop, Value)> = e
                .props
                .iter()
                .map(|(prop, source)| match source {
                    Source::Const(v) => (*prop, v.clone()),
                    Source::Dyn { mask, eval } => {
                        cx.stats.evaluations += 1;
                        deep |= mask;
                        (*prop, eval(state, &cx.at))
                    }
                })
                .collect();
            for (prop, value) in &props {
                cx.ops.push(Op::Set {
                    node,
                    prop: *prop,
                    value: value.clone(),
                });
            }
            let children = mount_all(&e.children, state, cx);
            if !e.children.is_empty() {
                cx.ops.push(Op::Children {
                    node,
                    children: node_ids(&children),
                });
            }
            deep |= deep_of(&children);
            Live::Element(LiveElement {
                node,
                kind: e.kind,
                id: e.id,
                props,
                action: e.action,
                bind: e.bind,
                on_move: e.on_move,
                children,
                deep,
            })
        }
        Template::If {
            mask,
            cond,
            then,
            otherwise,
        } => {
            cx.stats.evaluations += 1;
            let branch = cond(state, &cx.at);
            let children = mount_all(if branch { then } else { otherwise }, state, cx);
            let deep = mask | deep_of(&children);
            Live::If {
                branch,
                children,
                deep,
            }
        }
        Template::For(f) => {
            let n = (f.len)(state, &cx.at);
            let rows: Vec<Row<S>> = (0..n).map(|i| mount_row(f, i, None, state, cx)).collect();
            let deep = f.mask | rows_deep(&rows);
            Live::For { rows, deep }
        }
    }
}

/// Mounts the row for item `i`, with its key when it is already known.
fn mount_row<S>(f: &For<S>, i: usize, key: Option<Key>, state: &S, cx: &mut Cx) -> Row<S> {
    cx.at.push(i);
    let item = (f.item)(state, &cx.at);
    let key = key.or_else(|| {
        f.key.map(|k| {
            cx.stats.evaluations += 1;
            Key::of(k(state, &cx.at))
        })
    });
    let children = mount_all(&f.body, state, cx);
    cx.at.pop();
    let deep = deep_of(&children);
    Row {
        key,
        item,
        children,
        deep,
    }
}

fn deep_of<S>(lives: &[Live<S>]) -> u64 {
    lives.iter().fold(0, |acc, live| {
        acc | match live {
            Live::Element(e) => e.deep,
            Live::If { deep, .. } | Live::For { deep, .. } => *deep,
        }
    })
}

fn rows_deep<S>(rows: &[Row<S>]) -> u64 {
    rows.iter().fold(0, |acc, row| acc | row.deep)
}

/// The node ids of a child list, with conditional blocks and rows spliced in.
fn node_ids<S>(lives: &[Live<S>]) -> Vec<u32> {
    let mut out = Vec::new();
    push_ids(lives, &mut out);
    out
}

fn push_ids<S>(lives: &[Live<S>], out: &mut Vec<u32>) {
    for live in lives {
        match live {
            Live::Element(e) => out.push(e.node),
            Live::If { children, .. } => push_ids(children, out),
            Live::For { rows, .. } => {
                for row in rows {
                    push_ids(&row.children, out);
                }
            }
        }
    }
}

/// Updates a child list. Returns whether the list of nodes it shows changed, so
/// the element that owns it must send its new child list.
fn update_all<S>(
    templates: &[Template<S>],
    lives: &mut [Live<S>],
    state: &S,
    dirty: u64,
    cx: &mut Cx,
) -> bool {
    let mut reshaped = false;
    for (template, live) in templates.iter().zip(lives.iter_mut()) {
        reshaped |= update(template, live, state, dirty, cx);
    }
    reshaped
}

fn update<S>(
    template: &Template<S>,
    live: &mut Live<S>,
    state: &S,
    dirty: u64,
    cx: &mut Cx,
) -> bool {
    match (template, live) {
        (Template::Element(t), Live::Element(e)) => {
            if e.deep & dirty == 0 {
                return false;
            }
            for ((prop, source), (_, value)) in t.props.iter().zip(e.props.iter_mut()) {
                if let Source::Dyn { mask, eval } = source
                    && mask & dirty != 0
                {
                    cx.stats.evaluations += 1;
                    let next = eval(state, &cx.at);
                    if next != *value {
                        cx.ops.push(Op::Set {
                            node: e.node,
                            prop: *prop,
                            value: next.clone(),
                        });
                        *value = next;
                        if prop.affects_layout() {
                            cx.layout = true;
                        } else {
                            cx.paint = true;
                        }
                    }
                }
            }
            if update_all(&t.children, &mut e.children, state, dirty, cx) {
                cx.ops.push(Op::Children {
                    node: e.node,
                    children: node_ids(&e.children),
                });
            }
            e.deep = e
                .props
                .iter()
                .zip(&t.props)
                .fold(deep_of(&e.children), |m, (_, (_, s))| match s {
                    Source::Dyn { mask, .. } => m | mask,
                    Source::Const(_) => m,
                });
            false
        }
        (
            Template::If {
                mask,
                cond,
                then,
                otherwise,
            },
            Live::If {
                branch,
                children,
                deep,
            },
        ) => {
            if *deep & dirty == 0 {
                return false;
            }
            if mask & dirty != 0 {
                cx.stats.evaluations += 1;
                let next = cond(state, &cx.at);
                if next != *branch {
                    for node in node_ids(children) {
                        cx.ops.push(Op::Remove { node });
                    }
                    *branch = next;
                    *children = mount_all(if next { then } else { otherwise }, state, cx);
                    *deep = mask | deep_of(children);
                    cx.layout = true;
                    return true;
                }
            }
            let chosen = if *branch { then } else { otherwise };
            let reshaped = update_all(chosen, children, state, dirty, cx);
            *deep = mask | deep_of(children);
            reshaped
        }
        (Template::For(f), Live::For { rows, deep }) => {
            if *deep & dirty == 0 {
                return false;
            }
            let reshaped = if f.mask & dirty != 0 {
                update_rows(f, rows, state, dirty, cx)
            } else {
                let mut reshaped = false;
                for (i, row) in rows.iter_mut().enumerate() {
                    reshaped |= update_row(f, row, i, state, dirty, cx);
                }
                reshaped
            };
            *deep = f.mask | rows_deep(rows);
            reshaped
        }
        _ => unreachable!("live tree mirrors its templates"),
    }
}

fn update_row<S>(
    f: &For<S>,
    row: &mut Row<S>,
    i: usize,
    state: &S,
    dirty: u64,
    cx: &mut Cx,
) -> bool {
    if row.deep & dirty == 0 {
        return false;
    }
    cx.at.push(i);
    let reshaped = update_all(&f.body, &mut row.children, state, dirty, cx);
    cx.at.pop();
    row.deep = deep_of(&row.children);
    reshaped
}

/// The list itself may have changed: match the new items to the old rows, by
/// identity first and then by key, so an unchanged item keeps its row and its
/// nodes untouched wherever it moved. Only rows whose item changed are
/// re-evaluated, and only rows that moved see their index change.
fn update_rows<S>(f: &For<S>, rows: &mut Vec<Row<S>>, state: &S, dirty: u64, cx: &mut Cx) -> bool {
    let n = (f.len)(state, &cx.at);
    let mut old: Vec<Option<Row<S>>> = rows.drain(..).map(Some).collect();
    let mut by_item: Option<HashMap<usize, usize>> = None;
    let mut by_key: Option<HashMap<Key, usize>> = None;
    let mut reshaped = n != old.len();
    let mut next = Vec::with_capacity(n);
    for i in 0..n {
        cx.at.push(i);
        let same_place = old
            .get(i)
            .and_then(Option::as_ref)
            .is_some_and(|row| (f.is)(state, &cx.at, &row.item));
        let mut key = None;
        let found = if same_place {
            Some((i, false))
        } else {
            let item = (f.item)(state, &cx.at);
            let by_item = by_item.get_or_insert_with(|| {
                old.iter()
                    .enumerate()
                    .filter_map(|(j, row)| Some((item_addr(&row.as_ref()?.item), j)))
                    .collect()
            });
            match by_item.get(&item_addr(&item)) {
                Some(&j) if old[j].is_some() => Some((j, false)),
                _ => {
                    // A new or changed item: the same key at the same place, or
                    // anywhere, or without keys the same place.
                    if let Some(k) = f.key {
                        cx.stats.evaluations += 1;
                        key = Some(Key::of(k(state, &cx.at)));
                    }
                    let hit = match &key {
                        Some(key) => {
                            if old
                                .get(i)
                                .and_then(Option::as_ref)
                                .is_some_and(|row| row.key.as_ref() == Some(key))
                            {
                                Some(i)
                            } else {
                                let by_key = by_key.get_or_insert_with(|| {
                                    old.iter()
                                        .enumerate()
                                        .filter_map(|(j, row)| {
                                            Some((row.as_ref()?.key.clone()?, j))
                                        })
                                        .collect()
                                });
                                by_key.get(key).copied().filter(|&j| old[j].is_some())
                            }
                        }
                        None => old.get(i).and_then(Option::as_ref).map(|_| i),
                    };
                    hit.map(|j| (j, true))
                }
            }
        };
        cx.at.pop();
        match found {
            Some((j, changed)) => {
                let mut row = old[j].take().expect("each old row is taken once");
                let mut row_dirty = dirty;
                if changed {
                    cx.at.push(i);
                    row.item = (f.item)(state, &cx.at);
                    cx.at.pop();
                    row_dirty |= ITEM;
                    if key.is_some() {
                        row.key = key;
                    }
                }
                if j != i {
                    reshaped = true;
                    row_dirty |= INDEX;
                }
                reshaped |= update_row(f, &mut row, i, state, row_dirty, cx);
                next.push(row);
            }
            None => {
                reshaped = true;
                next.push(mount_row(f, i, key, state, cx));
            }
        }
    }
    for row in old.into_iter().flatten() {
        reshaped = true;
        for node in node_ids(&row.children) {
            cx.ops.push(Op::Remove { node });
        }
    }
    if reshaped {
        cx.layout = true;
    }
    *rows = next;
    reshaped
}

/// Visits every element in tree order.
fn walk<S>(lives: &[Live<S>], visit: &mut impl FnMut(&LiveElement<S>)) {
    for live in lives {
        match live {
            Live::Element(e) => {
                visit(e);
                walk(&e.children, visit);
            }
            Live::If { children, .. } => walk(children, visit),
            Live::For { rows, .. } => {
                for row in rows {
                    walk(&row.children, visit);
                }
            }
        }
    }
}

/// The first element that `hit`s, with the row index of each `for` it is in.
fn find<'a, S>(
    lives: &'a [Live<S>],
    hit: &mut impl FnMut(&LiveElement<S>) -> bool,
) -> Option<(&'a LiveElement<S>, Vec<usize>)> {
    fn go<'a, S>(
        lives: &'a [Live<S>],
        at: &mut Vec<usize>,
        hit: &mut impl FnMut(&LiveElement<S>) -> bool,
    ) -> Option<&'a LiveElement<S>> {
        for live in lives {
            let found = match live {
                Live::Element(e) => {
                    if hit(e) {
                        return Some(e);
                    }
                    go(&e.children, at, hit)
                }
                Live::If { children, .. } => go(children, at, hit),
                Live::For { rows, .. } => rows.iter().enumerate().find_map(|(i, row)| {
                    at.push(i);
                    let found = go(&row.children, at, hit);
                    if found.is_none() {
                        at.pop();
                    }
                    found
                }),
            };
            if found.is_some() {
                return found;
            }
        }
        None
    }
    let mut at = Vec::new();
    go(lives, &mut at, hit).map(|e| (e, at))
}

fn element_mut<S>(lives: &mut [Live<S>], node: u32) -> Option<&mut LiveElement<S>> {
    lives.iter_mut().find_map(|live| match live {
        Live::Element(e) => {
            if e.node == node {
                Some(e)
            } else {
                element_mut(&mut e.children, node)
            }
        }
        Live::If { children, .. } => element_mut(children, node),
        Live::For { rows, .. } => rows
            .iter_mut()
            .find_map(|row| element_mut(&mut row.children, node)),
    })
}
