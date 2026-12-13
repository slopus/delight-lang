#if canImport(UIKit)
import UIKit
import UltraView

/// An `image` node's picture: a named image from the app's asset catalog,
/// drawn into the node's bitmap off the main thread, filling the node
/// (cropping) or fitting inside it.
public struct ImageDrawing: Drawing, Equatable {
    public var name: String
    public var fill: Bool

    /// Bundles searched after the main bundle, such as a Swift package's
    /// resource bundle when the app is built from one.
    nonisolated(unsafe) public static var bundles: [Bundle] = []

    public init(name: String, fill: Bool) {
        self.name = name
        self.fill = fill
    }

    public func draw(in context: CGContext, bounds: CGRect) {
        guard let image = Self.image(named: name), image.size.width > 0, image.size.height > 0 else { return }
        let scale = fill
            ? max(bounds.width / image.size.width, bounds.height / image.size.height)
            : min(bounds.width / image.size.width, bounds.height / image.size.height)
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let rect = CGRect(x: bounds.midX - size.width / 2, y: bounds.midY - size.height / 2, width: size.width, height: size.height)
        context.saveGState()
        context.clip(to: bounds)
        UIGraphicsPushContext(context)
        image.draw(in: rect)
        UIGraphicsPopContext()
        context.restoreGState()
    }

    /// `UIImage(named:)` is thread-safe and caches what it loads.
    static func image(named name: String) -> UIImage? {
        if let image = UIImage(named: name) { return image }
        for bundle in bundles {
            if let image = UIImage(named: name, in: bundle, with: nil) { return image }
        }
        return nil
    }
}
#endif
