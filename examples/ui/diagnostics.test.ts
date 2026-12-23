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

const colours = (scheme: string) =>
  `colours ${scheme} { accent "#AA0000" danger "#AA0000" text "#000000" muted "#555555" surface "#FFFFFF" }`;
const look = `${colours('light')} ${colours('dark')} spacing 8 corners 12`;
const phone = 'on a phone { tabs at the bottom pages cover the screen forms slide up cards in a column }';
const desktop = 'on a desktop { tabs at the side pages beside the screen forms in a dialog cards in a grid }';
const app = ` tabs { Home } ${phone} ${desktop} ${look}`;
const states = 'loading "Loading" failed "Failed"';

test('a list says what it shows while loading, when it failed, when it is empty and when nothing matches', () => {
  check(`
  screen Home { icon home show notes show found show about }
  thing note { text is text }
  each note { title text }
  list notes { title "Notes" holds every note } #> needs-loading(notes) needs-failed(notes) needs-empty(notes)
  list found { title "Found" holds every note search in text ${states} empty "None" } #> needs-no-match(found)
  list about { ${states} empty "None" } #> needs-title(about) needs-thing(about)
`, app);
});

test('a page says what it shows while loading, when it failed and when its thing is gone', () => {
  check(`
  screen Home { icon home show notes }
  thing note { text is text }
  each note { title text opens the note }
  list notes { title "Notes" holds every note ${states} empty "None" }
  page for a note { title text } #> needs-loading(note) needs-failed(note) needs-gone(note)
`, app);
});

test('what deletes asks first or says that it does not, and says when it fails', () => {
  check(`
  screen Home { icon home show notes
    button "Clear" deletes every done note { } #> needs-confirm(deletes every done note { }) needs-failed(deletes every done note { })
  }
  thing note { text is text done is yes or no { starts with no } }
  each note { title text
    button "Delete" deletes this note { confirm "Delete it?" failed "Not deleted" }
    button "Both" deletes this note { confirm "Delete it?" without asking failed "Not deleted" } #> needs-confirm(confirm "Delete it?")
    switch done #> needs-failed(done)
  }
  list notes { title "Notes" holds every note ${states} empty "None" }
`, app);
});

test('a form asks for everything a new thing needs, and says when saving fails', () => {
  check(`
  screen Home { icon home button "New" adds a note button "Other" adds an extra }
  thing note { text is text size is a number when is a date, optional done is yes or no { starts with no } }
  form for a note { #> must-ask
    title "New note"
    ask text
    ask text #> duplicate(text)
    ask colour #> unresolved(colour)
    save "Save"
    failed "Not saved"
  }
  thing extra { text is text }
  form for an extra { ask text } #> needs-title(extra) needs-save(extra) needs-failed(extra)
`, app);
});

test('names that are not declared, or are something else', () => {
  check(`
  screen Home { icon home
    show nothing #> unresolved(nothing)
    show notes
    button "Go" opens Nowhere #> unresolved(Nowhere)
    button "Read" opens note #> wrong-kind(note)
    button "Add" adds a note #> wrong-kind(note)
  }
  thing note { text is text from is picked from thoughts } #> unresolved(thoughts)
  each note { title txt detail "{text} {size}" opens the note } #> unresolved(txt) unresolved(size)
  page for a note { facts text, size ${states} gone "Gone" } #> unresolved(size)
  list notes { title "Notes" holds every note where day is today group by aisle ${states} empty "None" } #> unresolved(day) unresolved(aisle)
  list others { title "Others" holds every other ${states} empty "None" } #> unresolved(other) never-used(others)
`, app);
});

test('only a row and a page have a thing of their own', () => {
  check(`
  screen Home { icon home show notes
    button "Edit" edits this note #> no-this(edits this note)
    button "Copy" adds a note { with this note } #> no-this(note) field-type(note)
    button "Delete" deletes this note { without asking failed "Not deleted" } #> no-this(note)
  }
  thing note { note is text }
  each note { title note }
  list notes { title "Notes" holds every note ${states} empty "None" }
  form for a note { title "New" ask note save "Save" failed "Not saved" }
`, app);
});

test('names declared twice', () => {
  check(`
  screen Home { icon home show notes icon star } #> duplicate(star)
  screen Home { icon home } #> duplicate(Home) never-used(Home)
  thing note { text is text text is a date } #> duplicate(text)
  thing note { } #> duplicate(note)
  each note { title text title text } #> duplicate(text)
  each note { title text } #> duplicate(note)
  list notes { title "Notes" holds every note ${states} empty "None" }
  list notes { title "Notes" holds every note ${states} empty "None" } #> duplicate(notes) never-used(notes)
  thing kind { of is one of { a a } } #> duplicate(a)
`, app);
});

test('a field used for what its type cannot do', () => {
  check(`
  screen Home { icon home show notes }
  thing note { text is text lines are lines kinds are any of { a } photo is a picture done is yes or no { failed "No" } }
  each note {
    picture text #> field-type(text)
    title lines #> field-type(lines)
    switch text #> field-type(text)
    opens the note
  }
  list notes { title "Notes" holds every text note #> field-type(text)
    where text is today #> field-type(text)
    and text is a #> field-type(text)
    and photo is in the next 7 days #> field-type(photo)
    search in text, kinds #> field-type(kinds)
    filter by text #> field-type(text)
    group by lines #> field-type(lines)
    no match "None"
    ${states} empty "None"
  }
  page for a note {
    title photo #> field-type(photo)
    picture lines #> field-type(lines)
    bullets text #> field-type(text)
    numbered photo #> field-type(photo)
    ${states} gone "Gone"
  }
`, app);
});

test('icons, starting choices, titles and one main button', () => {
  check(`
  screen Home { #> needs-icon(Home)
    main button "One" adds a note { icon spaceship } #> unknown-icon(spaceship)
    main button "Two" adds a note #> one-main(main)
  }
  thing note { text is text kind is one of { a b starts with c } } #> unresolved(c)
  each note { opens the note } #> needs-title(note)
  page for a note { ${states} gone "Gone" }
  form for a note { title "New" ask text save "Save" failed "Not saved" }
`, app);
});

test('what nothing leads to', () => {
  check(`
  screen Home { icon home }
  screen Lost { icon star } #> never-used(Lost)
  thing note { text is text }
  each note { title text }
  list notes { title "Notes" holds every note ${states} empty "None" } #> never-used(notes)
  page for a note { ${states} gone "Gone" } #> never-used(note)
  form for a note { title "New" ask text save "Save" failed "Not saved" } #> never-used(note)
`, app);
});

test('the look of the app and its layouts', () => {
  const home = '\n  screen Home { icon home }\n';
  check(home, ` tabs { Home } ${look} ${phone} #> needs-layout(Home)`);
  check(home, ` tabs { Home } ${phone} ${desktop} #> needs-look(Home)`);
  check(home, ` tabs { Home } ${look} ${phone} on a desktop { tabs at the side } #> needs-layout({ tabs at the side })`);
  check(`
  tabs { Home, } #> syntax
`);
  check(`
  tabs { Home Gone } ${phone} ${desktop} spacing 8 corners 12 ${colours('dark')} #> unresolved(Gone)
  colours light { accent "red" danger "#AA0000" text "#000000" muted "#555555" } #> colour("red") needs-look(colours light { accent "red" danger "#AA0000" text "#000000" muted "#555555" })
  screen Home { icon home }
`);
});

test('what the language has no words for is a syntax error', () => {
  for (const wrong of [
    'screen Home { icon home width 320 }',
    'screen Home { button "Save" colour "#FF0000" opens Home }',
    'each note { title text if done }',
    'on a phone { tabs at the top }',
    'list notes { loadng "Loading" }',
    'screen Home { main button adds a note }',
    'colours light { accent red }',
  ]) {
    const { diagnostics } = compile(`use "./ui"\nui app {\n${wrong}\n}\n`, { file: `${dir}/test.delight` });
    assert.deepEqual(diagnostics.map((d) => `${d.range.start.line}:${d.code}`), ['3:syntax'], wrong);
  }
});
