//! Windowed lists: every row's id goes to the host, but only the rows in the
//! window have content. And nested `for`s, whose rows each read their own item.

use std::collections::{HashMap, HashSet};

use delight_runtime::{
    App, DEFAULT_WINDOW, Element, Event, For, ITEM, Kind, List, Op, Prop, Source, Template, Ui,
    Value, item_bit,
};

#[derive(Clone, Debug, PartialEq)]
struct Post {
    id: i64,
    likes: i64,
}

#[derive(Clone, Debug, PartialEq)]
struct State {
    posts: List<Post>,
}

const ROWS: i64 = 100;

/// list
///   for post in posts, key: post.id
///     row
///       text "Post {post.id}"
///       button "♥ {post.likes}" -> post.likes += 1
struct Feed;

fn post<'a>(s: &'a State, at: &[usize]) -> &'a Post {
    s.posts.row(at[0])
}

impl App for Feed {
    type State = State;
    const NAME: &'static str = "Feed";

    fn init() -> State {
        State {
            posts: (0..ROWS).map(|id| Post { id, likes: 0 }).collect(),
        }
    }

    fn changed(old: &State, new: &State) -> u64 {
        (old.posts != new.posts) as u64
    }

    fn view() -> Vec<Template<State>> {
        let row = Element::new(
            Kind::Row,
            vec![],
            vec![
                Template::Element(Element::new(
                    Kind::Text,
                    vec![(
                        Prop::Content,
                        Source::Dyn {
                            mask: ITEM,
                            eval: |s, at| Value::Str(format!("Post {}", post(s, at).id)),
                        },
                    )],
                    vec![],
                )),
                Template::Element(Element {
                    action: Some(|s, at| s.posts.row_mut(at[0]).likes += 1),
                    ..Element::new(
                        Kind::Button,
                        vec![(
                            Prop::Content,
                            Source::Dyn {
                                mask: ITEM,
                                eval: |s, at| Value::Str(format!("♥ {}", post(s, at).likes)),
                            },
                        )],
                        vec![],
                    )
                }),
            ],
        );
        vec![Template::Element(Element {
            id: Some("feed"),
            ..Element::new(
                Kind::List,
                vec![],
                vec![Template::For(For {
                    mask: 0b1,
                    len: |s, _| s.posts.len(),
                    item: |s, at| s.posts.item(at[0]),
                    is: |s, at, item| s.posts.is_item(at[0], item),
                    key: Some(|s, at| Value::Int(post(s, at).id)),
                    body: vec![Template::Element(row)],
                })],
            )
        })]
    }
}

const LIST: u32 = 1;

/// What a host keeps: the nodes it has, each list's children, and every text.
#[derive(Default)]
struct Host {
    nodes: HashMap<u32, Vec<u32>>,
    content: HashMap<u32, String>,
    rows: Vec<u32>,
}

impl Host {
    fn apply(&mut self, ops: &[Op]) {
        for op in ops {
            match op {
                Op::Create { node, .. } => {
                    assert!(
                        self.nodes.insert(*node, Vec::new()).is_none(),
                        "{node} created twice"
                    );
                }
                Op::Set {
                    node,
                    prop: Prop::Content,
                    value,
                } => {
                    assert!(self.nodes.contains_key(node), "set on missing {node}");
                    self.content.insert(*node, value.as_str());
                }
                Op::Set { node, .. } => assert!(self.nodes.contains_key(node)),
                Op::Children { node, children } => {
                    if *node == LIST {
                        self.rows = children.clone();
                    } else {
                        self.nodes.insert(*node, children.clone());
                    }
                }
                Op::Remove { node } => self.remove(*node),
            }
        }
    }

    fn remove(&mut self, node: u32) {
        let children = self
            .nodes
            .remove(&node)
            .expect("removed a node never created");
        self.content.remove(&node);
        for child in children {
            self.remove(child);
        }
    }

    /// The indices of the filled rows: those the host has a node for.
    fn filled(&self) -> Vec<usize> {
        (0..self.rows.len())
            .filter(|&i| self.nodes.contains_key(&self.rows[i]))
            .collect()
    }

    /// The title a filled row shows.
    fn title(&self, i: usize) -> &str {
        let text = self.nodes[&self.rows[i]][0];
        &self.content[&text]
    }

    fn label(&self, i: usize) -> &str {
        let button = self.nodes[&self.rows[i]][1];
        &self.content[&button]
    }
}

fn open() -> (Ui<Feed>, Host) {
    let mut ui = Ui::<Feed>::new();
    let mut host = Host::default();
    host.apply(&ui.take_ops());
    (ui, host)
}

fn window(ui: &mut Ui<Feed>, from: usize, to: usize) -> bool {
    ui.event(&Event::Window {
        node: LIST,
        from,
        to,
    })
}

fn creates(ops: &[Op]) -> usize {
    ops.iter()
        .filter(|op| matches!(op, Op::Create { .. }))
        .count()
}

fn removes(ops: &[Op]) -> HashSet<u32> {
    ops.iter()
        .filter_map(|op| match op {
            Op::Remove { node } => Some(*node),
            _ => None,
        })
        .collect()
}

fn range(from: usize, to: usize) -> Vec<usize> {
    (from..to).collect()
}

#[test]
fn opening_sends_every_id_and_fills_the_first_rows() {
    let (ui, host) = open();
    assert_eq!(host.rows.len(), ROWS as usize);
    assert_eq!(host.filled(), range(0, DEFAULT_WINDOW));
    assert_eq!(host.title(29), "Post 29");
    // The list and, for each filled row, the row and its two children.
    assert_eq!(ui.stats().mounts, 1 + 3 * DEFAULT_WINDOW as u64);
    assert!(ui.texts().contains(&"Post 29".into()));
    assert!(!ui.texts().contains(&"Post 30".into()));
}

#[test]
fn moving_the_window_fills_new_rows_and_drops_far_ones() {
    let (mut ui, mut host) = open();
    let rows = host.rows.clone();
    assert!(window(&mut ui, 40, 60));
    let ops = ui.take_ops();
    assert!(
        !ops.iter()
            .any(|op| matches!(op, Op::Children { node: LIST, .. })),
        "the order didn't change"
    );
    host.apply(&ops);
    assert_eq!(host.rows, rows);
    // 40..60 filled, 20..30 kept (within one window's length), 0..20 dropped.
    assert_eq!(host.filled(), [range(20, 30), range(40, 60)].concat());
    assert_eq!(creates(&ops), 3 * 20);
    assert_eq!(removes(&ops), rows[0..20].iter().copied().collect());
    assert_eq!(host.title(45), "Post 45");

    // Back to the top: the dropped rows come back with the same row ids.
    assert!(window(&mut ui, 0, 30));
    host.apply(&ui.take_ops());
    assert_eq!(host.rows, rows);
    assert_eq!(host.filled(), [range(0, 30), range(40, 60)].concat());
    assert_eq!(host.title(0), "Post 0");

    // The same window again changes nothing.
    assert!(window(&mut ui, 0, 30));
    assert!(ui.take_ops().is_empty());
}

#[test]
fn bad_windows_are_refused() {
    let (mut ui, _) = open();
    assert!(!window(&mut ui, 10, 5));
    assert!(!ui.event(&Event::Window {
        node: 2,
        from: 0,
        to: 10
    }));
    // Past the end is clamped: rows 90..100 are filled, and with a window that
    // long every other row is kept.
    let (mut ui, mut host) = open();
    assert!(window(&mut ui, 90, 200));
    let ops = ui.take_ops();
    assert_eq!(creates(&ops), 3 * 10);
    assert!(removes(&ops).is_empty());
    host.apply(&ops);
    assert_eq!(host.filled(), [range(0, 30), range(90, 100)].concat());
}

#[test]
fn a_sort_while_windowed_is_one_children_op_plus_the_window() {
    let (mut ui, mut host) = open();
    assert!(window(&mut ui, 50, 60));
    host.apply(&ui.take_ops());
    assert_eq!(host.filled(), range(50, 60));
    let before = ui.stats().evaluations;
    ui.set(|s| s.posts = s.posts.clone().sorted_by(|p| p.id, true));
    let ops = ui.take_ops();
    let children: Vec<&Op> = ops
        .iter()
        .filter(|op| matches!(op, Op::Children { node: LIST, .. }))
        .collect();
    assert_eq!(children.len(), 1);
    host.apply(&ops);
    // Posts 49..40 are now at 50..60 and fill the window; posts 50..59, which
    // were there, moved to 49..40, still within the kept rows 40..70.
    assert_eq!(host.title(50), "Post 49");
    assert_eq!(host.title(59), "Post 40");
    assert_eq!(host.title(40), "Post 59");
    assert_eq!(host.filled(), range(40, 60));
    assert_eq!(creates(&ops), 3 * 10);
    assert!(removes(&ops).is_empty());
    // Two evaluations for each filled row, and nothing for rows that moved.
    assert_eq!(ui.stats().evaluations - before, 2 * 10);

    // Moving down drops posts 59..40 at 40..60, which the sort brought there.
    assert!(window(&mut ui, 80, 90));
    let ops = ui.take_ops();
    host.apply(&ops);
    assert_eq!(host.filled(), range(80, 90));
    assert_eq!(removes(&ops).len(), 20);
    assert_eq!(host.title(80), "Post 19");
}

#[test]
fn an_unfilled_row_changes_for_free_and_shows_it_when_filled() {
    let (mut ui, mut host) = open();
    let before = ui.stats().evaluations;
    ui.set(|s| s.posts.row_mut(90).likes = 5);
    assert!(ui.take_ops().is_empty());
    // Its key, to know it's the same post.
    assert_eq!(ui.stats().evaluations - before, 1);
    assert!(window(&mut ui, 80, 100));
    host.apply(&ui.take_ops());
    assert_eq!(host.label(90), "♥ 5");
}

#[test]
fn a_like_on_a_filled_row_is_one_set() {
    let (mut ui, mut host) = open();
    let first = host.nodes[&host.rows[0]][1];
    assert!(window(&mut ui, 50, 60));
    host.apply(&ui.take_ops());
    let button = host.nodes[&host.rows[55]][1];
    let before = ui.stats().evaluations;
    assert!(ui.tap_node(button));
    assert_eq!(
        ui.take_ops(),
        vec![Op::Set {
            node: button,
            prop: Prop::Content,
            value: Value::Str("♥ 1".into())
        }]
    );
    // Its key, to know it's the same post, and its two texts.
    assert_eq!(ui.stats().evaluations - before, 3);
    // A dropped row's buttons are gone.
    assert!(!host.nodes.contains_key(&first));
    assert!(!ui.tap_node(first));
}

#[test]
fn removing_rows_takes_their_ids_out() {
    let (mut ui, mut host) = open();
    let (filled, unfilled) = (host.rows[3], host.rows[70]);
    ui.set(|s| s.posts = s.posts.clone().removed_at(70).removed_at(3));
    let ops = ui.take_ops();
    // A filled row is removed; an unfilled one was never created.
    assert_eq!(removes(&ops), HashSet::from([filled]));
    host.apply(&ops);
    assert_eq!(host.rows.len(), ROWS as usize - 2);
    assert!(!host.rows.contains(&filled) && !host.rows.contains(&unfilled));
    // Post 30 moved into the window, at 29, and is filled.
    assert_eq!(host.filled(), range(0, 30));
    assert_eq!(host.title(29), "Post 30");
}

/// column
///   for g in groups
///     column
///       text g.name
///       for item in g.items
///         text item
#[derive(Clone, Debug, PartialEq)]
struct Group {
    name: String,
    items: List<String>,
}

#[derive(Clone, Debug, PartialEq)]
struct Groups {
    groups: List<Group>,
}

struct Nested;

impl App for Nested {
    type State = Groups;
    const NAME: &'static str = "Nested";

    fn init() -> Groups {
        Groups {
            groups: (0..2)
                .map(|g| Group {
                    name: format!("G{g}"),
                    items: (0..3).map(|i| format!("{g}.{i}")).collect(),
                })
                .collect(),
        }
    }

    fn changed(old: &Groups, new: &Groups) -> u64 {
        (old.groups != new.groups) as u64
    }

    fn view() -> Vec<Template<Groups>> {
        let inner = For {
            mask: item_bit(0),
            len: |s: &Groups, at: &[usize]| s.groups.row(at[0]).items.len(),
            item: |s, at| s.groups.row(at[0]).items.item(at[1]),
            is: |s, at, it| s.groups.row(at[0]).items.is_item(at[1], it),
            key: None,
            body: vec![Template::Element(Element::new(
                Kind::Text,
                vec![(
                    Prop::Content,
                    Source::Dyn {
                        mask: item_bit(1),
                        eval: |s, at| Value::Str(s.groups.row(at[0]).items.row(at[1]).clone()),
                    },
                )],
                vec![],
            ))],
        };
        let group = Element::new(
            Kind::Column,
            vec![],
            vec![
                Template::Element(Element::new(
                    Kind::Text,
                    vec![(
                        Prop::Content,
                        Source::Dyn {
                            mask: item_bit(0),
                            eval: |s: &Groups, at| Value::Str(s.groups.row(at[0]).name.clone()),
                        },
                    )],
                    vec![],
                )),
                Template::For(inner),
            ],
        );
        vec![Template::Element(Element::new(
            Kind::Column,
            vec![],
            vec![Template::For(For {
                mask: 0b1,
                len: |s, _| s.groups.len(),
                item: |s, at| s.groups.item(at[0]),
                is: |s, at, it| s.groups.is_item(at[0], it),
                key: None,
                body: vec![Template::Element(group)],
            })],
        ))]
    }
}

#[test]
fn nested_rows_reevaluate_only_their_own_item() {
    let mut ui = Ui::<Nested>::new();
    ui.take_ops();
    let before = ui.stats().evaluations;
    ui.set(|s| *s.groups.row_mut(1).items.row_mut(2) = "changed".into());
    // The outer row's own text (its item changed), and the one inner row whose
    // item changed, not its siblings.
    assert_eq!(ui.stats().evaluations - before, 2);
    let ops = ui.take_ops();
    assert_eq!(ops.len(), 1, "{ops:?}");
    assert!(matches!(&ops[0], Op::Set { value: Value::Str(s), .. } if s == "changed"));
    assert!(ui.texts().contains(&"changed".into()));
}
