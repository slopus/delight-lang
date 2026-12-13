import Foundation

/// A fast reader for the op lines the runtime writes (runtime/src/ops.rs):
/// flat JSON objects whose values are strings, numbers, bools, null or an
/// array of node ids. A feed opens with 200,000 of them, which `JSONDecoder`
/// takes seconds over; this reads the bytes once. Anything it doesn't
/// recognise returns nil, and the line goes to `JSONDecoder` instead.
struct OpScanner {
    private let bytes: UnsafeBufferPointer<UInt8>
    private var i: Int

    private init(_ bytes: UnsafeBufferPointer<UInt8>) {
        self.bytes = bytes
        i = 0
    }

    static func decode(_ line: UnsafeBufferPointer<UInt8>) -> Op? {
        var scanner = OpScanner(line)
        return scanner.op()
    }

    private enum Field {
        case string(String), int(Int64), float(Double), bool(Bool), null, ids([UInt32])
    }

    private mutating func op() -> Op? {
        var op: String?, node: UInt32?, kind: String?, tappable: Bool?, prop: String?
        var value: Op.Value?, children: [UInt32]?
        skipSpace()
        guard take(UInt8(ascii: "{")) else { return nil }
        skipSpace()
        if take(UInt8(ascii: "}")) { return nil }
        repeat {
            skipSpace()
            guard let key = string() else { return nil }
            skipSpace()
            guard take(UInt8(ascii: ":")) else { return nil }
            skipSpace()
            guard let field = field() else { return nil }
            switch (key, field) {
            case ("op", .string(let s)): op = s
            case ("node", .int(let n)): guard let id = UInt32(exactly: n) else { return nil }; node = id
            case ("kind", .string(let s)): kind = s
            case ("tappable", .bool(let b)): tappable = b
            case ("prop", .string(let s)): prop = s
            case ("value", .string(let s)): value = .string(s)
            case ("value", .int(let n)): value = .int(n)
            case ("value", .float(let x)): value = .float(x)
            case ("value", .bool(let b)): value = .bool(b)
            case ("value", .null): value = .null
            case ("children", .ids(let ids)): children = ids
            default: return nil
            }
            skipSpace()
        } while take(UInt8(ascii: ","))
        guard take(UInt8(ascii: "}")) else { return nil }
        skipSpace()
        guard i == bytes.count, let op, let node else { return nil }
        switch op {
        case "create":
            guard let kind = kind.flatMap(Op.Kind.init(rawValue:)) else { return nil }
            return .create(node: node, kind: kind, tappable: tappable ?? false)
        case "set":
            guard let prop else { return nil }
            return .set(node: node, prop: prop, value: value ?? .null)
        case "children":
            guard let children else { return nil }
            return .children(node: node, children: children)
        case "remove":
            return .remove(node: node)
        default:
            return nil
        }
    }

    private mutating func field() -> Field? {
        guard i < bytes.count else { return nil }
        switch bytes[i] {
        case UInt8(ascii: "\""):
            return string().map(Field.string)
        case UInt8(ascii: "["):
            i += 1
            var ids: [UInt32] = []
            skipSpace()
            if take(UInt8(ascii: "]")) { return .ids(ids) }
            repeat {
                skipSpace()
                guard case .int(let n)? = number(), let id = UInt32(exactly: n) else { return nil }
                ids.append(id)
                skipSpace()
            } while take(UInt8(ascii: ","))
            return take(UInt8(ascii: "]")) ? .ids(ids) : nil
        case UInt8(ascii: "t"): return literal("true") ? .bool(true) : nil
        case UInt8(ascii: "f"): return literal("false") ? .bool(false) : nil
        case UInt8(ascii: "n"): return literal("null") ? .null : nil
        default: return number()
        }
    }

    private mutating func number() -> Field? {
        let start = i
        var integer = true
        while i < bytes.count {
            switch bytes[i] {
            case UInt8(ascii: "0")...UInt8(ascii: "9"), UInt8(ascii: "-"), UInt8(ascii: "+"): i += 1
            case UInt8(ascii: "."), UInt8(ascii: "e"), UInt8(ascii: "E"): integer = false; i += 1
            default: break
            }
            if i < bytes.count, !Self.isNumberByte(bytes[i]) { break }
        }
        guard i > start else { return nil }
        let text = String(decoding: UnsafeBufferPointer(rebasing: bytes[start..<i]), as: UTF8.self)
        if integer, let n = Int64(text) { return .int(n) }
        return Double(text).map(Field.float)
    }

    private static func isNumberByte(_ b: UInt8) -> Bool {
        (b >= UInt8(ascii: "0") && b <= UInt8(ascii: "9")) || b == UInt8(ascii: "-") || b == UInt8(ascii: "+")
            || b == UInt8(ascii: ".") || b == UInt8(ascii: "e") || b == UInt8(ascii: "E")
    }

    /// A string with the escapes ops.rs writes: \" \\ \n \r \t and \u00XX.
    private mutating func string() -> String? {
        guard take(UInt8(ascii: "\"")) else { return nil }
        let start = i
        var plain = true
        while i < bytes.count, bytes[i] != UInt8(ascii: "\"") {
            if bytes[i] == UInt8(ascii: "\\") { plain = false; i += 1 }
            i += 1
        }
        guard i < bytes.count else { return nil }
        let raw = UnsafeBufferPointer(rebasing: bytes[start..<i])
        i += 1
        if plain { return String(decoding: raw, as: UTF8.self) }
        var out: [UInt8] = []
        out.reserveCapacity(raw.count)
        var j = 0
        while j < raw.count {
            let b = raw[j]
            guard b == UInt8(ascii: "\\"), j + 1 < raw.count else { out.append(b); j += 1; continue }
            let e = raw[j + 1]
            j += 2
            switch e {
            case UInt8(ascii: "n"): out.append(0x0A)
            case UInt8(ascii: "r"): out.append(0x0D)
            case UInt8(ascii: "t"): out.append(0x09)
            case UInt8(ascii: "\""), UInt8(ascii: "\\"), UInt8(ascii: "/"): out.append(e)
            case UInt8(ascii: "u"):
                // Anything beyond a control character goes to JSONDecoder.
                guard j + 4 <= raw.count,
                      let code = UInt32(String(decoding: UnsafeBufferPointer(rebasing: raw[j..<j + 4]), as: UTF8.self), radix: 16),
                      code < 0x80 else { return nil }
                out.append(UInt8(code))
                j += 4
            default: return nil
            }
        }
        return String(decoding: out, as: UTF8.self)
    }

    private mutating func literal(_ word: StaticString) -> Bool {
        let count = word.utf8CodeUnitCount
        guard i + count <= bytes.count else { return false }
        for k in 0..<count where bytes[i + k] != word.utf8Start[k] { return false }
        i += count
        return true
    }

    private mutating func take(_ byte: UInt8) -> Bool {
        guard i < bytes.count, bytes[i] == byte else { return false }
        i += 1
        return true
    }

    private mutating func skipSpace() {
        while i < bytes.count, bytes[i] == 0x20 || bytes[i] == 0x09 || bytes[i] == 0x0D { i += 1 }
    }
}
