#if canImport(UIKit)
import QuartzCore
import UltraView

/// Turns the analytic model's components into Core Animation animations,
/// which the render server runs (docs/animation.md).
///
/// Every component becomes one additive animation from its displacement to
/// zero, on the same curve and start time the model uses, so the model's
/// value at any instant is what the screen shows. Springs become
/// `CASpringAnimation`s with the same mass, stiffness and damping; a
/// component that has only velocity, or a timing curve, becomes keyframes
/// sampled from the model.
@MainActor
public enum MotionLayer {
    /// The layer property a channel drives.
    public enum Property: String, Sendable, CaseIterable {
        case opacity, scale, offsetX, offsetY

        /// `transform.scale` is the mean of all three axes, and a 2D
        /// scale leaves z at 1, so scale animates x and y separately.
        var keyPaths: [String] {
            switch self {
            case .opacity: ["opacity"]
            case .scale: ["transform.scale.x", "transform.scale.y"]
            // Offsets animate the position, which sums plainly with the
            // model's position whatever the transform holds.
            case .offsetX: ["position.x"]
            case .offsetY: ["position.y"]
            }
        }

        /// Core Animation sums additive animations of a scale axis with the
        /// model's scale (checked in MotionLayerTests), so every property
        /// here is additive.
        var composition: MotionChannel.Composition { .additive }

        var epsilon: Double {
            switch self {
            case .opacity: 0.001
            case .scale: 0.0005
            case .offsetX, .offsetY: 0.01
            }
        }

        public func channel(_ value: Double) -> MotionChannel {
            MotionChannel(value, composition: composition, epsilon: epsilon)
        }
    }

    /// The clock the model runs on: Core Animation's, in seconds.
    public static var now: Double { CACurrentMediaTime() }

    private static var serial = 0

    /// Adds one component's animation to `layer` for `keyPath`.
    public static func add(_ component: MotionComponent, keyPath: String, composition: MotionChannel.Composition, to layer: CALayer) {
        let animation = animation(for: component, keyPath: keyPath, composition: composition)
        animation.beginTime = layer.convertTime(component.startTime, from: nil)
        serial += 1
        layer.add(animation, forKey: "delight.\(keyPath).\(serial)")
    }

    /// Removes every animation this file added for `keyPath`.
    public static func removeAnimations(keyPath: String, from layer: CALayer) {
        let prefix = "delight.\(keyPath)."
        for key in layer.animationKeys() ?? [] where key.hasPrefix(prefix) {
            layer.removeAnimation(forKey: key)
        }
    }

    static func animation(for component: MotionComponent, keyPath: String, composition: MotionChannel.Composition) -> CAPropertyAnimation {
        let base = composition == .additive ? 0.0 : 1.0
        let x0 = component.displacement, v0 = component.velocity
        if case .spring(let spring) = component.curve, abs(x0) > 1e-9, abs(v0 / x0) < 1e4 {
            let animation = CASpringAnimation(keyPath: keyPath)
            animation.mass = 1
            animation.stiffness = spring.stiffness
            animation.damping = spring.damping
            // Core Animation's velocity is in distances (to - from) per second.
            animation.initialVelocity = -v0 / x0
            animation.fromValue = base + x0
            animation.toValue = base
            animation.duration = component.duration
            configure(animation)
            return animation
        }
        let animation = CAKeyframeAnimation(keyPath: keyPath)
        let steps = max(2, Int((component.duration * 120).rounded(.up)))
        animation.values = (0...steps).map { i in
            base + component.state(at: component.startTime + component.duration * Double(i) / Double(steps)).x
        }
        animation.calculationMode = .linear
        animation.duration = component.duration
        configure(animation)
        return animation
    }

    private static func configure(_ animation: CAPropertyAnimation) {
        animation.isAdditive = true
        animation.fillMode = .backwards
        animation.isRemovedOnCompletion = true
        animation.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
    }
}

/// The four animated properties of one node's view, kept as analytic
/// channels.
@MainActor
final class NodeMotion {
    private(set) var channels: [MotionLayer.Property: MotionChannel]

    init(_ target: MotionTarget) {
        channels = [
            .opacity: MotionLayer.Property.opacity.channel(target.opacity),
            .scale: MotionLayer.Property.scale.channel(target.scale),
            .offsetX: MotionLayer.Property.offsetX.channel(target.offsetX),
            .offsetY: MotionLayer.Property.offsetY.channel(target.offsetY),
        ]
    }

    /// Retargets each property and adds the new components to `layer`.
    func retarget(to target: MotionTarget, curve: MotionCurve?, at time: Double, layer: CALayer?) {
        let values: [MotionLayer.Property: Double] = [
            .opacity: target.opacity, .scale: target.scale, .offsetX: target.offsetX, .offsetY: target.offsetY,
        ]
        for (property, value) in values {
            guard var channel = channels[property] else { continue }
            channel.prune(at: time)
            if layer == nil {
                channel.set(value)
            } else if let component = channel.retarget(to: value, at: time, curve: curve), let layer {
                for keyPath in property.keyPaths {
                    MotionLayer.add(component, keyPath: keyPath, composition: property.composition, to: layer)
                }
            } else if curve == nil, let layer {
                for keyPath in property.keyPaths { MotionLayer.removeAnimations(keyPath: keyPath, from: layer) }
            }
            channels[property] = channel
        }
        if let layer {
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            layer.opacity = Float(target.opacity)
            layer.transform = Self.transform(target)
            CATransaction.commit()
        }
    }

    /// The model transform for a target: scale about the centre, then
    /// translate, as `MotionTarget.apply(to:)` sets the node's style.
    static func transform(_ target: MotionTarget) -> CATransform3D {
        CATransform3DConcat(
            CATransform3DMakeScale(target.scale, target.scale, 1),
            CATransform3DMakeTranslation(target.offsetX, target.offsetY, 0)
        )
    }

    var isAnimating: Bool { channels.values.contains { $0.isAnimating } }
}
#endif
