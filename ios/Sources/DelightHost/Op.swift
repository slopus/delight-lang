import Foundation

/// One change to the host's tree, as a Delight app's runtime emits it
/// (runtime/src/ops.rs). Node 0 is the root; every other node is created
/// before it is set or placed.
public enum Op: Sendable, Equatable {
    case create(node: UInt32, kind: Kind, tappable: Bool)
    case set(node: UInt32, prop: String, value: Value)
    /// The complete, ordered child list of a node.
    case children(node: UInt32, children: [UInt32])
    /// The node and everything under it are gone.
    case remove(node: UInt32)

    public enum Kind: String, Sendable, Equatable {
        case column, row, stack, text, button, spacer, image, field, list
    }

    public enum Value: Sendable, Equatable {
        case int(Int64)
        case float(Double)
        case bool(Bool)
        case string(String)
        case null

        /// Text as a `text` element shows it.
        public var text: String {
            switch self {
            case .int(let n): String(n)
            case .float(let x): String(x)
            case .bool(let b): String(b)
            case .string(let s): s
            case .null: ""
            }
        }

        public var number: Double? {
            switch self {
            case .int(let n): Double(n)
            case .float(let x): x
            default: nil
            }
        }

        public var token: String? {
            if case .string(let s) = self { s } else { nil }
        }
    }

    public struct DecodingError: Error, Equatable, CustomStringConvertible {
        public var line: String
        public var reason: String
        public var description: String { "bad op (\(reason)): \(line)" }
    }

    /// Decodes a batch: JSON lines, one op per line. Blank lines are skipped,
    /// and a line that isn't an op goes to `onError` and is skipped too, so
    /// an older host applies what it understands of a newer runtime.
    public static func decodeBatch(_ data: Data, onError: (DecodingError) -> Void = { _ in }) -> [Op] {
        var ops: [Op] = []
        data.withUnsafeBytes { raw in
            let bytes = raw.bindMemory(to: UInt8.self)
            var start = 0
            while start < bytes.count {
                var end = start
                while end < bytes.count, bytes[end] != UInt8(ascii: "\n") { end += 1 }
                let line = UnsafeBufferPointer(rebasing: bytes[start..<end])
                start = end + 1
                guard !line.allSatisfy(isSpace) else { continue }
                if let op = OpScanner.decode(line) {
                    ops.append(op)
                    continue
                }
                do throws(DecodingError) {
                    ops.append(try decode(line: Data(buffer: line)))
                } catch {
                    onError(error)
                }
            }
        }
        return ops
    }

    public static func decode(line: Data) throws(DecodingError) -> Op {
        let fields: Fields
        do {
            fields = try JSONDecoder().decode(Fields.self, from: line)
        } catch {
            throw DecodingError(line: String(decoding: line, as: UTF8.self), reason: "\(error)")
        }
        func missing(_ name: String) -> DecodingError {
            DecodingError(line: String(decoding: line, as: UTF8.self), reason: "no \(name)")
        }
        switch fields.op {
        case "create":
            guard let name = fields.kind else { throw missing("kind") }
            guard let kind = Kind(rawValue: name) else { throw missing("known kind") }
            return .create(node: fields.node, kind: kind, tappable: fields.tappable ?? false)
        case "set":
            guard let prop = fields.prop else { throw missing("prop") }
            return .set(node: fields.node, prop: prop, value: fields.value ?? .null)
        case "children":
            guard let children = fields.children else { throw missing("children") }
            return .children(node: fields.node, children: children)
        case "remove":
            return .remove(node: fields.node)
        default:
            throw missing("known op")
        }
    }

    private static func isSpace(_ byte: UInt8) -> Bool {
        byte == UInt8(ascii: " ") || byte == UInt8(ascii: "\r") || byte == UInt8(ascii: "\t")
    }

    private struct Fields: Decodable {
        var op: String
        var node: UInt32
        var kind: String?
        var tappable: Bool?
        var prop: String?
        var value: Value?
        var children: [UInt32]?
    }
}

extension Op.Value: Decodable {
    public init(from decoder: any Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let b = try? container.decode(Bool.self) {
            self = .bool(b)
        } else if let n = try? container.decode(Int64.self) {
            self = .int(n)
        } else if let x = try? container.decode(Double.self) {
            self = .float(x)
        } else {
            self = .string(try container.decode(String.self))
        }
    }
}
