// Every mistake the DSL catches. `#> code` marks one expected on that line,
// and `#> code(text)` also says which text it points at.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';

const dir = import.meta.dirname;

function check(body: string, block = ''): void {
  const expected: { at: string; code: string; text: string | undefined }[] = [];
  const clean = `use "./ui"\nui app {${block}\n${body}}\n`
    .split('\n')
    .map((line, i) => {
      const [code, marks = ''] = line.split('#>');
      for (const [, name, text] of marks.matchAll(/([a-z-]+)(?:\((.*?)\)(?= [a-z-]+(?:\(|$)|$))?/g)) {
        expected.push({ at: `${i + 1}`, code: name!, text });
      }
      return code!;
    });
  const actual = compile(clean.join('\n'), { file: `${dir}/test.delight` }).diagnostics.map(({ code, message, range }) => {
    const line = clean[range.start.line - 1]!;
    const end = range.end.line === range.start.line ? range.end.column - 1 : undefined;
    return { at: `${range.start.line}`, code, text: line.slice(range.start.column - 1, end), message };
  });
  const key = (d: { at: string; code: string }) => `${d.at}:${d.code}`;
  assert.deepEqual(actual.map(key).sort(), expected.map(key).sort(), JSON.stringify(actual, null, 1));
  for (const e of expected) {
    if (e.text === undefined) continue;
    const found = actual.filter((a) => key(a) === key(e)).map((a) => a.text);
    assert.ok(found.includes(e.text), `${key(e)} points at ${JSON.stringify(found)}, not ${e.text}`);
  }
}

const theme = `theme { accent: "#AA0000" dark "#FFAAAA", danger: "#AA0000" dark "#FFAAAA", text: "#000000" dark "#FFFFFF", muted: "#555555" dark "#AAAAAA", surface: "#FFFFFF" dark "#000000", spacing: 8, corner: 12 }`;
const layouts = `phone { tabs: bar, pages: push, forms: sheet, cards: column }
desktop { tabs: sidebar, pages: beside, forms: dialog, cards: grid }`;
const base = ` ${theme} ${layouts.replace('\n', ' ')}`;

/** A complete list, to make one part of it wrong. */
const states = `loading: "Loading" empty: "None" failed: "Failed"`;

test('a list says what it shows while loading, when empty, when it failed and when nothing matches', () => {
  check(`
  screen Home "Home" icon home { show notes show found }
  thing Note named .text {
    text: Text "Text"
    row { }
    list notes "Notes" { } #> needs-loading(notes) needs-empty(notes) needs-failed(notes)
    list found "Found" { search: .text ${states} } #> needs-unmatched(found)
  }
`, base);
});

test('a page says what it shows while loading, when it failed and when the thing is gone', () => {
  check(`
  screen Home "Home" icon home { show notes }
  thing Note named .text {
    text: Text "Text"
    row { opens: note }
    list notes "Notes" { ${states} }
    page note { facts: .text } #> needs-loading(note) needs-failed(note) needs-gone(note)
  }
`, base);
});

test('an action says what to tell people when it fails, and asks before it destroys', () => {
  check(`
  screen Home "Home" icon home { button "Clear" sends clear show notes }
  command clear destroys { } #> needs-failed(clear) needs-confirm(clear)
  thing Note named .text {
    text: Text "Text"
    row { button "Pin" sends pin button "Delete" sends remove }
    list notes "Notes" { ${states} }
    action pin { } #> needs-failed(pin)
    action remove destroys { failed: "Not deleted" } #> needs-confirm(remove)
  }
`, base);
});

test('everything has a label', () => {
  check(`
  screen Home "Home" icon home {
    primary icon add opens write #> needs-label(primary icon add opens write)
    show notes
  }
  thing Note named .text {
    text: Text #> needs-label(text)
    row { }
    list notes "Notes" { loading: "Loading" failed: "Failed" empty: "None" button opens write } #> needs-label(button opens write)
    form write "Write" { submit "Save" sends save }
    action save { failed: "Not saved" }
  }
`, base);
});

test('names that are not declared, or are something else', () => {
  check(`
  screen Home "Home" icon home {
    show note #> wrong-kind(note)
    show nothing #> unresolved(nothing)
    show notes
    button "Read" opens note #> wrong-kind(note)
    button "Go" opens nowhere #> unresolved(nowhere)
    button "Save" sends save #> unresolved(save)
  }
  thing Note named .title { #> unresolved(title)
    text: Text "Text"
    kind: Kind "Kind" #> unresolved(Kind)
    about: Note "About" #> wrong-kind(Note)
    parent: one of thoughts "Parent" #> unresolved(thoughts)
    row { detail: .tex, opens: note } #> unresolved(tex)
    list notes "Notes" { loading: "Loading" failed: "Failed" empty: "None" button "Read" opens note } #> wrong-kind(note)
    page note {
      facts: .text .size #> unresolved(size)
      loading: "Loading" failed: "Failed" gone: "Gone"
      button "Write" opens write
    }
    form write "Write" { submit "Save" sends clear } #> wrong-kind(clear)
    action save { failed: "Not saved" } #> never-used(save)
  }
  thing Other named .text { text: Text "Text" row { button "Save" sends save } } #> unresolved(save)
  command clear { failed: "Not cleared" } #> never-used(clear)
`, base);
});

test('names declared twice', () => {
  check(`
  screen Home "Home" icon home { show notes }
  screen Home "Again" icon home { show notes } #> duplicate(Home)
  choice Kind { a "A", a "B" } #> duplicate(a)
  thing Kind named .text { text: Text "Text" } #> duplicate(Kind)
  thing Note named .text {
    text: Text "Text"
    text: Text "Text" #> duplicate(text)
    row { opens: notes } #> wrong-kind(notes)
    row { } #> duplicate(row { })
    list notes "Notes" { ${states} loading: "Again" } #> duplicate-key(loading: "Again")
    page notes { loading: "L" failed: "F" gone: "G" } #> duplicate(notes) never-used(notes)
  }
`, base);
});

test('a field used for what its type cannot do', () => {
  check(`
  choice Kind { a "A" }
  screen Home "Home" icon home { show notes }
  thing Note named .text {
    text: Text "Text"
    lines: [Text] "Lines"
    kinds: [Kind] "Kinds"
    photo: Image "Photo"
    row {
      picture: .text #> field-type(text)
      toggle .text sends save #> field-type(text)
      opens: note
    }
    list notes "Notes" {
      search: .text .kinds #> field-type(kinds)
      filter: .text #> field-type(text)
      group: .lines #> field-type(lines)
      unmatched: "None"
      ${states}
    }
    page note {
      picture: .lines #> field-type(lines)
      bullets: .text #> field-type(text)
      steps: .photo #> field-type(photo)
      button "Write" opens write
      loading: "Loading" failed: "Failed" gone: "Gone"
    }
    form write "Write" {
      skips: .text .lines #> needs-default(text) needs-default(lines)
      submit "Save" sends save
    }
    action save { failed: "Not saved" }
  }
`, base);
});

test('ranges and defaults that do not fit the type', () => {
  check(`
  choice Kind { a "A" }
  thing Note named .text {
    text: Text(..80) = "x" "Text"
    size: Number(1..5) = "big" "Size" #> default("big")
    lines: [Text](..3) = "x" "Lines" #> default("x")
    kind: Kind = 3 "Kind" #> default(3)
    best: Kind = a "Best"
    done: Bool(1..2) = false "Done" #> range(Bool(1..2))
    day: Date = 5 "Day" #> default(5)
  }
`, base);
});

test('parts that must be there, and one primary button', () => {
  check(`
  screen Home "Home" icon house { #> unknown-icon(house)
    primary "One" opens write
    primary "Two" opens write #> one-primary(primary)
    show notes
  }
  thing Note named .text { #> needs-row(Note)
    text: Text "Text"
    list notes "Notes" { ${states} }
    form write "Write" { } #> needs-submit(write)
  }
`, base);
});

test('what nothing leads to', () => {
  check(`
  thing Note named .text {
    text: Text "Text"
    row { }
    list notes "Notes" { ${states} } #> never-used(notes)
    page note { loading: "L" failed: "F" gone: "G" } #> never-used(note)
    form write "Write" { submit "Save" sends save } #> never-used(write)
    action save { failed: "Not saved" }
    action drop { failed: "Not dropped" } #> never-used(drop)
  }
  command clear { failed: "Not cleared" } #> never-used(clear)
`, base);
});

test('the theme and the layouts', () => {
  check('', ` ${theme} #> needs-layout`);
  check(`
  phone { tabs: bar, pages: push } #> needs-layout(phone { tabs: bar, pages: push })
  desktop { tabs: sidebar, pages: beside, forms: dialog, cards: grid }
`, ` ${theme}`);
  check(`${layouts.replace('\n', ' #> needs-theme\n')}
`);
  check(`
  theme {
    accent: "red" dark "#F00" #> needs-theme colour("red") colour("#F00")
    spacing: 4, spacing: 8 #> duplicate-key(spacing)
  }
${layouts}`);
});

test('what the language has no words for is a syntax error', () => {
  for (const wrong of [
    'screen Home "Home" icon home { show notes width: 320 }',
    'screen Home "Home" icon home { button "Save" colour "#FF0000" opens x }',
    'thing T named .a { row { toggle .a sends b(not a) } }',
    'phone { tabs: 48 }',
    'theme { accent: "#AA0000" }',
    'thing T named .a { list l "L" { loadng: "Loading" } }',
  ]) {
    const { diagnostics } = compile(`use "./ui"\nui app {\n${wrong}\n}\n`, { file: `${dir}/test.delight` });
    assert.deepEqual(diagnostics.map((d) => `${d.range.start.line}:${d.code}`), ['3:syntax'], wrong);
  }
});
