//! `[T]`: an immutable list with copy-on-write sharing.
//!
//! A list is a shared vector of shared items, so copying a list or a state that
//! holds one is O(1), and changing one item copies the vector of pointers (not
//! the items) and that one item. An item keeps its identity (its allocation)
//! until it changes, which is how the runtime tells moved rows from changed ones.

use std::any::Any;
use std::cmp::Ordering;
use std::fmt;
use std::sync::Arc;

/// The identity of a list item, kept by the live row that shows it. Holding it
/// keeps the allocation alive, so an address is never reused while compared.
pub type ItemRef = Arc<dyn Any + Send + Sync>;

/// Whether two item references are the same allocation.
pub fn same_item(a: &ItemRef, b: &ItemRef) -> bool {
    std::ptr::addr_eq(Arc::as_ptr(a), Arc::as_ptr(b))
}

/// The address of an item, as a hash key while the item is held.
pub(crate) fn item_addr(item: &ItemRef) -> usize {
    Arc::as_ptr(item) as *const () as usize
}

pub struct List<T>(Arc<Vec<Arc<T>>>);

impl<T> Clone for List<T> {
    fn clone(&self) -> Self {
        List(Arc::clone(&self.0))
    }
}

impl<T> Default for List<T> {
    fn default() -> Self {
        List(Arc::new(Vec::new()))
    }
}

impl<T: PartialEq> PartialEq for List<T> {
    /// Equal lists are usually the same vector, or share most items.
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
            || (self.0.len() == other.0.len()
                && self
                    .0
                    .iter()
                    .zip(other.0.iter())
                    .all(|(a, b)| Arc::ptr_eq(a, b) || **a == **b))
    }
}

impl<T: fmt::Debug> fmt::Debug for List<T> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        const SHOWN: usize = 8;
        let mut list = f.debug_list();
        list.entries(self.0.iter().take(SHOWN));
        if self.0.len() > SHOWN {
            list.entry(&format_args!("… {} items", self.0.len()));
        }
        list.finish()
    }
}

impl<T> FromIterator<T> for List<T> {
    fn from_iter<I: IntoIterator<Item = T>>(iter: I) -> Self {
        List(Arc::new(iter.into_iter().map(Arc::new).collect()))
    }
}

/// An index from the language: an `Int` that must be in range.
fn index(i: i64, len: usize) -> usize {
    match usize::try_from(i) {
        Ok(at) if at < len => at,
        _ => panic!("index {i} is out of range for a list of {len}"),
    }
}

impl<T> List<T> {
    pub fn new() -> Self {
        List::default()
    }

    pub fn from_vec(items: Vec<T>) -> Self {
        items.into_iter().collect()
    }

    pub fn len(&self) -> usize {
        self.0.len()
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// `list.count`.
    pub fn count(&self) -> i64 {
        self.0.len() as i64
    }

    /// The item a live row shows, at an index the runtime knows is in range.
    pub fn row(&self, i: usize) -> &T {
        &self.0[i]
    }

    /// `list[i]`, trapping when `i` is out of range.
    pub fn get(&self, i: i64) -> &T {
        &self.0[index(i, self.0.len())]
    }

    pub fn iter(&self) -> impl Iterator<Item = &T> {
        self.0.iter().map(|item| &**item)
    }

    /// The identity of the item at `i`.
    pub fn item(&self, i: usize) -> ItemRef
    where
        T: Send + Sync + 'static,
    {
        self.0[i].clone()
    }

    /// Whether the item at `i` is `item`, without taking a new reference.
    pub fn is_item(&self, i: usize, item: &ItemRef) -> bool {
        std::ptr::addr_eq(Arc::as_ptr(&self.0[i]), Arc::as_ptr(item))
    }

    fn items(&mut self) -> &mut Vec<Arc<T>> {
        Arc::make_mut(&mut self.0)
    }

    /// `list.add(x)`.
    pub fn added(mut self, item: T) -> Self {
        self.items().push(Arc::new(item));
        self
    }

    /// `list.insert(i, x)`: `x` ends up at `i`, which may be the count.
    pub fn inserted(mut self, i: i64, item: T) -> Self {
        let at = index(i, self.0.len() + 1);
        self.items().insert(at, Arc::new(item));
        self
    }

    /// `list.removeAt(i)`.
    pub fn removed_at(mut self, i: i64) -> Self {
        let at = index(i, self.0.len());
        self.items().remove(at);
        self
    }

    /// `list.move(from, to)`: the item at `from` ends up at `to`.
    pub fn moved(mut self, from: i64, to: i64) -> Self {
        let len = self.0.len();
        let (from, to) = (index(from, len), index(to, len));
        if from != to {
            let items = self.items();
            let item = items.remove(from);
            items.insert(to, item);
        }
        self
    }

    /// `list.sortBy(field)` and `list.sortByDesc(field)`: a stable sort that keeps
    /// every item's identity.
    pub fn sorted_by<K: PartialOrd>(mut self, key: impl Fn(&T) -> K, descending: bool) -> Self {
        let order = |a: &Arc<T>, b: &Arc<T>| {
            let o = key(a).partial_cmp(&key(b)).unwrap_or(Ordering::Equal);
            if descending { o.reverse() } else { o }
        };
        let sorted = self
            .0
            .windows(2)
            .all(|w| order(&w[0], &w[1]) != Ordering::Greater);
        if !sorted {
            self.items().sort_by(order);
        }
        self
    }

    /// `list.shuffle(seed)`: the same seed always gives the same order.
    pub fn shuffled(mut self, seed: i64) -> Self {
        let mut state = seed as u64;
        let mut next = || {
            // SplitMix64.
            state = state.wrapping_add(0x9E37_79B9_7F4A_7C15);
            let mut z = state;
            z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
            z ^ (z >> 31)
        };
        let items = self.items();
        for i in (1..items.len()).rev() {
            let j = (next() % (i as u64 + 1)) as usize;
            items.swap(i, j);
        }
        self
    }

    /// `list.indexOf(field: value)`: the first index whose item matches, or -1.
    pub fn index_of(&self, hit: impl Fn(&T) -> bool) -> i64 {
        self.0
            .iter()
            .position(|item| hit(item))
            .map_or(-1, |i| i as i64)
    }

    /// `list.count(field: value)`: how many items match.
    pub fn count_of(&self, hit: impl Fn(&T) -> bool) -> i64 {
        self.0.iter().filter(|item| hit(item)).count() as i64
    }
}

impl<T: Clone> List<T> {
    /// The item a live row shows, to change it. Only that item is copied.
    pub fn row_mut(&mut self, i: usize) -> &mut T {
        Arc::make_mut(&mut self.items()[i])
    }

    /// `list[i] = …`, trapping when `i` is out of range.
    pub fn get_mut(&mut self, i: i64) -> &mut T {
        let at = index(i, self.0.len());
        self.row_mut(at)
    }
}

impl List<i64> {
    /// `range(from, to)`: `from` up to, not including, `to`.
    pub fn range(from: i64, to: i64) -> Self {
        (from..to).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::List;

    #[test]
    fn copies_share_until_changed() {
        let a = List::from_vec(vec![1i64, 2, 3]);
        let b = a.clone().moved(0, 2);
        assert_eq!(a.iter().copied().collect::<Vec<_>>(), [1, 2, 3]);
        assert_eq!(b.iter().copied().collect::<Vec<_>>(), [2, 3, 1]);
        let ia = a.item(0);
        assert!(b.is_item(2, &ia), "a move keeps the item");
        let mut c = b.clone();
        *c.row_mut(2) += 10;
        assert!(!c.is_item(2, &ia), "a change makes a new item");
        assert!(c.is_item(0, &b.item(0)), "the others stay");
    }

    #[test]
    fn sorts_are_stable_and_shuffles_repeat() {
        let a = List::from_vec(vec![(1, 'a'), (0, 'b'), (1, 'c'), (0, 'd')]);
        let s = a.clone().sorted_by(|x| x.0, false);
        assert_eq!(s.iter().map(|x| x.1).collect::<String>(), "bdac");
        let d = a.sorted_by(|x| x.0, true);
        assert_eq!(d.iter().map(|x| x.1).collect::<String>(), "acbd");
        let r = List::range(0, 50);
        assert_eq!(r.clone().shuffled(7), r.clone().shuffled(7));
        assert_ne!(r.clone().shuffled(7), r);
        assert_eq!(r.index_of(|x| *x == 42), 42);
        assert_eq!(r.index_of(|x| *x == 99), -1);
    }

    #[test]
    #[should_panic(expected = "index 3 is out of range for a list of 3")]
    fn indexes_trap_out_of_range() {
        List::from_vec(vec![1i64, 2, 3]).get(3);
    }
}
