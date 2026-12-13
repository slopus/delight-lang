import UltraView

/// A Delight app's tree as UltraView nodes: one node per Delight node, kept in
/// step with the app's ops.
///
/// Applying ops only changes node values; UltraView lays out, measures text
/// and draws off the main thread and hands the main thread a finished commit.
/// Not `Sendable`: a tree belongs to its session's serial queue.
public final class NodeTree {
    /// Node 0, the root the app's tree hangs from. Give it to a `NodeHostView`.
    public let root: UltraNode
    private var entries: [UInt32: Entry] = [:]
    private let onTap: @Sendable (UInt32) -> Void

    private struct Entry {
        let kind: Op.Kind
        let node: UltraNode
        let tappable: Bool
        var props: [String: Op.Value] = [:]
        var children: [UInt32] = []
    }

    /// `onTap` runs on the main thread when a tappable node is pressed, with
    /// the Delight node it shows.
    public init(onTap: @escaping @Sendable (UInt32) -> Void) {
        self.onTap = onTap
        var style = Style()
        style.flex = 1
        style.backgroundColor = Theme.background
        root = UltraNode(style: style)
        root.debugName = "delight 0"
    }

    /// The node showing Delight node `id`.
    public func node(_ id: UInt32) -> UltraNode? {
        id == 0 ? root : entries[id]?.node
    }

    /// The Delight node a tappable node with this text shows, for tests.
    public func tappableNode(text: String) -> UInt32? {
        entries.first { $0.value.tappable && $0.value.props["content"]?.text == text }?.key
    }

    /// Applies a batch in order. Unknown nodes and properties are skipped, so
    /// an older host shows what it understands of a newer runtime.
    public func apply(_ ops: [Op]) {
        for op in ops {
            apply(op)
        }
    }

    private func apply(_ op: Op) {
        switch op {
        case let .create(id, kind, tappable):
            guard id != 0 else { return }
            if entries[id] != nil { remove(id) }
            let entry = Entry(kind: kind, node: Self.makeNode(kind), tappable: tappable)
            entry.node.debugName = "delight \(id)"
            entries[id] = entry
            restyle(entry)
            if tappable {
                let onTap = onTap
                entry.node.onPress = { onTap(id) }
                entry.node.pressedOpacity = 0.5
            }
        case let .set(id, prop, value):
            guard var entry = entries[id] else { return }
            entry.props[prop] = value
            entries[id] = entry
            restyle(entry)
        case let .children(id, children):
            let nodes = children.compactMap { node($0) }
            if id == 0 {
                root.setChildren(nodes)
            } else if var entry = entries[id], !(entry.node is UltraTextNode) {
                entry.children = children
                entries[id] = entry
                entry.node.setChildren(nodes)
            }
        case let .remove(id):
            remove(id)
        }
    }

    /// Drops the node and everything under it.
    private func remove(_ id: UInt32) {
        guard let entry = entries.removeValue(forKey: id) else { return }
        entry.node.removeFromParent()
        for child in entry.children {
            remove(child)
        }
    }

    private static func makeNode(_ kind: Op.Kind) -> UltraNode {
        switch kind {
        case .column, .row, .spacer: UltraNode()
        case .text, .button: UltraTextNode()
        }
    }

    /// Sets the node's style and text from its kind and properties.
    private func restyle(_ entry: Entry) {
        let props = entry.props
        var style = Style()
        switch entry.kind {
        case .column:
            style.flexDirection = .column
            style.alignItems = .flexStart
        case .row:
            style.flexDirection = .row
            style.alignItems = .center
        case .spacer:
            style.flex = 1
        case .button:
            style.layout.paddings = Edges(horizontal: 14, vertical: 8)
            style.borderRadius = 10
            style.backgroundColor = Theme.buttonFill
        case .text:
            break
        }
        if let gap = props["gap"]?.number { style.gap = CGFloat(gap) }
        if let padding = props["padding"]?.number {
            style.layout.paddings = Edges(all: .points(CGFloat(padding)))
        }
        if let radius = props["radius"]?.number { style.borderRadius = CGFloat(radius) }
        if let flex = props["flex"]?.number { style.flex = CGFloat(flex) }
        if let align = props["align"]?.token.flatMap(Self.align) { style.alignItems = align }
        if let justify = props["justify"]?.token.flatMap(Self.justify) { style.justifyContent = justify }
        if let background = props["background"]?.token.flatMap(Theme.color) { style.backgroundColor = background }
        entry.node.style = style

        guard let text = entry.node as? UltraTextNode else { return }
        let content = props["content"]?.text ?? ""
        let font = props["font"]?.token.flatMap(Theme.font) ?? Theme.font("body")!
        let defaultColor = entry.kind == .button ? Theme.accent : Theme.primary
        let color = props["color"]?.token.flatMap(Theme.color) ?? defaultColor
        text.text = content
        text.textStyle = TextStyle(
            color: color,
            fontSize: CGFloat(font.size),
            fontWeight: entry.kind == .button && font.weight == .regular ? .semibold : font.weight
        )
        text.accessibility = Accessibility(label: content, role: entry.tappable ? .button : .text)
    }

    private static func align(_ token: String) -> LayoutStyle.Align? {
        switch token {
        case "start": .flexStart
        case "center": .center
        case "end": .flexEnd
        case "stretch": .stretch
        default: nil
        }
    }

    private static func justify(_ token: String) -> LayoutStyle.Justify? {
        switch token {
        case "start": .flexStart
        case "center": .center
        case "end": .flexEnd
        case "between": .spaceBetween
        default: nil
        }
    }
}
