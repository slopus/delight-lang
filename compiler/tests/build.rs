//! Programs that stress the emitter: their generated Rust must compile, and their
//! tests must pass. A failure here is a compiler bug.

use std::process::Command;

fn passes(name: &str, source: &str) {
    let dir = std::env::temp_dir().join(format!("delight-build-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join(format!("{name}.dl"));
    std::fs::write(&path, source).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_delight"))
        .arg("test")
        .arg(&path)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{name} failed:\n{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn nested_rows_indexes_and_comprehensions() {
    passes(
        "nested",
        r#"app Nested

type Tag
  name: String
  on: Bool = false

type Card
  id: Int
  tags: [Tag]
  scores: [Int] = []

state cards: [Card] = [card(i) for i in range(0, 3)]
state pick = 0
state words: [String] = ["a", "b"]

view
  column
    for card, i in cards, key: card.id
      column
        text "{i}: {card.tags.count} tags, {card.scores.count} scores"
        for tag in card.tags
          button tag.name, id: tag -> tag.on = !tag.on; card.scores = card.scores.add(i)
        button "drop", id: drop -> cards = cards.removeAt(i)
    for w, j in words
      text "{j}{w}"
    field words[pick], id: word

fn card(i: Int): Card = Card(id: i, tags: [Tag(name: "t{i}{k}") for k in range(0, 2)])

fn touch(i: Int, k: Int) -> cards[i].tags[k].on = true; cards[pick + i].scores = cards[i].scores.add(cards.count)

test "nested places change"
  tap "tag"
  expect cards[0].tags[0].on
  expect cards[0].scores == [0]
  touch(2, 1)
  expect cards[2].tags[1].on
  expect cards[2].scores[0] == 3
  expect_text "0: 2 tags, 1 scores"
  tap "drop"
  expect cards.count == 2
  expect cards[0].id == 1
  enter "word", "z"
  expect words == ["z", "b"]
  expect_text "0z"
  expect cards.indexOf(id: 2) == 1
  expect cards[0].tags.count(on: true) == 0
"#,
    );
}
