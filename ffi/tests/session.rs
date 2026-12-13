use delight_runtime::{App, Element, Kind, Prop, Source, Template, Ui, Value};

#[derive(Clone, Debug, PartialEq)]
struct State {
    count: i64,
}

struct One;

impl App for One {
    type State = State;
    const NAME: &'static str = "One";

    fn init() -> State {
        State { count: 0 }
    }

    fn changed(old: &State, new: &State) -> u64 {
        (old.count != new.count) as u64
    }

    fn view() -> Vec<Template<State>> {
        vec![Template::Element(Element {
            action: Some(|s, _| s.count += 1),
            ..Element::new(
                Kind::Button,
                vec![(
                    Prop::Content,
                    Source::Dyn {
                        mask: 1,
                        eval: |s, _| Value::Str(format!("{}", s.count)),
                    },
                )],
                vec![],
            )
        })]
    }
}

#[test]
fn a_host_reads_ops_and_taps() {
    let handle = delight_ffi::open(Box::new(Ui::<One>::new()));
    assert_ne!(handle, 0);
    let len = delight_ffi::ops_len(handle);
    let mut short = vec![0u8; len - 1];
    assert_eq!(
        delight_ffi::ops_copy(handle, &mut short),
        0,
        "a short buffer copies nothing"
    );
    let mut buf = vec![0u8; delight_ffi::ops_len(handle)];
    assert_eq!(
        delight_ffi::ops_copy(handle, &mut buf),
        len,
        "nothing was lost"
    );
    assert!(
        String::from_utf8(buf)
            .unwrap()
            .contains("\"kind\":\"button\"")
    );

    assert!(delight_ffi::tap(handle, 1));
    let mut buf = vec![0u8; delight_ffi::ops_len(handle)];
    delight_ffi::ops_copy(handle, &mut buf);
    assert_eq!(
        String::from_utf8(buf).unwrap(),
        "{\"op\":\"set\",\"node\":1,\"prop\":\"content\",\"value\":\"1\"}\n"
    );

    delight_ffi::close(handle);
    assert!(!delight_ffi::tap(handle, 1));
    assert_eq!(delight_ffi::ops_len(handle), 0);
}

#[test]
fn events_arrive_as_json_and_apps_open_by_name() {
    let apps: &[delight_ffi::Entry] = &[("One", delight_ffi::session::<One>)];
    assert_eq!(delight_ffi::open_named(b"Two", apps), 0);
    let handle = delight_ffi::open_named(b"One", apps);
    assert_ne!(handle, 0);
    delight_ffi::ops_len(handle);
    let mut buf = vec![0u8; delight_ffi::ops_len(handle)];
    delight_ffi::ops_copy(handle, &mut buf);

    assert!(delight_ffi::event(handle, br#"{"event":"tap","node":1}"#));
    assert!(!delight_ffi::event(handle, br#"{"event":"tap","node":99}"#));
    assert!(!delight_ffi::event(handle, b"not json"));
    let mut buf = vec![0u8; delight_ffi::ops_len(handle)];
    delight_ffi::ops_copy(handle, &mut buf);
    assert_eq!(
        String::from_utf8(buf).unwrap(),
        "{\"op\":\"set\",\"node\":1,\"prop\":\"content\",\"value\":\"1\"}\n"
    );
    delight_ffi::close(handle);
}
