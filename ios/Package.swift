// swift-tools-version: 6.2

import Foundation
import PackageDescription

// One package serves three consumers, as UltraView's own does:
//   - `swift build` / `swift test` on Linux and macOS: DelightHost needs no
//     UIKit and no Rust, so it builds and its tests run anywhere.
//   - xtool: packages the `DelightApp` library product as the app.
//   - XcodeGen (`project.yml`): the Xcode app target compiles Sources/DelightApp
//     itself and links the `DelightRuntime` product.
//
// Modules, bottom to top:
//   DelightHost     ops decoding, the UltraView node tree, and the session
//                   that runs an app off the main thread. UltraView only.
//   DelightCore     the Rust app: `build/DelightCore.xcframework`, which
//                   `scripts/build-rust.sh` makes with `delight staticlib`.
//   DelightRuntime  the session's runtime over DelightCore's C interface.
//   DelightApp      the iOS app.
//
// Until the xcframework exists, everything above DelightHost is left out, so
// DelightHost still builds and tests without Rust.

let rustBuilt = FileManager.default.fileExists(
    atPath: Context.packageDirectory + "/build/DelightCore.xcframework/Info.plist"
)

let package = Package(
    name: "Delight",
    platforms: [
        .iOS(.v26),
        .macOS(.v26),
    ],
    products: [
        .library(name: "DelightHost", targets: ["DelightHost"]),
    ] + (rustBuilt ? [
        // The app. xtool expects the app to be a library product.
        .library(name: "DelightRuntime", targets: ["DelightRuntime"]),
        .library(name: "DelightApp", targets: ["DelightApp"]),
    ] : []),
    dependencies: [
        .package(url: "https://github.com/slopus/ultraview.git", revision: "f8ddf59370296aa764100049073eecdd67909ab5"),
    ],
    targets: [
        .target(
            name: "DelightHost",
            dependencies: [.product(name: "UltraView", package: "ultraview")]
        ),
        .testTarget(
            name: "DelightHostTests",
            dependencies: ["DelightHost", .product(name: "UltraView", package: "ultraview")]
        ),
    ] + (rustBuilt ? [
        .binaryTarget(name: "DelightCore", path: "build/DelightCore.xcframework"),
        .target(
            name: "DelightRuntime",
            dependencies: ["DelightHost", "DelightCore"]
        ),
        .target(
            name: "DelightApp",
            dependencies: ["DelightHost", "DelightRuntime"],
            resources: [.process("Resources")]
        ),
        .testTarget(
            // Runs the real app's Rust code: on macOS with `swift test`, and
            // in the simulator through the XcodeGen project.
            name: "DelightRuntimeTests",
            dependencies: ["DelightRuntime", "DelightHost"]
        ),
    ] : [])
)
