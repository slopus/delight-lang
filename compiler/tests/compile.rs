use delight::compile;

fn error(source: &str) -> String {
    match compile(source, "t.dl") {
        Ok(_) => panic!("compiled, but should not have:\n{source}"),
        Err(e) => e.to_string(),
    }
}

fn app(view: &str) -> String {
    format!("app T\n\nstate count = 0\nstate name = \"x\"\n\nview\n{view}\nfn reset -> count = 0\n")
}

#[test]
fn the_counter_example_compiles() {
    let source = include_str!("../../examples/counter.dl");
    let compiled = compile(source, "counter.dl").unwrap();
    assert_eq!(compiled.app_name, "Counter");
    assert!(compiled.rust.contains("#![forbid(unsafe_code)]"));
}

#[test]
fn dynamic_properties_carry_the_mask_of_what_they_read() {
    let compiled = compile(
        &app("  column\n    text \"{count}\"\n    text name\n    text \"fixed\"\n"),
        "t.dl",
    )
    .unwrap();
    assert!(compiled.rust.contains("Source::Dyn { mask: 0b1,"));
    assert!(compiled.rust.contains("Source::Dyn { mask: 0b10,"));
    assert!(
        compiled
            .rust
            .contains("Source::Const(Value::Str(String::from(\"fixed\")))")
    );
}

#[test]
fn statements_stay_out_of_views() {
    let e = error(&app("  column\n    count = 1\n"));
    assert!(e.contains("a view holds elements only"), "{e}");
}

#[test]
fn elements_stay_out_of_fns() {
    let e = error("app T\nstate count = 0\nview\n  column\nfn f -> text \"hi\"\n");
    assert!(e.contains("`text` is an element"), "{e}");
}

#[test]
fn handlers_belong_to_buttons() {
    let e = error(&app("  column\n    text \"a\" -> count += 1\n"));
    assert!(e.contains("takes no `->` handler"), "{e}");
    let e = error(&app("  column\n    button \"a\"\n"));
    assert!(e.contains("needs `->`"), "{e}");
}

#[test]
fn tokens_are_checked_per_property() {
    let e = error(&app("  column\n    text \"a\", font: red\n"));
    assert!(e.contains("`red` is not a font"), "{e}");
    let e = error(&app(
        "  column\n    text \"a\", color: count > 0 ? green : bogus\n",
    ));
    assert!(e.contains("unknown name `bogus`"), "{e}");
    let e = error(&app("  column gap: \"wide\"\n"));
    assert!(e.contains("expected Int, found String"), "{e}");
}

#[test]
fn types_are_checked() {
    let e = error(&app("  column\n    button \"a\" -> count = name\n"));
    assert!(e.contains("expected Int, found String"), "{e}");
    let e = error(&app("  column\n    button \"a\" -> name -= 1\n"));
    assert!(e.contains("expected String, found Int"), "{e}");
    let e = error(&app("  column\n    if count\n      text \"a\"\n"));
    assert!(e.contains("expected Bool, found Int"), "{e}");
}

#[test]
fn tests_tap_buttons_that_exist() {
    let source = format!(
        "{}test \"t\"\n  tap \"missing\"\n",
        app("  column\n    button \"a\" -> reset\n")
    );
    let e = error(&source);
    assert!(e.contains("no button has id or label \"missing\""), "{e}");
}

#[test]
fn errors_point_at_the_line() {
    let e = error(&app("  column\n    blink \"a\"\n"));
    assert!(e.starts_with("8:5: unknown element `blink`"), "{e}");
}

#[test]
fn indentation_must_match_a_block() {
    let e = error("app T\nview\n    column\n  text \"a\"\n");
    assert!(e.contains("indentation matches no outer block"), "{e}");
}
