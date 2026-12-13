import UltraView

/// A Delight app's tree as UltraView nodes: one node per Delight node, kept in
/// step with the app's ops.
///
/// Applying ops only changes node values; UltraView lays out, measures text
/// and draws off the main thread and hands the main thread a finished commit.
/// What needs the main thread itself (lists, focused fields, animations) comes
/// back from `apply` as `HostEffect`s for a `Stage`.
/// Not `Sendable`: a tree belongs to its session's serial queue.
public final class NodeTree {
    /// Node 0, the root the app's tree hangs from. Give it to a `NodeHostView`.
    public let root: UltraNode
    private var entries: [UInt32: Entry] = [:]
    private let onTap: @Sendable (UInt32) -> Void
    private let onFocus: @Sendable (UInt32) -> Void

    private struct Entry {
        let kind: Op.Kind
        let node: UltraNode
        let tappable: Bool
        var props: [String: Op.Value] = [:]
        var children: [UInt32] = []
        var parent: UInt32?
        /// For a row of a list: the node the list shows, which pads the row.
        var wrapper: UltraNode?
        /// The motion values last sent to the main thread.
        var motion = MotionTarget()
    }

    /// Changes collected during one `apply`.
    private struct Batch {
        var created: Set<UInt32> = []
        var lists: Set<UInt32> = []
        var fields: [UInt32: Bool] = [:]
        var motion: Set<UInt32> = []
        var removedFields: Set<UInt32> = []
    }

    private var batch = Batch()
    /// Bumped when a row's content appears, changes node or goes.
    private var rowRevisions: [UInt32: UInt64] = [:]
    /// The list each row id belongs to, for rows named before they exist.
    private var listNaming: [UInt32: UInt32] = [:]

    /// `onTap` runs on the main thread when a tappable node is pressed, with
    /// the Delight node it shows; `onFocus` when a field that isn't being
    /// edited is pressed.
    public init(onTap: @escaping @Sendable (UInt32) -> Void, onFocus: @escaping @Sendable (UInt32) -> Void = { _ in }) {
        self.onTap = onTap
        self.onFocus = onFocus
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

    /// The kind and a property of a node, for tests.
    public func kind(of id: UInt32) -> Op.Kind? { entries[id]?.kind }
    public func prop(_ name: String, of id: UInt32) -> Op.Value? { entries[id]?.props[name] }

    /// The row ids of a list, in the order the app last sent.
    public func rows(of list: UInt32) -> [UInt32] { entries[list]?.kind == .list ? entries[list]!.children : [] }

    /// Every list's id, in id order.
    public var listNodes: [UInt32] { entries.filter { $0.value.kind == .list }.keys.sorted() }

    /// Tappable nodes whose text contains `text`, in id order.
    public func tappableNodes(containing text: String) -> [UInt32] {
        entries.filter { $0.value.tappable && ($0.value.props["content"]?.text.contains(text) ?? false) }.keys.sorted()
    }

    /// The Delight node a tappable node with this text shows, for tests.
    public func tappableNode(text: String) -> UInt32? {
        entries.first { $0.value.tappable && $0.value.props["content"]?.text == text }?.key
    }

    /// Applies a batch in order and returns what the main thread has to do.
    /// Unknown nodes and properties are skipped, so an older host shows what
    /// it understands of a newer runtime.
    @discardableResult
    public func apply(_ ops: [Op]) -> [HostEffect] {
        batch = Batch()
        for op in ops {
            apply(op)
        }
        return effects()
    }

    private func apply(_ op: Op) {
        switch op {
        case let .create(id, kind, tappable):
            guard id != 0 else { return }
            if entries[id] != nil { remove(id) }
            let entry = Entry(kind: kind, node: Self.makeNode(kind), tappable: tappable)
            entry.node.debugName = "delight \(id)"
            entries[id] = entry
            batch.created.insert(id)
            if let list = listNaming[id] { wrapRow(id, of: list); restyleRows(of: list) }
            restyle(id)
            if tappable {
                let onTap = onTap
                entry.node.onPress = { onTap(id) }
                entry.node.pressedOpacity = kind == .button ? 0.5 : 0.7
            } else if kind == .field {
                let onFocus = onFocus
                entry.node.onPress = { onFocus(id) }
            }
        case let .set(id, prop, value):
            guard var entry = entries[id] else { return }
            entry.props[prop] = value
            entries[id] = entry
            if ["opacity", "scale", "offset_x", "offset_y"].contains(prop) {
                batch.motion.insert(id)
            }
            if entry.kind == .list, ["animate", "reorderable"].contains(prop) {
                batch.lists.insert(id)
            }
            if entry.kind == .list, ["gap", "padding"].contains(prop) {
                restyleRows(of: id)
            }
            if entry.kind == .field, ["value", "placeholder", "editing", "font"].contains(prop) {
                batch.fields[id] = (batch.fields[id] ?? false) || prop == "value"
            }
            restyle(id)
        case let .children(id, children):
            if id == 0 {
                root.setChildren(children.compactMap { node($0) })
                for child in children {
                    entries[child]?.parent = 0
                    restyle(child)
                }
                return
            }
            guard var entry = entries[id] else { return }
            switch entry.kind {
            case .text, .button, .spacer, .image, .field:
                return
            case .list:
                for child in entry.children { listNaming[child] = nil }
                for child in children { listNaming[child] = id }
                entry.children = children
                entries[id] = entry
                // A windowed list names rows whose content hasn't come yet:
                // they show as placeholders until it does.
                for child in children { wrapRow(child, of: id) }
                restyleRows(of: id)
                batch.lists.insert(id)
            case .column, .row, .stack:
                entry.children = children
                entries[id] = entry
                for child in children { entries[child]?.parent = id }
                entry.node.setChildren(children.compactMap { node($0) })
                if entry.kind == .stack {
                    for child in children { restyle(child) }
                }
            }
        case let .remove(id):
            let list = entries[id]?.parent.flatMap { entries[$0]?.kind == .list ? $0 : nil }
            remove(id)
            if let list {
                rowRevisions[id, default: 0] += 1
                batch.lists.insert(list)
            }
        }
    }

    /// Wraps a list's row in the node the list shows, which pads it, once
    /// the row exists; a row created after its list named it changes the
    /// list's content.
    private func wrapRow(_ row: UInt32, of list: UInt32) {
        guard var entry = entries[row] else { return }
        entry.parent = list
        if entry.wrapper == nil {
            let wrapper = UltraNode(children: [entry.node])
            wrapper.debugName = "delight row \(row)"
            entry.wrapper = wrapper
            rowRevisions[row, default: 0] += 1
            batch.lists.insert(list)
        }
        entries[row] = entry
    }

    /// Drops the node and everything under it.
    private func remove(_ id: UInt32) {
        guard let entry = entries.removeValue(forKey: id) else { return }
        if entry.kind == .field { batch.removedFields.insert(id) }
        entry.node.removeFromParent()
        for child in entry.children {
            remove(child)
        }
    }

    private func effects() -> [HostEffect] {
        var effects: [HostEffect] = []
        for id in batch.motion.sorted() {
            guard var entry = entries[id] else { continue }
            let props = entry.props
            let target = MotionTarget(
                opacity: props["opacity"]?.number ?? 1,
                scale: props["scale"]?.number ?? 1,
                offsetX: props["offset_x"]?.number ?? 0,
                offsetY: props["offset_y"]?.number ?? 0
            )
            guard target != entry.motion else { continue }
            entry.motion = target
            entries[id] = entry
            let curve = props["animate"]?.token.flatMap(MotionCurve.init(token:))
            if batch.created.contains(id) || curve == nil {
                // Nothing on screen to animate from: the node starts there.
                entry.node.updateStyle { target.apply(to: &$0) }
            }
            effects.append(.motion(MotionUpdate(
                node: id, view: entry.node, target: target,
                curve: batch.created.contains(id) ? nil : curve
            )))
        }
        for id in batch.lists.sorted() {
            guard let entry = entries[id] else { continue }
            var rowNodes: [UInt32: UltraNode] = [:]
            for row in entry.children {
                if let wrapper = entries[row]?.wrapper { rowNodes[row] = wrapper }
            }
            let animate = entry.props["animate"]?.token ?? "spring"
            effects.append(.list(ListUpdate(
                node: id, placeholder: entry.node, rows: entry.children,
                rowNodes: rowNodes, revisions: entry.children.reduce(into: [:]) { $0[$1] = rowRevisions[$1] ?? 0 },
                reorderable: entry.props["reorderable"] == .bool(true),
                curve: MotionCurve(token: animate)
            )))
        }
        for id in batch.removedFields.sorted() where entries[id] == nil {
            effects.append(.fieldRemoved(id))
        }
        for (id, valueChanged) in batch.fields.sorted(by: { $0.key < $1.key }) {
            guard let entry = entries[id] else { continue }
            let font = entry.props["font"]?.token.flatMap(Theme.font) ?? Theme.font("body")!
            effects.append(.field(FieldUpdate(
                node: id, view: entry.node, editing: entry.props["editing"] == .bool(true),
                value: entry.props["value"]?.text ?? "", placeholder: entry.props["placeholder"]?.text ?? "",
                fontSize: font.size, fontWeight: font.weight,
                valueChanged: valueChanged && !batch.created.contains(id)
            )))
        }
        return effects
    }

    private static func makeNode(_ kind: Op.Kind) -> UltraNode {
        switch kind {
        case .column, .row, .stack, .spacer, .image, .list: UltraNode()
        case .text, .button, .field: UltraTextNode()
        }
    }

    /// Pads each row of a list: half the gap above and below, and the list's
    /// padding at the sides.
    private func restyleRows(of list: UInt32) {
        guard let entry = entries[list] else { return }
        let gap = CGFloat(entry.props["gap"]?.number ?? 0)
        let padding = CGFloat(entry.props["padding"]?.number ?? 0)
        var style = Style()
        style.layout.paddings = Edges(
            top: .points(gap / 2), left: .points(padding), bottom: .points(gap / 2), right: .points(padding)
        )
        for row in entry.children {
            entries[row]?.wrapper?.style = style
        }
    }

    /// Sets the node's style and content from its kind and properties. The
    /// node's opacity and transform are left alone: the main thread animates
    /// them (see `HostEffect.motion`).
    private func restyle(_ id: UInt32) {
        guard let entry = entries[id] else { return }
        let props = entry.props
        var style = Style()
        switch entry.kind {
        case .column:
            style.flexDirection = .column
            style.alignItems = .flexStart
        case .row:
            style.flexDirection = .row
            style.alignItems = .center
        case .stack:
            style.flexDirection = .column
            style.alignItems = .stretch
            style.flexGrow = 1
        case .spacer:
            style.flex = 1
        case .button:
            style.layout.paddings = Edges(horizontal: 14, vertical: 8)
            style.borderRadius = 10
            style.backgroundColor = Theme.buttonFill
        case .list:
            style.flex = 1
            style.alignSelf = .stretch
        case .field:
            style.flexGrow = 1
            style.flexShrink = 1
        case .text, .image:
            break
        }
        if let gap = props["gap"]?.number, entry.kind != .list { style.gap = CGFloat(gap) }
        if let padding = props["padding"]?.number, entry.kind != .list {
            style.layout.paddings = Edges(all: .points(CGFloat(padding)))
        }
        if let radius = props["radius"]?.number {
            style.borderRadius = CGFloat(radius)
            style.overflow = .hidden
        }
        if let flex = props["flex"]?.number { style.flex = CGFloat(flex) }
        if let align = props["align"]?.token.flatMap(Self.align) { style.alignItems = align }
        if let justify = props["justify"]?.token.flatMap(Self.justify) { style.justifyContent = justify }
        if let background = props["background"]?.token.flatMap(Theme.color) { style.backgroundColor = background }
        if entry.parent == 0 {
            // The root fills the screen, and so does what the app puts in
            // it: a list with `flex: 1` in the app's column gets the rest.
            style.flexGrow = 1
        }
        if let parent = entry.parent, entries[parent]?.kind == .stack {
            // Every child fills the stack: the first in flow, so it sizes a
            // stack that isn't sized otherwise, the rest over it.
            if entries[parent]?.children.first == id {
                style.flexGrow = 1
                style.alignSelf = .stretch
            } else {
                style.position = .absolute
                style.layout.insets = Edges(all: .points(0))
            }
        }
        let current = entry.node.style
        style.opacity = current.opacity
        style.transform = current.transform
        entry.node.style = style

        if entry.kind == .image {
            #if canImport(UIKit)
            let source = props["source"]?.text ?? ""
            let drawing = ImageDrawing(name: source, fill: props["fit"]?.token != "fit")
            if (entry.node.drawing as? ImageDrawing) != drawing {
                entry.node.drawing = drawing
            }
            #endif
            entry.node.accessibility = Accessibility(label: nil, role: .image, hidden: true)
            return
        }

        guard let text = entry.node as? UltraTextNode else {
            if entry.tappable {
                entry.node.accessibility = Accessibility(role: .button)
            }
            return
        }
        let font = props["font"]?.token.flatMap(Theme.font) ?? Theme.font("body")!
        let defaultColor = entry.kind == .button ? Theme.accent : Theme.primary
        var color = props["color"]?.token.flatMap(Theme.color) ?? defaultColor
        let content: String
        if entry.kind == .field {
            let value = props["value"]?.text ?? ""
            content = value.isEmpty ? props["placeholder"]?.text ?? "" : value
            if value.isEmpty { color = Theme.secondary }
            text.numberOfLines = 1
        } else {
            content = props["content"]?.text ?? ""
        }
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
