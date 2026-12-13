import Foundation
import Testing
@testable import DelightHost

/// Integrates x'' = -k x - c x' with RK4 at a fine step, to check the closed
/// forms against.
private func integrate(_ spring: Spring, x0: Double, v0: Double, until t: Double) -> (x: Double, v: Double) {
    let steps = 20_000, h = t / Double(steps)
    var x = x0, v = v0
    func a(_ x: Double, _ v: Double) -> Double { -spring.stiffness * x - spring.damping * v }
    for _ in 0..<steps {
        let k1x = v, k1v = a(x, v)
        let k2x = v + h / 2 * k1v, k2v = a(x + h / 2 * k1x, v + h / 2 * k1v)
        let k3x = v + h / 2 * k2v, k3v = a(x + h / 2 * k2x, v + h / 2 * k2v)
        let k4x = v + h * k3v, k4v = a(x + h * k3x, v + h * k3v)
        x += h / 6 * (k1x + 2 * k2x + 2 * k3x + k4x)
        v += h / 6 * (k1v + 2 * k2v + 2 * k3v + k4v)
    }
    return (x, v)
}

@Suite struct SpringTests {
    static let springs: [Spring] = [
        .standard, .quick, .gentle,
        Spring(response: 0.5, dampingRatio: 0.3),
        Spring(response: 0.4, dampingRatio: 1.6),
        Spring(stiffness: 180, damping: 24),
    ]

    @Test(arguments: springs)
    func closedFormMatchesTheEquation(spring: Spring) {
        for (x0, v0) in [(100.0, 0.0), (-40.0, 900.0), (0.0, -1200.0)] {
            for t in [0.016, 0.1, 0.33, 0.8] {
                let exact = spring.state(displacement: x0, velocity: v0, at: t)
                let numeric = integrate(spring, x0: x0, v0: v0, until: t)
                #expect(abs(exact.x - numeric.x) < 1e-6)
                #expect(abs(exact.v - numeric.v) < 1e-5)
            }
        }
    }

    @Test func presetsAreWhatTheProtocolSays() {
        #expect(abs(Spring.standard.dampingRatio - 1) < 1e-12)
        #expect(abs(Spring.standard.stiffness - pow(2 * .pi / 0.35, 2)) < 1e-9)
        #expect(abs(Spring.quick.stiffness - pow(2 * .pi / 0.2, 2)) < 1e-9)
        #expect(abs(Spring.gentle.dampingRatio - 0.8) < 1e-12)
        #expect(MotionCurve(token: "spring") == .spring(.standard))
        #expect(MotionCurve(token: "none") == nil)
    }

    @Test(arguments: springs)
    func settlesWithinItsDuration(spring: Spring) {
        let duration = spring.settlingDuration(displacement: 300, velocity: -2000, epsilon: 0.01)
        #expect(duration > 0.05 && duration < 5)
        for t in stride(from: duration, to: duration + 2, by: 0.001) {
            let s = spring.state(displacement: 300, velocity: -2000, at: t)
            #expect(abs(s.x) <= 0.01)
        }
        #expect(spring.envelope(displacement: 300, velocity: -2000, at: duration * 0.98) > 0.01)
        #expect(spring.settlingDuration(displacement: 0, velocity: 0, epsilon: 0.01) == 0)
    }

    @Test func timingCurvesHaveExactEnds() {
        for curve in [TimingCurve.linear, .easeInOut, .easeOut] {
            #expect(curve.progress(at: 0).y == 0)
            #expect(abs(curve.progress(at: 1).y - 1) < 1e-12)
        }
        #expect(abs(TimingCurve.linear.progress(at: 0.3).y - 0.3) < 1e-9)
        #expect(abs(TimingCurve.easeInOut.progress(at: 0.5).y - 0.5) < 1e-9)
        #expect(TimingCurve.easeInOut.progress(at: 0).slope == 0)
    }
}

@Suite struct MotionChannelTests {
    @Test func retargetKeepsValueAndVelocity() {
        var channel = MotionChannel(0)
        channel.retarget(to: 100, at: 0, curve: .spring(.gentle))
        let before = channel.state(at: 0.12)
        let component = channel.retarget(to: -50, at: 0.12, curve: .spring(.standard))
        let after = channel.state(at: 0.12)
        #expect(component?.displacement == 150)
        #expect(component?.velocity == 0)
        #expect(channel.target == -50)
        #expect(channel.components.count == 2)
        #expect(abs(after.value - before.value) < 1e-9)
        #expect(abs(after.velocity - before.velocity) < 1e-9)
        #expect(abs(channel.value(at: 10) - -50) < 1e-6)
    }

    @Test func scaleComposesByMultiplying() {
        var channel = MotionChannel(1, composition: .multiplicative, epsilon: 0.0005)
        channel.retarget(to: 1.5, at: 0, curve: .spring(.standard))
        #expect(abs(channel.value(at: 0) - 1) < 1e-12)
        let before = channel.state(at: 0.07)
        let component = channel.retarget(to: 0.8, at: 0.07, curve: .spring(.quick))
        let after = channel.state(at: 0.07)
        #expect(abs(component!.displacement - (1.5 / 0.8 - 1)) < 1e-12)
        #expect(abs(after.value - before.value) < 1e-12)
        #expect(abs(after.velocity - before.velocity) < 1e-9)
        #expect(abs(channel.value(at: 10) - 0.8) < 1e-6)
    }

    @Test func noCurveJumpsAndSameTargetDoesNothing() {
        var channel = MotionChannel(5)
        #expect(channel.retarget(to: 5, at: 0, curve: .spring(.standard)) == nil)
        #expect(channel.retarget(to: 9, at: 0, curve: nil) == nil)
        #expect(channel.value(at: 0) == 9)
        #expect(!channel.isAnimating)
    }

    @Test func grabHandsOffValueAndVelocity() {
        var channel = MotionChannel(0)
        channel.retarget(to: 200, at: 0, curve: .spring(.gentle))
        let presented = channel.state(at: 0.09)
        let grabbed = channel.grab(at: 0.09)
        #expect(grabbed.value == presented.value && grabbed.velocity == presented.velocity)
        #expect(channel.components.isEmpty)
        #expect(channel.state(at: 0.09).velocity == presented.velocity)
        // While held, a retarget only moves the target.
        channel.retarget(to: 400, at: 0.1, curve: .spring(.standard))
        #expect(channel.value(at: 0.1) == grabbed.value)
        #expect(channel.target == 400)
    }

    @Test func releaseStartsFromTheHeldValueWithTheGivenVelocity() {
        var channel = MotionChannel(0)
        channel.grab(at: 0)
        channel.drive(to: 30, at: 0.016)
        let component = channel.release(to: 0, velocity: 800, at: 0.016, curve: .spring(.standard))
        #expect(component?.displacement == 30)
        #expect(component?.velocity == 800)
        let state = channel.state(at: 0.016)
        #expect(state.value == 30 && state.velocity == 800)
        #expect(!channel.isGrabbed)
    }

    @Test func pruningDropsOnlySettledComponents() {
        var channel = MotionChannel(0)
        let first = channel.retarget(to: 100, at: 0, curve: .spring(.quick))!
        channel.retarget(to: 300, at: 0.5, curve: .spring(.gentle))
        channel.prune(at: first.duration + 0.001)
        #expect(channel.components.count == 1)
        #expect(channel.components[0].displacement == -200)
    }

    @Test func velocityTrackerFollowsSteadyMotionAndStops() {
        var tracker = VelocityTracker()
        tracker.seed(value: 0, velocity: 50, at: 0)
        #expect(tracker.velocity(at: 0) == 50)
        for i in 1...30 {
            let t = Double(i) / 120
            tracker.add(value: 600 * t, at: t)
        }
        #expect(abs(tracker.velocity(at: 0.25) - 600) < 1e-6)
        #expect(tracker.velocity(at: 0.6) == 0)
    }

    /// The continuity test in docs/animation.md: a scripted sequence on a fake
    /// clock (animate, retarget mid-flight twice, grab, drag, release),
    /// sampled every millisecond. No step may exceed what the velocity allows,
    /// and velocity may not jump at any handover.
    @Test func everyHandoverIsContinuous() {
        var channel = MotionChannel(0)
        let dt = 0.001
        let grabAt = 0.31, releaseAt = 0.62, end = 2.0
        // Handovers: (time, action). The drag follows a smooth path starting
        // from the grabbed value and velocity, as a finger that caught it would.
        var grabbed: (value: Double, velocity: Double) = (0, 0)
        func finger(_ t: Double) -> (x: Double, v: Double) {
            let s = t - grabAt, accel = -6000.0
            return (grabbed.value + grabbed.velocity * s + 0.5 * accel * s * s, grabbed.velocity + accel * s)
        }

        var samples: [(t: Double, x: Double, v: Double)] = []
        var handovers: [Int] = []
        channel.retarget(to: 300, at: 0, curve: .spring(.gentle))
        var step = 0
        while true {
            let t = Double(step) * dt
            guard t <= end + 1e-9 else { break }
            let isHandover = [0.12, 0.2, grabAt, releaseAt].contains { abs($0 - t) < dt / 2 }
            if isHandover {
                // While held, the property is where the finger is.
                let before = channel.isGrabbed ? (value: finger(t).x, velocity: finger(t).v) : channel.state(at: t)
                if abs(t - 0.12) < dt / 2 { channel.retarget(to: -80, at: t, curve: .spring(.standard)) }
                if abs(t - 0.2) < dt / 2 { channel.retarget(to: 150, at: t, curve: .spring(.quick)) }
                if abs(t - grabAt) < dt / 2 { grabbed = channel.grab(at: t) }
                if abs(t - releaseAt) < dt / 2 {
                    let f = finger(t)
                    channel.drive(to: f.x, at: t)
                    channel.release(to: 40, velocity: f.v, at: t, curve: .spring(.gentle))
                }
                let after = channel.state(at: t)
                #expect(abs(after.value - before.value) < 1e-9, "value jumps at \(t)")
                #expect(abs(after.velocity - before.velocity) < 1e-6, "velocity jumps at \(t): \(before.velocity) → \(after.velocity)")
                handovers.append(samples.count)
            } else if channel.isGrabbed {
                channel.drive(to: finger(t).x, at: t)
            }
            let state = channel.isGrabbed ? (value: finger(t).x, velocity: finger(t).v) : channel.state(at: t)
            samples.append((t, state.value, state.velocity))
            step += 1
        }
        #expect(handovers.count == 4)

        // The largest acceleration any spring here can have: k·|x| + c·|v|.
        let worst = [Spring.gentle, .standard, .quick].map { $0.stiffness * 600 + $0.damping * 8000 }.max()!
        for (a, b) in zip(samples, samples.dropFirst()) {
            let allowed = max(abs(a.v), abs(b.v)) * dt + 0.5 * worst * dt * dt
            #expect(abs(b.x - a.x) <= allowed, "jump at \(b.t): \(a.x) → \(b.x)")
            #expect(abs(b.v - a.v) <= worst * dt, "velocity jump at \(b.t): \(a.v) → \(b.v)")
        }
        #expect(abs(samples.last!.x - 40) < 0.01)
    }
}
