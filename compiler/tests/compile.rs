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
fn handlers_fit_their_element() {
    let e = error(&app("  column\n    spacer -> count += 1\n"));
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
    assert!(
        e.contains("nothing tappable has id or text \"missing\""),
        "{e}"
    );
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

fn records(rest: &str) -> String {
    format!(
        "app T\n\ntype Item\n  id: Int\n  title: String\n  done: Bool = false\n\n\
         state items: [Item] = []\nstate n = 0\n\n{rest}"
    )
}

fn list_view(body: &str) -> String {
    records(&format!("view\n  column\n{body}\n"))
}

#[test]
fn records_are_checked() {
    let e = error(&records("state x = Item(id: 1)\nview\n  column\n"));
    assert!(
        e.contains("`Item` needs `title`, which has no default"),
        "{e}"
    );
    let e = error(&records(
        "state x = Item(id: 1, title: \"a\", size: 2)\nview\n  column\n",
    ));
    assert!(e.contains("`Item` has no field `size`"), "{e}");
    let e = error(&records("state x = Item(1, \"a\")\nview\n  column\n"));
    assert!(e.contains("name each field"), "{e}");
    let e = error(&list_view("    text items[0].name"));
    assert!(e.contains("`Item` has no field `name`"), "{e}");
    let e = error("app T\ntype Node\n  next: Node\nview\n  column\n");
    assert!(e.contains("`Node` contains itself"), "{e}");
}

#[test]
fn lists_are_checked() {
    let e = error("app T\nstate xs = []\nview\n  column\n");
    assert!(e.contains("an empty list needs a type"), "{e}");
    let e = error("app T\nstate xs = [1, \"a\"]\nview\n  column\n");
    assert!(e.contains("expected Int, found String"), "{e}");
    let e = error(&list_view("    button \"a\" -> items = items.add(3)"));
    assert!(e.contains("expected Item, found Int"), "{e}");
    let e = error(&list_view("    button \"a\" -> items = items.sortBy(size)"));
    assert!(e.contains("`Item` has no field `size`"), "{e}");
    let e = error(&list_view("    button \"a\" -> items = items.reverse()"));
    assert!(e.contains("lists have no `reverse`"), "{e}");
    let e = error(&list_view("    button \"a\" -> items.count = 2"));
    assert!(e.contains("`count` can't be changed"), "{e}");
}

#[test]
fn pure_fns_read_no_state() {
    let e = error(&records(
        "view\n  column\nfn twice(x: Int): Int = x * 2 + n\n",
    ));
    assert!(e.contains("`n` is a state; this can't read state"), "{e}");
    let e = error(&records(
        "view\n  column\n    button \"a\" -> twice(2)\nfn twice(x: Int): Int = x * 2\n",
    ));
    assert!(e.contains("only makes a value"), "{e}");
    let e = error(&records(
        "view\n  column\n    text \"{bump()}\"\nfn bump -> n += 1\n",
    ));
    assert!(
        e.contains("`bump` changes state, so it is a statement"),
        "{e}"
    );
    let e = error(&records("view\n  column\nfn set(x: Int) -> x = 2\n"));
    assert!(
        e.contains("`x` is a value here; it can't be changed"),
        "{e}"
    );
}

#[test]
fn rows_are_checked() {
    let e = error(&list_view(
        "    for item, i in items, key: i\n      text item.title",
    ));
    assert!(e.contains("a key comes from the item alone"), "{e}");
    let e = error(&list_view(
        "    for item in items, key: item.done\n      text item.title",
    ));
    assert!(e.contains("a key is an Int or a String, found Bool"), "{e}");
    let e = error(&list_view("    for n in items\n      text \"a\""));
    assert!(e.contains("`n` is already a state"), "{e}");
    let e = error(&list_view("    for item in n\n      text \"a\""));
    assert!(e.contains("expected a list, found Int"), "{e}");
    let e = error(&list_view("    field \"fixed\""));
    assert!(e.contains("a field edits a place"), "{e}");
}

#[test]
fn reorderable_lists_need_a_move_fn_and_one_row_per_item() {
    let e = error(&list_view(
        "    list reorderable: true\n      for item in items\n        text item.title",
    ));
    assert!(e.contains("a reorderable list needs `->`"), "{e}");
    let e = error(&records(
        "view\n  list reorderable: true -> go\n    for item in items\n      text item.title\nfn go -> n = 1\n",
    ));
    assert!(e.contains("takes `(from: Int, to: Int)`"), "{e}");
    let e = error(&records(
        "view\n  list reorderable: true -> go\n    for item in items\n      text item.title\n      text \"x\"\n\
         fn go(a: Int, b: Int) -> items = items.move(a, b)\n",
    ));
    assert!(e.contains("one `for` with one element per item"), "{e}");
}

#[test]
fn test_commands_name_real_elements() {
    let source = list_view("    field n2\n");
    let e = error(&source);
    assert!(e.contains("`n2` is not a state"), "{e}");
    let e = error(&records(
        "state d = \"\"\nview\n  column\n    field d, id: f\ntest \"t\"\n  enter \"g\", \"x\"\n",
    ));
    assert!(e.contains("no field has id \"g\""), "{e}");
    let e = error(&records(
        "view\n  column\n    text \"a\", id: l\ntest \"t\"\n  move \"l\", 0, 1\n",
    ));
    assert!(e.contains("no list has id \"l\""), "{e}");
}

#[test]
fn rows_read_their_item_not_the_list() {
    let compiled = compile(
        &list_view(
            "    for item in items, key: item.id\n      text item.title\n      text \"{n}\"",
        ),
        "t.dl",
    )
    .unwrap();
    let item = format!(
        "mask: {:#b}, eval: |s: &State, at: &[usize]| Value::Str((*s.items.row(at[0])).title.clone())",
        1u64 << 56
    );
    assert!(compiled.rust.contains(&item), "{}", compiled.rust);
    assert!(compiled.rust.contains("Source::Dyn { mask: 0b10,"));
    assert!(compiled.rust.contains("mask: 0b1,\n"));
}

#[test]
fn nested_rows_have_their_own_item_bits() {
    let compiled = compile(
        &records(
            "type Group\n  items: [Item]\nstate groups: [Group] = []\n\
             view\n  column\n    for g in groups\n      for item in g.items\n        \
             text item.title\n        text \"{g.items.count}\"\n",
        ),
        "t.dl",
    )
    .unwrap();
    let (outer, inner) = (1u64 << 56, 1u64 << 58);
    // The inner `for` reads the outer item; its rows' title reads the inner one.
    assert!(compiled.rust.contains(&format!("mask: {outer:#b},\n")));
    assert!(
        compiled
            .rust
            .contains(&format!("Source::Dyn {{ mask: {inner:#b},")),
        "{}",
        compiled.rust
    );
    assert!(
        compiled
            .rust
            .contains(&format!("Source::Dyn {{ mask: {outer:#b},"))
    );
}

#[test]
fn fors_nest_four_deep() {
    let mut view = String::from("view\n  column\n");
    let mut list = "groups".to_string();
    for depth in 0..5 {
        let pad = "  ".repeat(depth + 2);
        view += &format!("{pad}for x{depth} in {list}\n");
        list = "[1, 2]".to_string();
    }
    view += &format!("{}text \"a\"\n", "  ".repeat(7));
    let e = error(&records(&format!("state groups = [1]\n{view}")));
    assert!(e.contains("`for`s nest at most 4 deep"), "{e}");
}
