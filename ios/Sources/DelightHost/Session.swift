import Dispatch
import Foundation
import Synchronization
import UltraView

/// A running Delight app as a host drives it: the C interface in
/// ffi/include/delight.h, or a stand-in in tests.
///
/// Not `Sendable`: `Session` makes every call from its one serial queue, so
/// calls never overlap.
public protocol AppRuntime: AnyObject {
    /// Ops made since the last call, as JSON lines.
    func takeOps() -> Data
    /// Runs the action of the tappable node. False when the node is gone.
    func tap(node: UInt32) -> Bool
}

/// Runs a Delight app off the main thread and keeps a `NodeTree` in step with
/// it.
///
/// Opening the app, taps, reading ops and changing nodes all happen on one
/// serial queue. Each batch of ops is applied there as one set of node
/// changes; UltraView then lays out and draws off the main thread too, and
/// the main thread only applies its commits. A press reaches the main thread
/// as UltraView's `onPress` and goes straight back to the queue.
public final class Session: Sendable {
    /// Node 0. Show it in a `NodeHostView`.
    public let root: UltraNode
    private let queue = DispatchQueue(label: "delight.session", qos: .userInitiated)
    private let state: Mutex<State>

    private struct State {
        var runtime: (any AppRuntime)?
        let tree: NodeTree
        var errors: [Op.DecodingError] = []
    }

    /// Opens the app on the session's queue: `open` runs there, and its first
    /// ops build the whole tree.
    public init(open: @escaping @Sendable () -> any AppRuntime) {
        let relay = TapRelay()
        let tree = NodeTree { node in relay.tap(node) }
        root = tree.root
        state = Mutex(State(runtime: nil, tree: tree))
        relay.session.withLock { $0.session = self }
        queue.async { [self] in
            state.withLock { state in
                state.runtime = open()
                Self.flush(&state)
            }
        }
    }

    /// Taps a Delight node, as a press on it does, then applies what changed.
    public func tap(_ node: UInt32) {
        queue.async { [self] in
            state.withLock { state in
                guard let runtime = state.runtime, runtime.tap(node: node) else { return }
                Self.flush(&state)
            }
        }
    }

    /// The tappable node showing `text`, once everything queued so far is
    /// applied. For tests; never call it on the session's queue.
    public func tappableNode(text: String) -> UInt32? {
        queue.sync { state.withLock { $0.tree.tappableNode(text: text) } }
    }

    /// The text a node shows, once everything queued so far is applied. For
    /// tests; never call it on the session's queue.
    public func text(ofNode node: UInt32) -> String? {
        queue.sync { state.withLock { ($0.tree.node(node) as? UltraTextNode)?.text } }
    }

    /// Ops lines this host couldn't read, newest last.
    public var decodingErrors: [Op.DecodingError] {
        queue.sync { state.withLock { $0.errors } }
    }

    private static func flush(_ state: inout State) {
        guard let runtime = state.runtime else { return }
        let data = runtime.takeOps()
        guard !data.isEmpty else { return }
        var errors: [Op.DecodingError] = []
        let ops = Op.decodeBatch(data) { errors.append($0) }
        state.errors += errors
        for error in errors {
            print("Delight: \(error)")
        }
        state.tree.apply(ops)
    }
}

/// Passes presses to the session without the tree holding the session.
private final class TapRelay: Sendable {
    struct Target {
        weak var session: Session?
    }

    let session = Mutex(Target())

    func tap(_ node: UInt32) {
        session.withLock { $0.session }?.tap(node)
    }
}
