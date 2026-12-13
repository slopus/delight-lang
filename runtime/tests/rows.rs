//! Keyed rows: a change to one item touches one row, and a reorder sends one
//! `children` op and nothing else.

use delight_runtime::{
    App, Element, Event, For, ITEM, Kind, List, Op, Prop, Source, Template, Ui, Value,
};

#[derive(Clone, Debug, PartialEq)]
struct Post {
    id: i64,
    title: String,
    likes: i64,
}

#[derive(Clone, Debug, PartialEq)]
struct State {
    posts: List<Post>,
    draft: String,
}

/// list reorderable: true -> reorder
///   for post in posts, key: post.id
///     row
///       text post.title
///       button "♥ {post.likes}" -> post.likes += 1
/// field draft
struct Feed;

fn post<'a>(s: &'a State, at: &[usize]) -> &'a Post {
    s.posts.row(at[0])
}

impl App for Feed {
    type State = State;
    const NAME: &'static str = "Feed";

    fn init() -> State {
        State {
            posts: (0..5)
                .map(|i| Post {
                    id: i,
                    title: format!("Post {i}"),
                    likes: 10 - i,
                })
                .collect(),
            draft: String::new(),
        }
    }

    fn changed(old: &State, new: &State) -> u64 {
        (old.posts != new.posts) as u64 | ((old.draft != new.draft) as u64) << 1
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
                            eval: |s, at| Value::Str(post(s, at).title.clone()),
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
        vec![Template::Element(Element::new(
            Kind::Column,
            vec![],
            vec![
                Template::Element(Element {
                    id: Some("posts"),
                    on_move: Some(|s, _, from, to| s.posts = s.posts.clone().moved(from, to)),
                    ..Element::new(
                        Kind::List,
                        vec![(Prop::Reorderable, Source::Const(Value::Bool(true)))],
                        vec![Template::For(For {
                            mask: 0b1,
                            len: |s, _| s.posts.len(),
                            item: |s, at| s.posts.item(at[0]),
                            is: |s, at, item| s.posts.is_item(at[0], item),
                            key: Some(|s, at| Value::Int(post(s, at).id)),
                            body: vec![Template::Element(row)],
                        })],
                    )
                }),
                Template::Element(Element {
                    id: Some("draft"),
                    bind: Some(|s, _, text| s.draft = text),
                    ..Element::new(
                        Kind::Field,
                        vec![(
                            Prop::Value,
                            Source::Dyn {
                                mask: 0b10,
                                eval: |s, _| Value::Str(s.draft.clone()),
                            },
                        )],
                        vec![],
                    )
                }),
            ],
        ))]
    }
}

/// The node ids of the list's rows: list is node 2, each row is 3 nodes.
const LIST: u32 = 2;

fn rows(ids: &[u32]) -> Op {
    Op::Children {
        node: LIST,
        children: ids.to_vec(),
    }
}

#[test]
fn rows_mount_in_order() {
    let mut ui = Ui::<Feed>::new();
    let ops = ui.take_ops();
    assert!(ops.contains(&rows(&[3, 6, 9, 12, 15])));
    assert!(ops.contains(&Op::Create {
        node: LIST,
        kind: Kind::List,
        tappable: false
    }));
}

#[test]
fn a_sort_sends_one_children_op_and_evaluates_nothing() {
    let mut ui = Ui::<Feed>::new();
    ui.take_ops();
    let before = ui.stats();
    ui.set(|s| s.posts = s.posts.clone().sorted_by(|p| p.likes, false));
    assert_eq!(ui.take_ops(), vec![rows(&[15, 12, 9, 6, 3])]);
    assert_eq!(ui.stats().evaluations, before.evaluations);
    assert_eq!(ui.stats().mounts, before.mounts);
}

#[test]
fn a_like_touches_one_row() {
    let mut ui = Ui::<Feed>::new();
    ui.take_ops();
    let before = ui.stats().evaluations;
    // The like button of the third row is node 11.
    assert!(ui.tap_node(11));
    assert_eq!(
        ui.take_ops(),
        vec![Op::Set {
            node: 11,
            prop: Prop::Content,
            value: Value::Str("♥ 9".into())
        }]
    );
    // That row's key, title and label.
    assert_eq!(ui.stats().evaluations - before, 3);
}

#[test]
fn inserts_and_removes_keep_the_other_rows() {
    let mut ui = Ui::<Feed>::new();
    ui.take_ops();
    ui.set(|s| {
        s.posts = s.posts.clone().removed_at(1).inserted(
            0,
            Post {
                id: 99,
                title: "New".into(),
                likes: 0,
            },
        )
    });
    let ops = ui.take_ops();
    assert!(ops.contains(&Op::Remove { node: 6 }));
    assert!(ops.contains(&Op::Create {
        node: 19,
        kind: Kind::Row,
        tappable: false
    }));
    assert_eq!(ops.last(), Some(&rows(&[19, 3, 9, 12, 15])));
    assert!(
        !ops.iter()
            .any(|op| matches!(op, Op::Set { node, .. } if *node < 19)),
        "{ops:?}"
    );
}

#[test]
fn a_changed_and_moved_item_keeps_its_row_by_key() {
    let mut ui = Ui::<Feed>::new();
    ui.take_ops();
    ui.set(|s| {
        s.posts.row_mut(4).title = "Edited".into();
        s.posts = s.posts.clone().moved(4, 0);
    });
    assert_eq!(
        ui.take_ops(),
        vec![
            Op::Set {
                node: 16,
                prop: Prop::Content,
                value: Value::Str("Edited".into())
            },
            rows(&[15, 3, 6, 9, 12]),
        ]
    );
}

#[test]
fn a_drop_moves_the_item_and_always_answers_with_the_order() {
    let mut ui = Ui::<Feed>::new();
    ui.take_ops();
    assert!(ui.event(&Event::Move {
        node: LIST,
        from: 0,
        to: 2
    }));
    assert_eq!(ui.take_ops(), vec![rows(&[6, 9, 3, 12, 15])]);
    assert_eq!(ui.state().posts.row(2).id, 0);
    // Out of range, or not a list.
    assert!(!ui.event(&Event::Move {
        node: LIST,
        from: 0,
        to: 5
    }));
    assert!(!ui.event(&Event::Move {
        node: 3,
        from: 0,
        to: 1
    }));
    // A move to the same place changes nothing, but the order still goes back.
    assert!(ui.event(&Event::Move {
        node: LIST,
        from: 1,
        to: 1
    }));
    assert_eq!(ui.take_ops(), vec![rows(&[6, 9, 3, 12, 15])]);
}

#[test]
fn typed_text_is_not_echoed() {
    let mut ui = Ui::<Feed>::new();
    ui.take_ops();
    let field = 18;
    assert!(ui.event(&Event::Text {
        node: field,
        value: "hello".into()
    }));
    assert_eq!(ui.state().draft, "hello");
    assert!(ui.take_ops().is_empty());
    // The app changing it sends it.
    ui.set(|s| s.draft.clear());
    assert_eq!(
        ui.take_ops(),
        vec![Op::Set {
            node: field,
            prop: Prop::Value,
            value: Value::Str(String::new())
        }]
    );
    assert!(ui.event(&Event::Submit { node: field }));
    assert!(!ui.event(&Event::Submit { node: 3 }));
    assert!(!ui.event(&Event::Text {
        node: 3,
        value: "x".into()
    }));
}
