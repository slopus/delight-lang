import DelightCore
import DelightHost
import Foundation

/// A Delight app linked into this binary, through the C interface in
/// ffi/include/delight.h. `Session` calls it from one serial queue only.
public final class CoreRuntime: AppRuntime {
    private let handle: UInt64

    /// Opens the first linked app.
    public init() {
        handle = delight_open()
    }

    /// Opens the linked app whose `app` line names it, or nil when none does.
    public init?(app name: String) {
        let bytes = Array(name.utf8)
        let handle = bytes.withUnsafeBufferPointer { delight_open_app($0.baseAddress, $0.count) }
        guard handle != 0 else { return nil }
        self.handle = handle
    }

    /// Whether an app of this name is linked in.
    public static func isLinked(_ name: String) -> Bool {
        CoreRuntime(app: name) != nil
    }

    deinit {
        delight_close(handle)
    }

    public func takeOps() -> Data {
        let count = delight_ops_len(handle)
        guard count > 0 else { return Data() }
        var data = Data(count: count)
        let written = data.withUnsafeMutableBytes { buffer in
            delight_ops_copy(handle, buffer.baseAddress?.assumingMemoryBound(to: UInt8.self), count)
        }
        return data.prefix(written)
    }

    public func tap(node: UInt32) -> Bool {
        delight_tap(handle, node)
    }

    public func send(event json: Data) -> Bool {
        json.withUnsafeBytes { buffer in
            delight_event(handle, buffer.baseAddress?.assumingMemoryBound(to: UInt8.self), buffer.count)
        }
    }
}
