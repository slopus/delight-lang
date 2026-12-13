//! The C interface a native host links: open an app, send it events, and read the
//! ops to apply, as JSON lines (see `delight_runtime::Op` and docs/protocol.md).
//! `include/delight.h` declares it. One library can hold several apps.
//!
//! This is the only crate where `unsafe` appears, for reading the host's bytes and
//! copying ops into its buffer. Sessions live in a table behind a mutex and are named by handles, so no
//! pointer to Rust memory ever crosses the boundary.

#![deny(unsafe_code)]

use std::sync::Mutex;

pub use delight_runtime;
use delight_runtime::{App, Event, Op, Ui, encode_ops};

pub trait Session: Send {
    fn take_ops(&mut self) -> Vec<Op>;
    fn tap_node(&mut self, node: u32) -> bool;
    fn event(&mut self, event: &Event) -> bool;
}

impl<A: App> Session for Ui<A>
where
    A::State: Send,
{
    fn take_ops(&mut self) -> Vec<Op> {
        Ui::take_ops(self)
    }

    fn tap_node(&mut self, node: u32) -> bool {
        Ui::tap_node(self, node)
    }

    fn event(&mut self, event: &Event) -> bool {
        Ui::event(self, event)
    }
}

/// A new session of one app, for the table [`open_named`] picks from.
pub fn session<A: App + 'static>() -> Box<dyn Session>
where
    A::State: Send,
{
    Box::new(Ui::<A>::new())
}

/// One linked app: its name and how to start it.
pub type Entry = (&'static str, fn() -> Box<dyn Session>);

/// Starts the app called `name`, or returns 0 when none is.
pub fn open_named(name: &[u8], apps: &[Entry]) -> u64 {
    match apps.iter().find(|(n, _)| n.as_bytes() == name) {
        Some((_, start)) => open(start()),
        None => 0,
    }
}

struct Slot {
    session: Box<dyn Session>,
    /// Encoded ops the host has not copied yet.
    pending: Vec<u8>,
}

static SESSIONS: Mutex<Vec<Option<Slot>>> = Mutex::new(Vec::new());

fn with_slot<T>(handle: u64, f: impl FnOnce(&mut Slot) -> T) -> Option<T> {
    let mut sessions = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
    let index = usize::try_from(handle).ok()?.checked_sub(1)?;
    sessions.get_mut(index)?.as_mut().map(f)
}

/// Starts a session and returns its handle, which is never 0.
pub fn open(session: Box<dyn Session>) -> u64 {
    let mut sessions = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
    sessions.push(Some(Slot {
        session,
        pending: Vec::new(),
    }));
    sessions.len() as u64
}

pub fn close(handle: u64) {
    let mut sessions = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(slot) = usize::try_from(handle)
        .ok()
        .and_then(|h| h.checked_sub(1))
        .and_then(|i| sessions.get_mut(i))
    {
        *slot = None;
    }
}

pub fn tap(handle: u64, node: u32) -> bool {
    with_slot(handle, |slot| slot.session.tap_node(node)).unwrap_or(false)
}

/// Handles one JSON event (docs/protocol.md). False when it doesn't parse, or
/// its node is gone or doesn't take it.
pub fn event(handle: u64, json: &[u8]) -> bool {
    let Some(event) = std::str::from_utf8(json).ok().and_then(Event::parse) else {
        return false;
    };
    with_slot(handle, |slot| slot.session.event(&event)).unwrap_or(false)
}

/// Encodes the ops made since the last call and returns how many bytes are waiting.
pub fn ops_len(handle: u64) -> usize {
    with_slot(handle, |slot| {
        let ops = slot.session.take_ops();
        slot.pending.extend_from_slice(encode_ops(&ops).as_bytes());
        slot.pending.len()
    })
    .unwrap_or(0)
}

/// Copies waiting ops into `out` and returns how many bytes it wrote. Ops stay
/// waiting until a copy takes all of them, so a short buffer loses nothing.
pub fn ops_copy(handle: u64, out: &mut [u8]) -> usize {
    with_slot(handle, |slot| {
        if out.len() < slot.pending.len() {
            return 0;
        }
        let n = slot.pending.len();
        out[..n].copy_from_slice(&slot.pending);
        slot.pending.clear();
        n
    })
    .unwrap_or(0)
}

/// # Safety
/// `buf` must be valid for writes of `cap` bytes, or null with `cap` 0.
#[allow(unsafe_code)]
pub unsafe fn ops_copy_raw(handle: u64, buf: *mut u8, cap: usize) -> usize {
    if buf.is_null() || cap == 0 {
        return 0;
    }
    // SAFETY: the caller promises `buf` is valid for `cap` bytes.
    let out = unsafe { std::slice::from_raw_parts_mut(buf, cap) };
    ops_copy(handle, out)
}

/// # Safety
/// `ptr` must be valid for reads of `len` bytes for the call, or null.
#[allow(unsafe_code)]
pub unsafe fn bytes_raw<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    if ptr.is_null() || len == 0 {
        return &[];
    }
    // SAFETY: the caller promises `ptr` is valid for `len` bytes, and the slice
    // does not outlive the C call it was made in.
    unsafe { std::slice::from_raw_parts(ptr, len) }
}

/// Exports the C functions in `include/delight.h` for one app.
#[macro_export]
macro_rules! export {
    ($first:ty $(, $app:ty)* $(,)?) => {
        #[unsafe(no_mangle)]
        pub extern "C" fn delight_open() -> u64 {
            $crate::open($crate::session::<$first>())
        }

        /// # Safety
        /// `name` must be valid for reads of `len` bytes.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn delight_open_app(name: *const u8, len: usize) -> u64 {
            let apps: &[$crate::Entry] = &[
                (<$first as $crate::delight_runtime::App>::NAME, $crate::session::<$first>),
                $((<$app as $crate::delight_runtime::App>::NAME, $crate::session::<$app>),)*
            ];
            $crate::open_named(unsafe { $crate::bytes_raw(name, len) }, apps)
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn delight_close(handle: u64) {
            $crate::close(handle)
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn delight_tap(handle: u64, node: u32) -> bool {
            $crate::tap(handle, node)
        }

        /// # Safety
        /// `json` must be valid for reads of `len` bytes.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn delight_event(handle: u64, json: *const u8, len: usize) -> bool {
            $crate::event(handle, unsafe { $crate::bytes_raw(json, len) })
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn delight_ops_len(handle: u64) -> usize {
            $crate::ops_len(handle)
        }

        /// # Safety
        /// `buf` must be valid for writes of `cap` bytes.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn delight_ops_copy(handle: u64, buf: *mut u8, cap: usize) -> usize {
            unsafe { $crate::ops_copy_raw(handle, buf, cap) }
        }
    };
}
