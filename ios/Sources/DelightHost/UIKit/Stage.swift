#if canImport(UIKit)
import UIKit
import UltraView

/// Shows a session on the main thread: a `NodeHostView` for its tree, plus
/// what UltraView's nodes don't do themselves, applied from each batch's
/// `HostEffect`s: lists on `UltraListView`, native text fields over fields,
/// and animated `opacity`, `scale` and offsets.
@MainActor
public final class Stage {
    public let session: Session
    public let host: NodeHostView
    private var lists: [UInt32: ListController] = [:]
    private var motions: [UInt32: (node: UltraNode, motion: NodeMotion)] = [:]
    private lazy var fields = FieldController { [weak self] in self?.session.send($0) }

    public init(session: Session) {
        self.session = session
        host = NodeHostView(rootNode: session.root)
        host.onCommit = { [weak self] in self?.attach() }
        session.listen { [weak self] effects in
            DispatchQueue.main.async { self?.apply(effects) }
        }
    }

    public func apply(_ effects: [HostEffect]) {
        for effect in effects {
            switch effect {
            case .list(let update):
                if let list = lists[update.node] {
                    list.apply(update)
                } else {
                    lists[update.node] = ListController(update: update) { [weak self] in self?.session.send($0) }
                }
            case .field(let update):
                fields.apply(update)
            case .focus(let node):
                fields.begin(node)
            case .fieldRemoved(let node):
                fields.remove(node)
            case .motion(let update):
                animate(update)
            }
        }
    }

    /// Retargets a node's properties: on its layer at once, with additive
    /// animations from where it is, and then in its style on the session's
    /// queue, so later commits and remounts keep the new values.
    private func animate(_ update: MotionUpdate) {
        let now = MotionLayer.now
        let entry = motions[update.node] ?? (update.view, NodeMotion(MotionTarget()))
        let layer = update.curve == nil ? nil : update.view.view?.layer
        if update.curve == nil, let current = update.view.view?.layer {
            for keyPath in MotionLayer.Property.allCases.flatMap(\.keyPaths) {
                MotionLayer.removeAnimations(keyPath: keyPath, from: current)
            }
        }
        entry.motion.retarget(to: update.target, curve: update.curve, at: now, layer: layer)
        motions[update.node] = entry
        let node = update.view, target = update.target
        session.perform { node.updateStyle { target.apply(to: &$0) } }
    }

    /// Puts lists over placeholders mounted since the last commit.
    private func attach() {
        for list in lists.values { list.attach() }
    }

    // MARK: Inspection, for tests and diagnostics

    /// The list showing Delight node `id`.
    public func listView(_ id: UInt32) -> UltraListView? { lists[id]?.view }

    /// Row ids of a list on screen, top to bottom, where they are now.
    public func visibleRows(of id: UInt32) -> [UInt32] { lists[id]?.visibleOrder() ?? [] }

    /// Row ids of a list in the order it shows them.
    public func shownRows(of id: UInt32) -> [UInt32] { lists[id]?.shown ?? [] }

    /// Main-thread seconds each list update spent in `applyChanges`.
    public var listApplyTimes: [Double] { lists.values.flatMap(\.applyTimes) }

    /// The field being edited, if any.
    public var editingField: UInt32? { fields.editingNode }

    /// The analytic value of a node's animated property now.
    public func presentedValue(_ property: MotionLayer.Property, of node: UInt32) -> Double? {
        motions[node]?.motion.channels[property]?.value(at: MotionLayer.now)
    }
}
#endif
