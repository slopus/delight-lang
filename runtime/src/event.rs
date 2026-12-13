//! What a host sends back: taps, text edits, submits, moves and list windows, as
//! JSON objects.

/// One event from a host. See docs/protocol.md.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Event {
    Tap {
        node: u32,
    },
    /// The whole text of a `field` after an edit.
    Text {
        node: u32,
        value: String,
    },
    /// Return was pressed in a `field`, or it stopped editing.
    Submit {
        node: u32,
    },
    /// A row of a reorderable `list` was dropped: taken out at `from` and put
    /// back so that it ends up at `to`.
    Move {
        node: u32,
        from: usize,
        to: usize,
    },
    /// The rows of a windowed `list` the host wants filled: `from` up to, not
    /// including, `to`.
    Window {
        node: u32,
        from: usize,
        to: usize,
    },
}

impl Event {
    /// Parses `{"event":"tap","node":7}` and the like. Unknown keys are ignored;
    /// a missing or mistyped key is `None`.
    pub fn parse(json: &str) -> Option<Event> {
        let fields = Json::new(json).object()?;
        let get = |key: &str| fields.iter().find(|(k, _)| k == key).map(|(_, v)| v);
        let num = |key: &str| match get(key)? {
            Field::Num(n) if *n >= 0.0 && n.fract() == 0.0 && *n <= u32::MAX as f64 => {
                Some(*n as u32)
            }
            _ => None,
        };
        let node = num("node")?;
        Some(match get("event")? {
            Field::Str(kind) => match kind.as_str() {
                "tap" => Event::Tap { node },
                "submit" => Event::Submit { node },
                "text" => match get("value")? {
                    Field::Str(value) => Event::Text {
                        node,
                        value: value.clone(),
                    },
                    _ => return None,
                },
                "move" => Event::Move {
                    node,
                    from: num("from")? as usize,
                    to: num("to")? as usize,
                },
                "window" => Event::Window {
                    node,
                    from: num("from")? as usize,
                    to: num("to")? as usize,
                },
                _ => return None,
            },
            _ => return None,
        })
    }
}

/// A value in a flat JSON object. Nested values are skipped, not kept.
enum Field {
    Str(String),
    Num(f64),
    Other,
}

/// Just enough JSON for one flat object.
struct Json<'a> {
    chars: std::iter::Peekable<std::str::Chars<'a>>,
}

impl<'a> Json<'a> {
    fn new(text: &'a str) -> Self {
        Json {
            chars: text.chars().peekable(),
        }
    }

    fn skip_ws(&mut self) {
        while self.chars.peek().is_some_and(|c| c.is_whitespace()) {
            self.chars.next();
        }
    }

    fn eat(&mut self, c: char) -> bool {
        self.skip_ws();
        if self.chars.peek() == Some(&c) {
            self.chars.next();
            true
        } else {
            false
        }
    }

    fn object(mut self) -> Option<Vec<(String, Field)>> {
        let fields = self.members()?;
        self.skip_ws();
        self.chars.next().is_none().then_some(fields)
    }

    fn members(&mut self) -> Option<Vec<(String, Field)>> {
        if !self.eat('{') {
            return None;
        }
        let mut fields = Vec::new();
        if self.eat('}') {
            return Some(fields);
        }
        loop {
            self.skip_ws();
            let key = self.string()?;
            if !self.eat(':') {
                return None;
            }
            fields.push((key, self.value()?));
            if self.eat('}') {
                return Some(fields);
            }
            if !self.eat(',') {
                return None;
            }
        }
    }

    fn value(&mut self) -> Option<Field> {
        self.skip_ws();
        match *self.chars.peek()? {
            '"' => self.string().map(Field::Str),
            '{' => self.members().map(|_| Field::Other),
            '[' => {
                self.chars.next();
                if self.eat(']') {
                    return Some(Field::Other);
                }
                loop {
                    self.value()?;
                    if self.eat(']') {
                        return Some(Field::Other);
                    }
                    if !self.eat(',') {
                        return None;
                    }
                }
            }
            c if c == '-' || c.is_ascii_digit() => {
                let mut text = String::new();
                while let Some(&c) = self
                    .chars
                    .peek()
                    .filter(|c| c.is_ascii_digit() || matches!(c, '-' | '+' | '.' | 'e' | 'E'))
                {
                    text.push(c);
                    self.chars.next();
                }
                text.parse().ok().map(Field::Num)
            }
            _ => {
                let mut word = String::new();
                while let Some(&c) = self.chars.peek().filter(|c| c.is_ascii_alphabetic()) {
                    word.push(c);
                    self.chars.next();
                }
                matches!(word.as_str(), "true" | "false" | "null").then_some(Field::Other)
            }
        }
    }

    fn string(&mut self) -> Option<String> {
        if self.chars.next()? != '"' {
            return None;
        }
        let mut out = String::new();
        loop {
            match self.chars.next()? {
                '"' => return Some(out),
                '\\' => match self.chars.next()? {
                    '"' => out.push('"'),
                    '\\' => out.push('\\'),
                    '/' => out.push('/'),
                    'b' => out.push('\u{8}'),
                    'f' => out.push('\u{c}'),
                    'n' => out.push('\n'),
                    'r' => out.push('\r'),
                    't' => out.push('\t'),
                    'u' => {
                        let high = self.hex4()?;
                        let code = if (0xD800..0xDC00).contains(&high) {
                            if self.chars.next()? != '\\' || self.chars.next()? != 'u' {
                                return None;
                            }
                            let low = self.hex4()?;
                            if !(0xDC00..0xE000).contains(&low) {
                                return None;
                            }
                            0x10000 + ((high - 0xD800) << 10) + (low - 0xDC00)
                        } else {
                            high
                        };
                        out.push(char::from_u32(code)?);
                    }
                    _ => return None,
                },
                c => out.push(c),
            }
        }
    }

    fn hex4(&mut self) -> Option<u32> {
        let mut n = 0;
        for _ in 0..4 {
            n = n * 16 + self.chars.next()?.to_digit(16)?;
        }
        Some(n)
    }
}

#[cfg(test)]
mod tests {
    use super::Event;

    #[test]
    fn events_parse() {
        assert_eq!(
            Event::parse(r#"{"event":"tap","node":7}"#),
            Some(Event::Tap { node: 7 })
        );
        assert_eq!(
            Event::parse(
                r#" { "node" : 9, "event": "text", "value": "a\"b\u00e9\ud83d\ude00", "x": [1, {}] } "#
            ),
            Some(Event::Text {
                node: 9,
                value: "a\"bé😀".into()
            })
        );
        assert_eq!(
            Event::parse(r#"{"event":"move","node":5,"from":3,"to":0}"#),
            Some(Event::Move {
                node: 5,
                from: 3,
                to: 0
            })
        );
        assert_eq!(
            Event::parse(r#"{"event":"window","node":5,"from":40,"to":90}"#),
            Some(Event::Window {
                node: 5,
                from: 40,
                to: 90
            })
        );
        assert_eq!(Event::parse(r#"{"event":"move","node":5,"from":3}"#), None);
        assert_eq!(Event::parse(r#"{"event":"tap","node":-1}"#), None);
        assert_eq!(Event::parse(r#"{"event":"blink","node":1}"#), None);
        assert_eq!(Event::parse(r#"{"event":"tap","node":1} x"#), None);
    }
}
