#if canImport(UIKit)
import QuartzCore
import Testing
import UIKit
import UltraView
@testable import DelightHost

/// Core Animation runs what the analytic model describes: sampled while
/// animations run, the presentation layer matches the model's value.
@MainActor
var window: UIWindow {
    UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first!
}

@MainActor
@Suite(.serialized) struct MotionLayerTests {
    /// Waits `seconds`, letting Core Animation's clock run.
    func wait(_ seconds: Double) async {
        try? await Task.sleep(for: .seconds(seconds))
    }

    /// Writes a model value without an implicit animation, as the host does.
    func setModel(_ body: () -> Void) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        body()
        CATransaction.commit()
    }

    func layer() -> CALayer {
        let layer = CALayer()
        layer.bounds = CGRect(x: 0, y: 0, width: 100, height: 100)
        layer.position = CGPoint(x: 200, y: 300)
        layer.backgroundColor = UIColor.red.cgColor
        window.layer.addSublayer(layer)
        return layer
    }

    /// Compares at a time just read: the presentation is evaluated for the
    /// current media time too.
    func compare(_ layer: CALayer, _ read: (CALayer) -> Double, _ channel: MotionChannel, tolerance: Double) {
        let time = CACurrentMediaTime()
        guard let presented = layer.presentation() else { Issue.record("no presentation"); return }
        let model = channel.value(at: layer.convertTime(time, to: nil))
        let shown = read(presented)
        #expect(abs(shown - model) < tolerance, "presented \(shown), model \(model)")
    }

    @Test func retargetedOffsetsSumOnThePosition() async {
        let layer = layer()
        var channel = MotionLayer.Property.offsetY.channel(0)
        let start = MotionLayer.now
        if let c = channel.retarget(to: 120, at: start, curve: .spring(.gentle)) {
            MotionLayer.add(c, keyPath: "position.y", composition: .additive, to: layer)
        }
        setModel { layer.position.y = 300 + 120 }
        CATransaction.flush()
        await wait(0.08)
        compare(layer, { $0.position.y - 300 }, channel, tolerance: 1.5)
        let now = MotionLayer.now
        if let c = channel.retarget(to: -40, at: now, curve: .spring(.standard)) {
            MotionLayer.add(c, keyPath: "position.y", composition: .additive, to: layer)
        }
        setModel { layer.position.y = 300 - 40 }
        CATransaction.flush()
        for _ in 0..<5 {
            await wait(0.05)
            compare(layer, { $0.position.y - 300 }, channel, tolerance: 1.5)
        }
        #expect(layer.animationKeys()?.count == 2)
    }

    @Test func scaleRetargetsAddOnTheTransform() async {
        let layer = layer()
        var channel = MotionLayer.Property.scale.channel(1)
        if let c = channel.retarget(to: 1.5, at: MotionLayer.now, curve: .spring(.standard)) {
            for keyPath in MotionLayer.Property.scale.keyPaths { MotionLayer.add(c, keyPath: keyPath, composition: .additive, to: layer) }
        }
        setModel { layer.transform = CATransform3DMakeScale(1.5, 1.5, 1) }
        CATransaction.flush()
        await wait(0.06)
        if let c = channel.retarget(to: 0.5, at: MotionLayer.now, curve: .spring(.quick)) {
            for keyPath in MotionLayer.Property.scale.keyPaths { MotionLayer.add(c, keyPath: keyPath, composition: .additive, to: layer) }
        }
        setModel { layer.transform = CATransform3DMakeScale(0.5, 0.5, 1) }
        CATransaction.flush()
        for _ in 0..<5 {
            await wait(0.04)
            compare(layer, { Double($0.transform.m11) }, channel, tolerance: 0.02)
        }
    }

    @Test func opacityAndReleaseVelocity() async {
        let layer = layer()
        var channel = MotionLayer.Property.opacity.channel(1)
        channel.grab(at: MotionLayer.now)
        channel.drive(to: 0.4, at: MotionLayer.now)
        if let c = channel.release(to: 1, velocity: -3, at: MotionLayer.now, curve: .spring(.gentle)) {
            MotionLayer.add(c, keyPath: "opacity", composition: .additive, to: layer)
        }
        setModel { layer.opacity = 1 }
        CATransaction.flush()
        for _ in 0..<5 {
            await wait(0.04)
            compare(layer, { Double($0.opacity) }, channel, tolerance: 0.02)
        }
    }

    /// A velocity with no distance has no spring to normalise by: it
    /// becomes keyframes sampled from the model.
    @Test func velocityOnlyBecomesKeyframes() {
        let component = MotionComponent(displacement: 0, velocity: 500, startTime: 0, curve: .spring(.standard), duration: 0.6)
        let animation = MotionLayer.animation(for: component, keyPath: "position.y", composition: .additive)
        let keyframes = animation as? CAKeyframeAnimation
        #expect(keyframes != nil)
        #expect(keyframes?.isAdditive == true)
        #expect((keyframes?.values?.first as? Double) == 0)
        #expect(abs((keyframes?.values?.last as? Double) ?? 1) < 0.05)
        let spring = MotionLayer.animation(
            for: MotionComponent(displacement: 10, velocity: -20, startTime: 0, curve: .spring(.gentle), duration: 1),
            keyPath: "opacity", composition: .additive
        ) as? CASpringAnimation
        #expect(spring.map { Double($0.initialVelocity) } == 2)
        #expect(spring.map { Double($0.stiffness) } == Spring.gentle.stiffness)
        #expect(spring?.fromValue as? Double == 10)
    }

    @Test func listSpringsMatchTheProtocolsSprings() {
        for spring in [Spring.standard, .quick, .gentle] {
            let transition = ListTransition.delight(.spring(spring))
            guard case .dampedSpring(let damping) = transition.curve else { Issue.record("not a spring"); continue }
            // Playing a stiffness-180 spring at 1/factor speed.
            let factor = transition.durationFactor
            #expect(abs(180 / (factor * factor) - spring.stiffness) < 1e-6)
            #expect(abs(damping / factor - spring.damping) < 1e-6)
        }
        #expect(ListTransition.delight(nil).isImmediate)
    }
}
#endif
