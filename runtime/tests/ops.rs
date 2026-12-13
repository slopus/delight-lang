use delight_runtime::{App, Element, Kind, Op, Prop, Source, Template, Ui, Value};

#[derive(Clone, Debug, PartialEq)]
struct State {
    count: i64,
    name: String,
}

/// column
///   text "Count: {count}"
///   text name
///   button "+" -> count += 1
///   if count > 1
///     text "big"
struct Counter;

fn element(
    kind: Kind,
    props: Vec<(Prop, Source<State>)>,
    action: Option<fn(&mut State)>,
) -> Template<State> {
    Template::Element(Element {
        kind,
        id: None,
        props,
        action,
        children: vec![],
    })
}

impl App for Counter {
    type State = State;
    const NAME: &'static str = "Counter";

    fn init() -> State {
        State {
            count: 0,
            name: "a".into(),
        }
    }

    fn changed(old: &State, new: &State) -> u64 {
        (old.count != new.count) as u64 | ((old.name != new.name) as u64) << 1
    }

    fn view() -> Vec<Template<State>> {
        vec![Template::Element(Element {
            kind: Kind::Column,
            id: None,
            props: vec![(Prop::Gap, Source::Const(Value::Int(8)))],
            action: None,
            children: vec![
                element(
                    Kind::Text,
                    vec![(
                        Prop::Content,
                        Source::Dyn {
                            mask: 0b1,
                            eval: |s| Value::Str(format!("Count: {}", s.count)),
                        },
                    )],
                    None,
                ),
                element(
                    Kind::Text,
                    vec![(
                        Prop::Content,
                        Source::Dyn {
                            mask: 0b10,
                            eval: |s| Value::Str(s.name.clone()),
                        },
                    )],
                    None,
                ),
                element(
                    Kind::Button,
                    vec![(Prop::Content, Source::Const(Value::Str("+".into())))],
                    Some(|s| s.count += 1),
                ),
                Template::If {
                    mask: 0b1,
                    cond: |s| s.count > 1,
                    then: vec![element(
                        Kind::Text,
                        vec![(Prop::Content, Source::Const(Value::Str("big".into())))],
                        None,
                    )],
                    otherwise: vec![],
                },
            ],
        })]
    }
}

fn set(node: u32, prop: Prop, value: Value) -> Op {
    Op::Set { node, prop, value }
}

#[test]
fn the_first_batch_is_the_whole_tree() {
    let mut ui = Ui::<Counter>::new();
    let ops = ui.take_ops();
    assert_eq!(
        ops.first(),
        Some(&Op::Create {
            node: 1,
            kind: Kind::Column,
            tappable: false
        })
    );
    assert!(ops.contains(&Op::Create {
        node: 4,
        kind: Kind::Button,
        tappable: true
    }));
    assert!(ops.contains(&Op::Children {
        node: 1,
        children: vec![2, 3, 4]
    }));
    assert_eq!(
        ops.last(),
        Some(&Op::Children {
            node: 0,
            children: vec![1]
        })
    );
    assert!(ui.take_ops().is_empty());
}

#[test]
fn a_change_sends_only_what_read_it() {
    let mut ui = Ui::<Counter>::new();
    ui.take_ops();
    let before = ui.stats().evaluations;
    assert!(ui.tap_node(4));
    assert_eq!(
        ui.take_ops(),
        vec![set(2, Prop::Content, Value::Str("Count: 1".into()))]
    );
    // The count text and the condition: the name text is never evaluated.
    assert_eq!(ui.stats().evaluations - before, 2);
}

#[test]
fn an_unchanged_value_sends_nothing() {
    let mut ui = Ui::<Counter>::new();
    ui.take_ops();
    ui.set(|s| s.name = "a".into());
    assert!(ui.take_ops().is_empty());
}

#[test]
fn a_condition_flip_replaces_its_branch() {
    let mut ui = Ui::<Counter>::new();
    ui.tap("+").unwrap();
    ui.take_ops();
    ui.tap("+").unwrap();
    assert_eq!(
        ui.take_ops(),
        vec![
            set(2, Prop::Content, Value::Str("Count: 2".into())),
            Op::Create {
                node: 5,
                kind: Kind::Text,
                tappable: false
            },
            set(5, Prop::Content, Value::Str("big".into())),
            Op::Children {
                node: 1,
                children: vec![2, 3, 4, 5]
            },
        ]
    );
    ui.set(|s| s.count = 0);
    assert_eq!(
        ui.take_ops(),
        vec![
            set(2, Prop::Content, Value::Str("Count: 0".into())),
            Op::Remove { node: 5 },
            Op::Children {
                node: 1,
                children: vec![2, 3, 4]
            },
        ]
    );
}

#[test]
fn ops_encode_as_json_lines() {
    let text = delight_runtime::encode_ops(&[
        Op::Create {
            node: 1,
            kind: Kind::Text,
            tappable: false,
        },
        set(1, Prop::Content, Value::Str("say \"hi\"\n".into())),
        Op::Children {
            node: 0,
            children: vec![1],
        },
        Op::Remove { node: 1 },
    ]);
    assert_eq!(
        text,
        "{\"op\":\"create\",\"node\":1,\"kind\":\"text\",\"tappable\":false}\n\
         {\"op\":\"set\",\"node\":1,\"prop\":\"content\",\"value\":\"say \\\"hi\\\"\\n\"}\n\
         {\"op\":\"children\",\"node\":0,\"children\":[1]}\n\
         {\"op\":\"remove\",\"node\":1}\n"
    );
}
