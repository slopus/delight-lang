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
    /// Sends one event as JSON (docs/protocol.md). False when the app
    /// refused it.
    func send(event json: Data) -> Bool
}

public extension AppRuntime {
    func send(event json: Data) -> Bool { false }
}

/// What the host tells the app (docs/protocol.md, "Events").
public enum Event: Sendable, Equatable {
    case tap(node: UInt32)
    /// A field's whole text, after every edit.
    case text(node: UInt32, value: String)
    /// Return was pressed in a field, or it stopped editing.
    case submit(node: UInt32)
    /// A drag in a reorderable list was dropped: the row at `from` now sits
    /// at `to`.
    case move(list: UInt32, from: Int, to: Int)
    /// A windowed list wants the content of its rows `from..<to`.
    case window(list: UInt32, from: Int, to: Int)

    public var json: Data {
        var object: [String: Any]
        switch self {
        case let .tap(node): object = ["event": "tap", "node": node]
        case let .text(node, value): object = ["event": "text", "node": node, "value": value]
        case let .submit(node): object = ["event": "submit", "node": node]
        case let .move(list, from, to): object = ["event": "move", "node": list, "from": from, "to": to]
        case let .window(list, from, to): object = ["event": "window", "node": list, "from": from, "to": to]
        }
        return (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data()
    }
}

/// Runs a Delight app off the main thread and keeps a `NodeTree` in step with
/// it.
///
/// Opening the app, events, reading ops and changing nodes all happen on one
/// serial queue. Each batch of ops is applied there as one set of node
/// changes; UltraView then lays out and draws off the main thread too, and
/// the main thread only applies its commits and the batch's `HostEffect`s.
/// A press reaches the main thread as UltraView's `onPress` and goes straight
/// back to the queue.
public final class Session: Sendable {
    /// Node 0. Show it in a `NodeHostView`.
    public let root: UltraNode
    private let queue = DispatchQueue(label: "delight.session", qos: .userInitiated)
    private let state: Mutex<State>
    private let effects: Mutex<(@Sendable ([HostEffect]) -> Void)?>

    private struct State {
        var runtime: (any AppRuntime)?
        let tree: NodeTree
        var errors: [Op.DecodingError] = []
        /// Effects made before anyone listened, delivered on `listen`.
        var unheard: [HostEffect] = []
        var batches = 0
        var lastApplySeconds = 0.0
    }

    /// Opens the app on the session's queue: `open` runs there, and its first
    /// ops build the whole tree.
    public init(open: @escaping @Sendable () -> any AppRuntime) {
        let relay = TapRelay()
        let tree = NodeTree(onTap: { relay.tap($0) }, onFocus: { relay.focus($0) })
        root = tree.root
        state = Mutex(State(runtime: nil, tree: tree))
        effects = Mutex(nil)
        relay.session.withLock { $0.session = self }
        queue.async { [self] in
            state.withLock { state in
                state.runtime = open()
            }
            flush()
        }
    }

    /// Receives each batch's effects, on the session's queue, in order. Effects
    /// made before the first listener are handed to it at once.
    public func listen(_ handler: @escaping @Sendable ([HostEffect]) -> Void) {
        queue.async { [self] in
            effects.withLock { $0 = handler }
            let unheard = state.withLock { state in
                defer { state.unheard = [] }
                return state.unheard
            }
            if !unheard.isEmpty { handler(unheard) }
        }
    }

    /// Taps a Delight node, as a press on it does, then applies what changed.
    public func tap(_ node: UInt32) {
        send(.tap(node: node))
    }

    /// Sends an event to the app, then applies what changed.
    public func send(_ event: Event) {
        queue.async { [self] in
            let handled = state.withLock { state -> Bool in
                guard let runtime = state.runtime else { return false }
                if case let .tap(node) = event {
                    return runtime.tap(node: node)
                }
                return runtime.send(event: event.json)
            }
            if handled { flush() }
        }
    }

    /// Runs `body` on the session's queue, after everything queued so far.
    /// The main thread changes a node's style through here, so that only one
    /// thread ever writes node styles.
    public func perform(_ body: @escaping @Sendable () -> Void) {
        queue.async(execute: body)
    }

    /// Waits for everything queued so far. For tests; never call it on the
    /// session's queue.
    public func sync() {
        queue.sync {}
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

    /// Reads the tree once everything queued so far is applied. For tests;
    /// never call it on the session's queue.
    public func inspect<T: Sendable>(_ body: (NodeTree) -> T) -> T {
        queue.sync { state.withLock { body($0.tree) } }
    }

    /// Ops lines this host couldn't read, newest last.
    public var decodingErrors: [Op.DecodingError] {
        queue.sync { state.withLock { $0.errors } }
    }

    /// Batches applied, and the seconds the last one took to decode and apply
    /// on the session's queue.
    public var statistics: (batches: Int, lastApplySeconds: Double) {
        queue.sync { state.withLock { ($0.batches, $0.lastApplySeconds) } }
    }

    /// Takes the runtime's ops and applies them. Effects go to the listener
    /// outside the lock, so a listener may call back into the session.
    private func flush() {
        let made = state.withLock { state -> [HostEffect] in
            guard let runtime = state.runtime else { return [] }
            let data = runtime.takeOps()
            guard !data.isEmpty else { return [] }
            let start = DispatchTime.now()
            var errors: [Op.DecodingError] = []
            let ops = Op.decodeBatch(data) { errors.append($0) }
            state.errors += errors
            for error in errors {
                print("Delight: \(error)")
            }
            let effects = state.tree.apply(ops)
            state.batches += 1
            state.lastApplySeconds = Double(DispatchTime.now().uptimeNanoseconds - start.uptimeNanoseconds) / 1e9
            return effects
        }
        guard !made.isEmpty else { return }
        if let handler = effects.withLock({ $0 }) {
            handler(made)
        } else {
            state.withLock { $0.unheard += made }
        }
    }

    fileprivate func focus(_ node: UInt32) {
        queue.async { [self] in
            effects.withLock { $0 }?([.focus(node)])
        }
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

    func focus(_ node: UInt32) {
        session.withLock { $0.session }?.focus(node)
    }
}
