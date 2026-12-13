import Foundation

/// One running piece of an animated property: a displacement that decays to
/// zero along a curve, starting at `startTime`. The renderer runs exactly
/// this as one additive animation.
public struct MotionComponent: Sendable, Equatable {
    /// Displacement at the start, in the channel's offset space (points for
    /// an additive property, `factor - 1` for a multiplicative one).
    public var displacement: Double
    /// Velocity of the displacement at the start, per second.
    public var velocity: Double
    public var startTime: Double
    public var curve: MotionCurve
    /// Seconds from `startTime` until the displacement stays within the
    /// channel's epsilon: the renderer animation's duration.
    public var duration: Double

    /// Displacement and its velocity at `time`.
    public func state(at time: Double) -> (x: Double, v: Double) {
        let t = time - startTime
        guard t > 0 else { return (displacement, velocity) }
        switch curve {
        case .spring(let spring):
            return spring.state(displacement: displacement, velocity: velocity, at: t)
        case .timing(let length, let timing):
            guard t < length else { return (0, 0) }
            let p = timing.progress(at: t / length)
            return (displacement * (1 - p.y), -displacement * p.slope / length)
        }
    }

    public func isFinished(at time: Double) -> Bool { time >= startTime + duration }
}

/// An animated scalar property as the host models it (docs/animation.md):
/// a model value (the target) plus running components, or, while a gesture
/// holds it, a value the gesture writes directly.
///
/// The presented value is `target + Σ xᵢ(t)` for an additive channel
/// (offsets, opacity) and `target · Π (1 + xᵢ(t))` for a multiplicative one
/// (scale, which Core Animation composes by multiplying transforms). Each
/// rule below keeps the presented value and its velocity continuous:
///
/// - `retarget`: the model jumps to the new target and a component that
///   starts at rest makes up the difference, so value and velocity at that
///   instant are unchanged. Running components keep running.
/// - `grab`: the presented value and velocity are read analytically, the
///   components are dropped, and `drive` writes the value from then on.
/// - `release`: one spring from the held value to the target, starting with
///   the release velocity.
///
/// The channel only describes motion; a renderer turns each returned
/// component into one additive animation.
public struct MotionChannel: Sendable, Equatable {
    public enum Composition: Sendable, Equatable { case additive, multiplicative }

    public let composition: Composition
    /// Below this distance from the target a component counts as settled.
    public let epsilon: Double
    public private(set) var target: Double
    public private(set) var components: [MotionComponent] = []
    /// The value a gesture holds the property at, while it is grabbed.
    public private(set) var held: Double?
    private var tracker = VelocityTracker()

    public init(_ value: Double, composition: Composition = .additive, epsilon: Double = 0.01) {
        self.composition = composition
        self.epsilon = epsilon
        target = value
    }

    public var isGrabbed: Bool { held != nil }

    /// The presented value at `time`.
    public func value(at time: Double) -> Double { state(at: time).value }

    /// The presented value and its velocity at `time`.
    public func state(at time: Double) -> (value: Double, velocity: Double) {
        if let held { return (held, tracker.velocity(at: time)) }
        switch composition {
        case .additive:
            var value = target, velocity = 0.0
            for component in components {
                let s = component.state(at: time)
                value += s.x
                velocity += s.v
            }
            return (value, velocity)
        case .multiplicative:
            // d/dt Π fᵢ = Σ fᵢ' Π_{j≠i} fⱼ
            let states = components.map { $0.state(at: time) }
            let product = states.reduce(1.0) { $0 * (1 + $1.x) }
            var derivative = 0.0
            for (i, s) in states.enumerated() {
                var others = 1.0
                for (j, o) in states.enumerated() where j != i { others *= 1 + o.x }
                derivative += s.v * others
            }
            return (target * product, target * derivative)
        }
    }

    /// Sets the value at once: no motion, and any running motion is dropped.
    public mutating func set(_ value: Double) {
        target = value
        components.removeAll()
        held = nil
    }

    /// Moves the target to `value`, adding one component that starts at rest
    /// and carries the presented value from the old target to the new one.
    /// Returns the component to hand to the renderer, or nil when there is
    /// nothing to animate.
    @discardableResult
    public mutating func retarget(to value: Double, at time: Double, curve: MotionCurve?) -> MotionComponent? {
        guard held == nil else { target = value; return nil }
        let old = target
        guard value != old else { return nil }
        guard let curve else { set(value); return nil }
        prune(at: time)
        target = value
        let displacement: Double
        switch composition {
        case .additive: displacement = old - value
        case .multiplicative:
            guard value != 0 else { set(value); return nil }
            displacement = old / value - 1
        }
        let component = Self.component(displacement: displacement, velocity: 0, at: time, curve: curve, epsilon: epsilon)
        components.append(component)
        return component
    }

    /// A gesture takes the property: the presented value and velocity at
    /// `time` become the held value and the velocity estimate's seed, and
    /// every component is dropped (the renderer removes their animations).
    @discardableResult
    public mutating func grab(at time: Double) -> (value: Double, velocity: Double) {
        let current = state(at: time)
        components.removeAll()
        held = current.value
        tracker = VelocityTracker()
        tracker.seed(value: current.value, velocity: current.velocity, at: time)
        return current
    }

    /// The gesture writes the value directly, once per frame.
    public mutating func drive(to value: Double, at time: Double) {
        guard held != nil else { return }
        held = value
        tracker.add(value: value, at: time)
    }

    /// The gesture lets go: the property springs from where it is held to
    /// `target`, starting with `velocity` (the gesture's own, or the tracked
    /// one when nil). Returns the component to hand to the renderer.
    @discardableResult
    public mutating func release(to value: Double, velocity: Double? = nil, at time: Double, curve: MotionCurve) -> MotionComponent? {
        guard let current = held else { return retarget(to: value, at: time, curve: curve) }
        let speed = velocity ?? tracker.velocity(at: time)
        held = nil
        target = value
        components.removeAll()
        let displacement: Double, componentVelocity: Double
        switch composition {
        case .additive:
            displacement = current - value
            componentVelocity = speed
        case .multiplicative:
            guard value != 0 else { return nil }
            displacement = current / value - 1
            componentVelocity = speed / value
        }
        guard abs(displacement) > 0 || abs(componentVelocity) > 0 else { return nil }
        let component = Self.component(displacement: displacement, velocity: componentVelocity, at: time, curve: curve, epsilon: epsilon)
        components.append(component)
        return component
    }

    /// Drops components that have settled. Their remaining displacement is
    /// within `epsilon`, which is what the renderer drops too.
    public mutating func prune(at time: Double) {
        components.removeAll { $0.isFinished(at: time) }
    }

    public var isAnimating: Bool { !components.isEmpty }

    static func component(displacement: Double, velocity: Double, at time: Double, curve: MotionCurve, epsilon: Double) -> MotionComponent {
        let duration: Double
        switch curve {
        case .spring(let spring):
            duration = spring.settlingDuration(displacement: displacement, velocity: velocity, epsilon: epsilon)
        case .timing(let length, _):
            duration = length
        }
        return MotionComponent(displacement: displacement, velocity: velocity, startTime: time, curve: curve, duration: duration)
    }
}

/// Estimates a gesture's velocity from the values it wrote: a least-squares
/// slope over the last 100 ms of samples, which ignores single-frame jitter.
public struct VelocityTracker: Sendable, Equatable {
    public static let window = 0.1
    private var samples: [(time: Double, value: Double)] = []
    private var seeded: (time: Double, velocity: Double)?

    public init() {}

    public static func == (a: Self, b: Self) -> Bool {
        a.samples.elementsEqual(b.samples) { $0 == $1 } && a.seeded?.time == b.seeded?.time && a.seeded?.velocity == b.seeded?.velocity
    }

    /// Starts from a known state: until a second sample arrives, the
    /// velocity is `velocity`.
    public mutating func seed(value: Double, velocity: Double, at time: Double) {
        samples = [(time, value)]
        seeded = (time, velocity)
    }

    public mutating func add(value: Double, at time: Double) {
        samples.append((time, value))
        let cutoff = time - Self.window
        if let first = samples.firstIndex(where: { $0.time >= cutoff }), first > 0 {
            // Keep one sample before the window so a slow drag still has two.
            samples.removeFirst(first - 1)
        }
        if samples.count > 1 { seeded = nil }
    }

    public func velocity(at time: Double) -> Double {
        if let seeded { return seeded.velocity }
        guard samples.count > 1, let last = samples.last else { return 0 }
        // A finger that stopped has no velocity, however it moved before.
        if time - last.time > Self.window { return 0 }
        let recent = samples.filter { $0.time >= last.time - Self.window }
        let points = recent.count > 1 ? recent : Array(samples.suffix(2))
        let n = Double(points.count)
        let meanT = points.reduce(0) { $0 + $1.time } / n
        let meanX = points.reduce(0) { $0 + $1.value } / n
        var num = 0.0, den = 0.0
        for p in points {
            num += (p.time - meanT) * (p.value - meanX)
            den += (p.time - meanT) * (p.time - meanT)
        }
        return den > 0 ? num / den : 0
    }
}
