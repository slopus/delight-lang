//! Every mistake a user can make is reported with a stable code at the right
//! place. Each case marks the expected code on the line it is reported.

fn codes(src: &str) -> Vec<(usize, String)> {
    let output = delight::compile(src, &delight::builtin());
    output
        .diagnostics
        .iter()
        .map(|d| (d.range.start.line, d.code.clone()))
        .collect()
}

/// `src` with `#> code` markers after the lines that must report `code`
/// (several per line, space-separated). No other diagnostics may appear.
fn check(src: &str) {
    let mut expected = Vec::new();
    let mut clean = String::new();
    for (i, line) in src.lines().enumerate() {
        let (code, marks) = line.split_once("#>").unwrap_or((line, ""));
        for mark in marks.split_whitespace() {
            expected.push((i + 1, mark.to_string()));
        }
        clean.push_str(code);
        clean.push('\n');
    }
    let mut actual = codes(&clean);
    actual.sort();
    expected.sort();
    assert_eq!(actual, expected, "\n{clean}");
}

const PRELUDE: &str = "use \"delight/api\"\nuse \"delight/store\"\n";

#[test]
fn host() {
    check(
        r#"use "delight/api"
use "delight/nope" #> host.unknown-module
use "delight/api" #> host.duplicate-use
api a { }
api a { } #> host.duplicate-block
ui main { } #> host.unknown-keyword
api b { #> syntax.missing
"#,
    );
}

#[test]
fn syntax_inside_a_block() {
    check(&format!(
        "{PRELUDE}api a {{
  type T {{ a String }} #> syntax.unexpected
}}
"
    ));
}

#[test]
fn api_types() {
    check(&format!(
        "{PRELUDE}api a {{
  type T {{
    a: Strng #> type.unknown
    a: Int #> api.duplicate
    m: Map<String> #> type.arity
    p: Page #> type.arity
    s: Size = xl #> api.default
    n: Int = \"x\" #> api.default
    o: Int? = null
    x: String @nope #> attribute.unknown
  }}
  type Page<T> {{ items: [T] }}
  enum Size {{ s, m }}
  enum Dup {{ a, b = \"a\" }} #> api.duplicate
  error Odd 200 {{ }} #> api.status
  type T = Int #> api.duplicate
}}
"
    ));
}

#[test]
fn api_endpoints() {
    check(&format!(
        "{PRELUDE}api a {{
  error Gone 410
  endpoint get: GET \"/x/{{id}}\" {{ #> api.path-param api.path-param
    path other: String
    body Int #> api.body-on-get
    returns Int
    errors Gone, Missing #> api.unknown-error
  }}
  endpoint same: GET \"/x/{{other}}\" {{ path other: String? returns Int }} #> api.duplicate-route api.path-optional
  endpoint none: DELETE \"/y\" {{ }} #> api.returns
  endpoint bad: POST \"z\" {{ returns 204 Int }} #> api.path api.status
  endpoint fail: POST \"/f\" {{ returns 404 }} #> api.status
}}
"
    ));
}

#[test]
fn store() {
    check(&format!(
        "{PRELUDE}api a {{
  type T {{ id: String }}
  endpoint list: GET \"/t\" {{ returns [T] }}
  endpoint get: GET \"/t/{{id}}\" {{ path id: String returns T }}
}}
store s {{
  state n: Int #> store.state-default
  state o: Int?
  state d: Int = n #> store.state-default
  eager me: api.a.T from api.a.list
  lazy all: [api.a.T] from api.a.lst #> link.unresolved
  lazy one(id: String): api.a.Tee from api.a.get(id) {{ stale: soon, color: red }} #> link.unresolved store.option-value store.unknown-option
  lazy orphan: Int from local #> store.never-synced store.endpoint
  lazy later: Int from api.a.T {{ sync: manual }} #> link.kind
  lazy all: Int from api.a.list #> store.duplicate
  mutation m(id: String) via api.a.get(id, q: nope) {{ invalidates: [one, n] }} #> store.unknown-name store.arguments store.data-ref
  screen S(id: String) {{
    needs: [one(id), me, later, all, nothing] #> store.needs-eager store.needs-manual store.data-ref
    prefetch: one(id: 1, x: 2) #> store.arguments
  }}
}}
"
    ));
}
