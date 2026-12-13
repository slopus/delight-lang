import Foundation

/// A damped spring of mass 1, solved in closed form.
///
/// Everything here is analytic: for any time the host knows a spring's
/// displacement and velocity without asking the renderer, which runs the same
/// equation (`CASpringAnimation` on iOS). That is what lets an animation be
/// retargeted, grabbed and released without a jump (docs/animation.md).
public struct Spring: Sendable, Equatable {
    public var stiffness: Double
    public var damping: Double

    public init(stiffness: Double, damping: Double) {
        precondition(stiffness > 0 && damping > 0, "a spring needs positive stiffness and damping")
        self.stiffness = stiffness
        self.damping = damping
    }

    /// A spring that takes about `response` seconds per oscillation (or to
    /// mostly settle, when critically damped), with damping ratio
    /// `dampingRatio`: 1 is critical, below 1 bounces.
    public init(response: Double, dampingRatio: Double) {
        let omega = 2 * Double.pi / response
        self.init(stiffness: omega * omega, damping: 2 * dampingRatio * omega)
    }

    /// The `animate:` presets in docs/protocol.md.
    public static let standard = Spring(response: 0.35, dampingRatio: 1)
    public static let quick = Spring(response: 0.2, dampingRatio: 1)
    public static let gentle = Spring(response: 0.55, dampingRatio: 0.8)

    /// Undamped angular frequency.
    public var omega: Double { stiffness.squareRoot() }
    public var dampingRatio: Double { damping / (2 * omega) }

    /// Displacement from the target and velocity `t` seconds after starting
    /// at displacement `x0` with velocity `v0`.
    public func state(displacement x0: Double, velocity v0: Double, at t: Double) -> (x: Double, v: Double) {
        guard t > 0 else { return (x0, v0) }
        let w = omega, zeta = dampingRatio
        if abs(zeta - 1) < 1e-6 {
            let b = v0 + w * x0, decay = exp(-w * t)
            return (decay * (x0 + b * t), decay * (v0 - w * b * t))
        }
        if zeta < 1 {
            let a = zeta * w, wd = w * (1 - zeta * zeta).squareRoot()
            let decay = exp(-a * t), c = cos(wd * t), s = sin(wd * t)
            let x = decay * (x0 * c + (v0 + a * x0) / wd * s)
            let v = decay * (v0 * c - (a * v0 + w * w * x0) / wd * s)
            return (x, v)
        }
        let root = (zeta * zeta - 1).squareRoot()
        let r1 = -w * (zeta - root), r2 = -w * (zeta + root)
        let c1 = (v0 - r2 * x0) / (r1 - r2), c2 = x0 - c1
        let e1 = exp(r1 * t), e2 = exp(r2 * t)
        return (c1 * e1 + c2 * e2, c1 * r1 * e1 + c2 * r2 * e2)
    }

    /// An upper bound on |displacement| + |velocity| / omega at `t`, which
    /// decays to zero; used to decide when the motion is over.
    func envelope(displacement x0: Double, velocity v0: Double, at t: Double) -> Double {
        let w = omega, zeta = dampingRatio
        if abs(zeta - 1) < 1e-6 {
            let b = v0 + w * x0, decay = exp(-w * t)
            return decay * (abs(x0) + abs(b) * t) + decay * (abs(v0) + w * abs(b) * t) / w
        }
        if zeta < 1 {
            let a = zeta * w, wd = w * (1 - zeta * zeta).squareRoot(), decay = exp(-a * t)
            let position = abs(x0) + abs((v0 + a * x0) / wd)
            let velocity = abs(v0) + abs((a * v0 + w * w * x0) / wd)
            return decay * (position + velocity / w)
        }
        let root = (zeta * zeta - 1).squareRoot()
        let r1 = -w * (zeta - root), r2 = -w * (zeta + root)
        let c1 = (v0 - r2 * x0) / (r1 - r2), c2 = x0 - c1
        let e1 = exp(r1 * t), e2 = exp(r2 * t)
        return abs(c1) * e1 + abs(c2) * e2 + (abs(c1 * r1) * e1 + abs(c2 * r2) * e2) / w
    }

    /// Seconds until displacement stays within `epsilon` of the target (and
    /// velocity within `epsilon * omega`) for good: the duration to give the
    /// renderer's animation, after which it may be removed without a visible
    /// step.
    public func settlingDuration(displacement x0: Double, velocity v0: Double, epsilon: Double) -> Double {
        guard envelope(displacement: x0, velocity: v0, at: 0) > epsilon else { return 0 }
        // The envelope is a decaying exponential times a polynomial of degree
        // at most one: find where it last exceeds epsilon by stepping, then
        // refine by bisection.
        let step = 1.0 / 240
        var t = step
        while t < 60, envelope(displacement: x0, velocity: v0, at: t) > epsilon {
            t += step
        }
        var low = t - step, high = t
        for _ in 0..<40 {
            let mid = (low + high) / 2
            if envelope(displacement: x0, velocity: v0, at: mid) > epsilon { low = mid } else { high = mid }
        }
        return high
    }
}

/// A cubic Bézier timing curve from (0, 0) to (1, 1), as CSS and Core
/// Animation define it.
public struct TimingCurve: Sendable, Equatable {
    public var x1: Double, y1: Double, x2: Double, y2: Double

    public init(_ x1: Double, _ y1: Double, _ x2: Double, _ y2: Double) {
        self.x1 = x1; self.y1 = y1; self.x2 = x2; self.y2 = y2
    }

    public static let linear = TimingCurve(0, 0, 1, 1)
    public static let easeInOut = TimingCurve(0.42, 0, 0.58, 1)
    public static let easeOut = TimingCurve(0, 0, 0.58, 1)

    /// Progress and its derivative by `x` at `x` in 0...1.
    public func progress(at x: Double) -> (y: Double, slope: Double) {
        let x = min(1, max(0, x))
        let s = parameter(for: x)
        let dx = Self.derivative(s, x1, x2), dy = Self.derivative(s, y1, y2)
        return (Self.bezier(s, y1, y2), dx == 0 ? (dy == 0 ? 0 : .infinity) : dy / dx)
    }

    private func parameter(for x: Double) -> Double {
        var s = x
        for _ in 0..<8 {
            let error = Self.bezier(s, x1, x2) - x
            if abs(error) < 1e-12 { return s }
            let slope = Self.derivative(s, x1, x2)
            guard slope > 1e-9 else { break }
            s -= error / slope
            if s < 0 || s > 1 { break }
        }
        var low = 0.0, high = 1.0
        s = x
        for _ in 0..<60 {
            s = (low + high) / 2
            if Self.bezier(s, x1, x2) < x { low = s } else { high = s }
        }
        return s
    }

    private static func bezier(_ s: Double, _ p1: Double, _ p2: Double) -> Double {
        let u = 1 - s
        return 3 * u * u * s * p1 + 3 * u * s * s * p2 + s * s * s
    }

    private static func derivative(_ s: Double, _ p1: Double, _ p2: Double) -> Double {
        let u = 1 - s
        return 3 * u * u * p1 + 6 * u * s * (p2 - p1) + 3 * s * s * (1 - p2)
    }
}

/// How a component of motion travels from its start to its target.
public enum MotionCurve: Sendable, Equatable {
    case spring(Spring)
    /// A timing curve over a fixed duration. It can't take an initial
    /// velocity, and it is continuous in velocity on a retarget only when
    /// the curve starts flat (as ease-in-out does).
    case timing(duration: Double, TimingCurve)

    /// The curve an `animate:` token names; nil for `none` and unknown ones.
    public init?(token: String) {
        switch token {
        case "spring": self = .spring(.standard)
        case "quick": self = .spring(.quick)
        case "gentle": self = .spring(.gentle)
        default: return nil
        }
    }
}
