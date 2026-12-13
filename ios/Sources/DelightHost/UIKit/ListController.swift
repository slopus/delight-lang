#if canImport(UIKit)
import UIKit
import UltraView

extension ListTransition {
    /// The list transition that runs `curve` exactly. UltraList's springs have
    /// stiffness 180; playing one at `1 / factor` speed gives stiffness
    /// `180 / factor²` and damping `damping / factor`, so any spring maps.
    static func delight(_ curve: MotionCurve?) -> ListTransition {
        switch curve {
        case nil:
            return .none
        case .timing(let duration, let timing)?:
            return ListTransition(duration: duration, curve: .bezier(timing.x1, timing.y1, timing.x2, timing.y2))
        case .spring(let spring)?:
            let factor = (180 / spring.stiffness).squareRoot()
            let duration = spring.settlingDuration(displacement: 1000, velocity: 0, epsilon: 0.01)
            return ListTransition(duration: duration, curve: .dampedSpring(damping: spring.damping * factor), durationFactor: factor)
        }
    }
}

/// A Delight `list` on an `UltraListView`: its rows are `NodeRow`s keyed by
/// node id, so inserts, removes and moves animate on the list's own
/// additive tracks. A `reorderable` list lets a long press lift a row.
@MainActor
final class ListController: NSObject, UIGestureRecognizerDelegate {
    let id: UInt32
    let view = UltraListView()
    private(set) var update: ListUpdate
    /// Row ids in the order the list shows them.
    private(set) var shown: [UInt32] = []
    private var rows: [UInt32: NodeRow] = [:]
    private let send: (Event) -> Void
    private lazy var lift = UILongPressGestureRecognizer(target: self, action: #selector(lifted(_:)))
    private var drag: Drag?
    /// Updates from the app that arrived during a drag, applied on drop.
    private var deferred: ListUpdate?
    /// Main-thread seconds spent in `applyChanges`, newest last.
    private(set) var applyTimes: [Double] = []

    /// A lifted row: a snapshot of it follows the finger, the row itself is
    /// hidden in the list, which keeps moving the other rows out of its way.
    private struct Drag {
        var row: UInt32
        var from: Int
        var index: Int
        let snapshot: UIView
        var y: MotionChannel
        var scale: MotionChannel
        /// The finger's distance from the snapshot's centre.
        var grabOffset: Double
        var dropped = false
        var settles: Double = 0
    }

    init(update: ListUpdate, send: @escaping (Event) -> Void) {
        id = update.node
        self.update = update
        self.send = send
        super.init()
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.defaultTransition = .delight(.spring(.standard))
        view.accessibilityIdentifier = "list-\(update.node)"
        lift.minimumPressDuration = 0.3
        lift.delegate = self
        view.addGestureRecognizer(lift)
        view.onVisibleWindowChanged = { [weak self] in self?.requestWindow() }
        apply(update)
    }

    /// Shows the list over its placeholder's view, once that view exists.
    func attach() {
        guard let host = update.placeholder.view, view.superview !== host else { return }
        view.frame = host.bounds
        host.addSubview(view)
    }

    func apply(_ next: ListUpdate) {
        if drag != nil {
            deferred = next
            return
        }
        update = next
        lift.isEnabled = next.reorderable
        attach()
        show(next.rows, transition: .delight(next.curve))
    }

    private func show(_ order: [UInt32], transition: ListTransition) {
        var changed = order != shown
        let items: [any ListRow] = order.map { id in
            let revision = update.revisions[id] ?? 0
            if let row = rows[id], row.revision == revision { return row }
            changed = true
            let row: NodeRow
            if let node = update.rowNodes[id] {
                row = NodeRow(identity: String(id), revision: revision) { node }
            } else {
                // Content not sent yet, or dropped far outside the window
                // (a windowed list): hold the row's place at its last
                // measured height, or the height rows have had so far.
                let height = measured[id] ?? estimatedHeight
                row = NodeRow(identity: String(id), revision: revision) {
                    var style = Style()
                    style.height = .points(height)
                    return UltraNode(style: style)
                }
            }
            rows[id] = row
            return row
        }
        if rows.count > order.count {
            let kept = Set(order)
            rows = rows.filter { kept.contains($0.key) }
        }
        guard changed else { return }
        // Filling or dropping a row of a windowed list is not a change the
        // person made: only moves, inserts and removals animate.
        let animated = order != shown || Set(order) != Set(shown)
        var transition = animated ? transition : .none
        let fade = !transition.isImmediate && Self.comesFromAfar(old: shown, new: order, loaded: view.loadedIndexRange)
        let snapshot = fade ? view.snapshotView(afterScreenUpdates: false) : nil
        if fade { transition = .none }
        let start = CACurrentMediaTime()
        view.applyChanges(items: items, transition: transition)
        shown = order
        applyTimes.append(CACurrentMediaTime() - start)
        if applyTimes.count > 256 { applyTimes.removeFirst(applyTimes.count - 256) }
        if let snapshot { crossfade(from: snapshot) }
        requestWindow()
    }

    /// Whether most rows that will be on screen were far away before: a sort
    /// of thousands of rows. Flying each in from thousands of points away
    /// would leave the screen empty while they pass, so such a change
    /// crossfades instead; nearby moves keep their springs.
    static func comesFromAfar(old: [UInt32], new: [UInt32], loaded: Range<Int>) -> Bool {
        guard !loaded.isEmpty, loaded.upperBound <= old.count else { return false }
        let near = Set(old[max(0, loaded.lowerBound - loaded.count)..<min(old.count, loaded.upperBound + loaded.count)])
        let incoming = new[min(loaded.lowerBound, new.count)..<min(loaded.upperBound, new.count)]
        guard !incoming.isEmpty else { return false }
        let far = incoming.filter { !near.contains($0) }.count
        return far * 2 > incoming.count
    }

    /// Fades the old picture out over the new rows, on the list's spring,
    /// in the render server.
    private func crossfade(from snapshot: UIView) {
        snapshot.frame = view.bounds
        snapshot.isUserInteractionEnabled = false
        view.addSubview(snapshot)
        var opacity = MotionLayer.Property.opacity.channel(1)
        guard let fade = opacity.retarget(to: 0, at: MotionLayer.now, curve: update.curve ?? .spring(.standard)) else {
            snapshot.removeFromSuperview()
            return
        }
        MotionLayer.add(fade, keyPath: "opacity", composition: .additive, to: snapshot.layer)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        snapshot.layer.opacity = 0
        CATransaction.commit()
        DispatchQueue.main.asyncAfter(deadline: .now() + fade.duration) { snapshot.removeFromSuperview() }
    }

    /// The mean height of the rows laid out so far, for placeholders.
    private var estimatedHeight: CGFloat {
        recordHeights()
        return measured.isEmpty ? lastEstimate : measuredTotal / CGFloat(measured.count)
    }
    /// Last laid-out height of each filled row.
    private var measured: [UInt32: CGFloat] = [:]
    private var measuredTotal: CGFloat = 0

    private func recordHeights() {
        for index in view.loadedIndexRange where index < shown.count {
            let id = shown[index]
            guard update.rowNodes[id] != nil, rows[id]?.revision == update.revisions[id] ?? 0,
                  let height = view.settledFrame(at: index)?.height, height > 0 else { continue }
            measuredTotal += height - (measured[id] ?? 0)
            measured[id] = height
        }
    }
    private var lastEstimate: CGFloat = 72

    // MARK: Windowing

    /// The rows the app was last asked to send content for.
    private var requested: Range<Int>?

    /// Asks the app for the content of the rows around the loaded ones, when
    /// they move out of the window last asked for.
    func requestWindow() {
        guard !shown.isEmpty else { return }
        recordHeights()
        let loaded = view.loadedIndexRange.isEmpty ? 0..<min(shown.count, 1) : view.loadedIndexRange
        let margin = 20
        let wanted = max(0, loaded.lowerBound - margin)..<min(shown.count, loaded.upperBound + margin)
        let missing = shown[wanted].contains { update.rowNodes[$0] == nil }
        if let requested, requested.lowerBound <= loaded.lowerBound, requested.upperBound >= loaded.upperBound, !missing { return }
        guard missing || requested == nil || !(requested!.lowerBound <= wanted.lowerBound && requested!.upperBound >= wanted.upperBound) else { return }
        if requested == wanted { return }
        requested = wanted
        send(.window(list: id, from: wanted.lowerBound, to: wanted.upperBound))
    }

    // MARK: Reordering

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        update.reorderable && !view.isDragging && !view.isDecelerating && index(at: gestureRecognizer.location(in: view)) != nil
    }

    private func index(at point: CGPoint) -> Int? {
        view.loadedIndexRange.first { view.presentedFrame(at: $0)?.contains(point) == true }
    }

    @objc private func lifted(_ press: UILongPressGestureRecognizer) {
        let point = press.location(in: view)
        let now = MotionLayer.now
        switch press.state {
        case .began:
            grab(at: point, now: now)
        case .changed:
            move(to: point, now: now)
        case .ended, .cancelled, .failed:
            drop(now: now)
        default:
            break
        }
    }

    private func grab(at point: CGPoint, now: Double) {
        guard let index = index(at: point), let frame = view.presentedFrame(at: index),
              let rowView = view.loadedItemView(at: index) else { return }
        let row = shown[index]
        // A row still settling from an earlier drop is caught where it is.
        var y = MotionChannel(frame.midY), scale = MotionLayer.Property.scale.channel(1)
        let snapshot: UIView
        if let previous = drag, previous.row == row {
            y = previous.y
            scale = previous.scale
            snapshot = previous.snapshot
            MotionLayer.removeAnimations(keyPath: "position.y", from: snapshot.layer)
        } else {
            finishDrop()
            guard let image = rowView.snapshotView(afterScreenUpdates: false) else { return }
            snapshot = image
            snapshot.frame = frame
            snapshot.layer.shadowColor = UIColor.black.cgColor
            snapshot.layer.shadowOpacity = 0.18
            snapshot.layer.shadowRadius = 12
            snapshot.layer.shadowOffset = CGSize(width: 0, height: 6)
            view.addSubview(snapshot)
            rowView.isHidden = true
        }
        let held = y.grab(at: now)
        snapshot.layer.position.y = held.value
        if let lift = scale.retarget(to: 1.03, at: now, curve: .spring(.quick)) {
            for keyPath in MotionLayer.Property.scale.keyPaths {
                MotionLayer.add(lift, keyPath: keyPath, composition: .additive, to: snapshot.layer)
            }
        }
        snapshot.layer.transform = CATransform3DMakeScale(1.03, 1.03, 1)
        drag = Drag(row: row, from: index, index: index, snapshot: snapshot, y: y, scale: scale, grabOffset: point.y - held.value)
        setScrolling(enabled: false)
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    private func move(to point: CGPoint, now: Double) {
        guard var drag, !drag.dropped else { return }
        let bounds = view.bounds
        let y = min(max(point.y - drag.grabOffset, bounds.minY), bounds.maxY)
        drag.y.drive(to: y, at: now)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        drag.snapshot.layer.position.y = y
        CATransaction.commit()
        // The row takes the slot under the snapshot's centre; the others
        // make way on the list's springs.
        if let target = view.loadedIndexRange.first(where: { view.settledFrame(at: $0).map { y >= $0.minY && y < $0.maxY } == true }),
           target != drag.index {
            var order = shown
            order.remove(at: drag.index)
            order.insert(drag.row, at: target)
            drag.index = target
            self.drag = drag
            show(order, transition: .delight(update.curve ?? .spring(.standard)))
            UISelectionFeedbackGenerator().selectionChanged()
        }
        self.drag = drag
    }

    private func drop(now: Double) {
        guard var drag, !drag.dropped else { return }
        drag.dropped = true
        setScrolling(enabled: true)
        let slot = view.settledFrame(at: drag.index).map { Double($0.midY) } ?? drag.y.value(at: now)
        let curve = MotionCurve.spring(.standard)
        if let settle = drag.y.release(to: slot, at: now, curve: curve) {
            MotionLayer.add(settle, keyPath: "position.y", composition: .additive, to: drag.snapshot.layer)
            drag.settles = max(drag.settles, now + settle.duration)
        }
        if let land = drag.scale.retarget(to: 1, at: now, curve: curve) {
            for keyPath in MotionLayer.Property.scale.keyPaths {
                MotionLayer.add(land, keyPath: keyPath, composition: .additive, to: drag.snapshot.layer)
            }
            drag.settles = max(drag.settles, now + land.duration)
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        drag.snapshot.layer.position.y = slot
        drag.snapshot.layer.transform = CATransform3DIdentity
        CATransaction.commit()
        self.drag = drag
        if drag.from != drag.index {
            send(.move(list: id, from: drag.from, to: drag.index))
        }
        let row = drag.row
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, drag.settles - now)) { [weak self] in
            guard let self, let drag = self.drag, drag.row == row, drag.dropped, MotionLayer.now >= drag.settles - 0.001 else { return }
            self.finishDrop()
        }
    }

    /// Puts the dropped row back in the list and applies what the app sent
    /// meanwhile.
    private func finishDrop() {
        guard let drag else { return }
        drag.snapshot.removeFromSuperview()
        if let index = shown.firstIndex(of: drag.row) {
            view.loadedItemView(at: index)?.isHidden = false
        }
        for rowView in view.loadedItemViews { rowView.isHidden = false }
        self.drag = nil
        if let deferred {
            self.deferred = nil
            apply(deferred)
        }
    }

    private func setScrolling(enabled: Bool) {
        for recognizer in view.scrollGestureHostView.gestureRecognizers ?? [] where recognizer is UIPanGestureRecognizer {
            recognizer.isEnabled = enabled
        }
    }

    // MARK: Inspection

    var isDragging: Bool { drag != nil && drag?.dropped == false }

    /// The ids of the rows on screen, top to bottom, where they are now.
    func visibleOrder() -> [UInt32] {
        view.loadedIndexRange
            .compactMap { index in view.presentedFrame(at: index).map { (shown[index], $0) } }
            .filter { $0.1.intersects(view.bounds) }
            .sorted { $0.1.midY < $1.1.midY }
            .map(\.0)
    }
}
#endif
