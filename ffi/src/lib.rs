//! The C interface a native host links: open an app, tap its buttons, and read the
//! ops to apply, as JSON lines (see `delight_runtime::Op`). `include/delight.h`
//! declares it.
//!
//! This is the only crate where `unsafe` appears, for copying ops into the host's
//! buffer. Sessions live in a table behind a mutex and are named by handles, so no
//! pointer to Rust memory ever crosses the boundary.

#![deny(unsafe_code)]

use std::sync::Mutex;

pub use delight_runtime;
use delight_runtime::{App, Op, Ui, encode_ops};

pub trait Session: Send {
    fn take_ops(&mut self) -> Vec<Op>;
    fn tap_node(&mut self, node: u32) -> bool;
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

/// Exports the C functions in `include/delight.h` for one app.
#[macro_export]
macro_rules! export {
    ($app:ty) => {
        #[unsafe(no_mangle)]
        pub extern "C" fn delight_open() -> u64 {
            $crate::open(Box::new($crate::delight_runtime::Ui::<$app>::new()))
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn delight_close(handle: u64) {
            $crate::close(handle)
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn delight_tap(handle: u64, node: u32) -> bool {
            $crate::tap(handle, node)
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
