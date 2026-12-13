use crate::{App, Event, Kind, Op, Prop, Source, Template, Value};

/// A mounted element: its node id, resolved properties and children.
pub struct LiveElement<S> {
    pub node: u32,
    pub kind: Kind,
    pub id: Option<&'static str>,
    pub props: Vec<(Prop, Value)>,
    pub action: Option<fn(&mut S)>,
    pub children: Vec<Live<S>>,
    /// The state this element and everything under it reads.
    deep: u64,
}

impl<S> LiveElement<S> {
    pub fn prop(&self, prop: Prop) -> Option<&Value> {
        self.props.iter().find(|(p, _)| *p == prop).map(|(_, v)| v)
    }
}

pub enum Live<S> {
    Element(LiveElement<S>),
    If {
        branch: bool,
        children: Vec<Live<S>>,
        deep: u64,
    },
}

/// Counters that show how much work updates did.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Stats {
    /// Dynamic properties and conditions evaluated, mounting included.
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

    /// Taps the button with this id, or else the first button with this label.
    pub fn tap(&mut self, target: &str) -> Result<(), String> {
        let action = find_action(&self.roots, |e| e.id == Some(target))
            .or_else(|| {
                find_action(&self.roots, |e| {
                    e.prop(Prop::Content).is_some_and(|v| v.as_str() == target)
                })
            })
            .ok_or_else(|| format!("no button `{target}`"))?;
        self.set(action);
        Ok(())
    }

    /// Taps the button a host shows as `node`. Returns false when it is gone.
    pub fn tap_node(&mut self, node: u32) -> bool {
        match find_action(&self.roots, |e| e.node == node) {
            Some(action) => {
                self.set(action);
                true
            }
            None => false,
        }
    }

    /// Handles one event from a host. Returns false when its node is gone or the
    /// event doesn't fit it.
    pub fn event(&mut self, event: &Event) -> bool {
        match event {
            Event::Tap { node } => self.tap_node(*node),
            Event::Text { .. } | Event::Submit { .. } | Event::Move { .. } => false,
        }
    }

    /// Every button, as (id, label), in tree order.
    pub fn buttons(&self) -> Vec<(Option<&'static str>, String)> {
        let mut out = Vec::new();
        walk(&self.roots, &mut |e| {
            if e.kind == Kind::Button {
                out.push((
                    e.id,
                    e.prop(Prop::Content).map(Value::as_str).unwrap_or_default(),
                ));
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
                tappable: e.action.is_some(),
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
                        (*prop, eval(state))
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
            let branch = cond(state);
            let children = mount_all(if branch { then } else { otherwise }, state, cx);
            let deep = mask | deep_of(&children);
            Live::If {
                branch,
                children,
                deep,
            }
        }
    }
}

fn deep_of<S>(lives: &[Live<S>]) -> u64 {
    lives.iter().fold(0, |acc, live| {
        acc | match live {
            Live::Element(e) => e.deep,
            Live::If { deep, .. } => *deep,
        }
    })
}

/// The node ids of a child list, with conditional blocks spliced in.
fn node_ids<S>(lives: &[Live<S>]) -> Vec<u32> {
    let mut out = Vec::new();
    for live in lives {
        match live {
            Live::Element(e) => out.push(e.node),
            Live::If { children, .. } => out.extend(node_ids(children)),
        }
    }
    out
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
                    let next = eval(state);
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
                let next = cond(state);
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
        _ => unreachable!("live tree mirrors its templates"),
    }
}

fn walk<S>(lives: &[Live<S>], visit: &mut impl FnMut(&LiveElement<S>)) {
    for live in lives {
        match live {
            Live::Element(e) => {
                visit(e);
                walk(&e.children, visit);
            }
            Live::If { children, .. } => walk(children, visit),
        }
    }
}

fn find_action<S>(lives: &[Live<S>], hit: impl Fn(&LiveElement<S>) -> bool) -> Option<fn(&mut S)> {
    let mut found = None;
    walk(lives, &mut |e| {
        if found.is_none() && e.kind == Kind::Button && hit(e) {
            found = e.action;
        }
    });
    found
}
