import DelightCore
import DelightHost
import Foundation

/// The Delight app linked into this binary, through the C interface in
/// ffi/include/delight.h. `Session` calls it from one serial queue only.
public final class CoreRuntime: AppRuntime {
    private let handle: UInt64

    public init() {
        handle = delight_open()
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
}
