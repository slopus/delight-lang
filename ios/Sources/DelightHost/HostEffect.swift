import UltraView

/// What a batch of ops asks of the main thread, beyond node changes that
/// UltraView applies itself: lists to update, fields to focus, properties to
/// animate. `NodeTree` collects them on the session's queue; a `Stage`
/// applies them on main.
public enum HostEffect: Sendable, Equatable {
    case list(ListUpdate)
    case field(FieldUpdate)
    case motion(MotionUpdate)
    /// The person pressed a field that isn't being edited: focus it.
    case focus(UInt32)
    /// A field is gone: stop editing it, without a `submit`.
    case fieldRemoved(UInt32)
}

/// A list's rows, in order, and how changes to them animate.
public struct ListUpdate: Sendable, Equatable {
    public var node: UInt32
    /// The node the list is shown over: it takes the list's place in layout.
    public var placeholder: UltraNode
    /// Row ids in order, and the node each shows (its row wrapper). A row
    /// with no node yet is a placeholder: a windowed list sends row content
    /// only for the rows near the screen.
    public var rows: [UInt32]
    public var rowNodes: [UInt32: UltraNode]
    /// Bumped whenever a row's node appears or goes.
    public var revisions: [UInt32: UInt64] = [:]
    public var reorderable: Bool
    /// How inserts, removes and moves animate; nil jumps.
    public var curve: MotionCurve?

    public static func == (a: Self, b: Self) -> Bool {
        a.node == b.node && a.placeholder === b.placeholder && a.rows == b.rows
            && a.reorderable == b.reorderable && a.curve == b.curve && a.revisions == b.revisions
            && a.rowNodes.keys.sorted() == b.rowNodes.keys.sorted()
            && a.rowNodes.allSatisfy { b.rowNodes[$0.key] === $0.value }
    }
}

/// A field's state: the host shows a native text field over it while it is
/// being edited.
public struct FieldUpdate: Sendable, Equatable {
    public var node: UInt32
    public var view: UltraNode
    public var editing: Bool
    public var value: String
    public var placeholder: String
    public var fontSize: Double
    public var fontWeight: FontWeight
    /// Whether `value` came from the app in this batch (so a field being
    /// edited must show it), rather than from the person typing.
    public var valueChanged: Bool

    public static func == (a: Self, b: Self) -> Bool {
        a.node == b.node && a.view === b.view && a.editing == b.editing && a.value == b.value
            && a.placeholder == b.placeholder && a.fontSize == b.fontSize && a.fontWeight == b.fontWeight
            && a.valueChanged == b.valueChanged
    }
}

/// New targets for a node's `opacity`, `scale` and offsets. With a curve
/// they are reached by additive retargets; without one they jump.
public struct MotionUpdate: Sendable, Equatable {
    public var node: UInt32
    public var view: UltraNode
    public var target: MotionTarget
    public var curve: MotionCurve?

    public static func == (a: Self, b: Self) -> Bool {
        a.node == b.node && a.view === b.view && a.target == b.target && a.curve == b.curve
    }
}

public struct MotionTarget: Sendable, Equatable {
    public var opacity: Double = 1
    public var scale: Double = 1
    public var offsetX: Double = 0
    public var offsetY: Double = 0

    public init(opacity: Double = 1, scale: Double = 1, offsetX: Double = 0, offsetY: Double = 0) {
        self.opacity = opacity; self.scale = scale; self.offsetX = offsetX; self.offsetY = offsetY
    }

    /// The node style's `opacity` and `transform` for these values: scale
    /// about the centre, then translate.
    public func apply(to style: inout Style) {
        style.opacity = CGFloat(opacity)
        var transform: [Transform] = []
        if offsetX != 0 || offsetY != 0 { transform.append(.translate(x: CGFloat(offsetX), y: CGFloat(offsetY))) }
        if scale != 1 { transform.append(.scale(CGFloat(scale))) }
        style.transform = transform
    }
}
