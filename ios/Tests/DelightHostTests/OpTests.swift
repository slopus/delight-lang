import Foundation
import Testing
@testable import DelightHost

@Suite struct OpTests {
    @Test func decodesEveryOp() {
        let ops = Op.decodeBatch(Data("""
            {"op":"create","node":1,"kind":"column","tappable":false}
            {"op":"create","node":5,"kind":"button","tappable":true}
            {"op":"set","node":1,"prop":"gap","value":12}
            {"op":"set","node":2,"prop":"content","value":"Count: \\"0\\"\\n"}
            {"op":"set","node":2,"prop":"flag","value":true}
            {"op":"set","node":2,"prop":"ratio","value":0.5}
            {"op":"children","node":0,"children":[1,5]}
            {"op":"children","node":1,"children":[]}
            {"op":"remove","node":4}

            """.utf8))
        #expect(ops == [
            .create(node: 1, kind: .column, tappable: false),
            .create(node: 5, kind: .button, tappable: true),
            .set(node: 1, prop: "gap", value: .int(12)),
            .set(node: 2, prop: "content", value: .string("Count: \"0\"\n")),
            .set(node: 2, prop: "flag", value: .bool(true)),
            .set(node: 2, prop: "ratio", value: .float(0.5)),
            .children(node: 0, children: [1, 5]),
            .children(node: 1, children: []),
            .remove(node: 4),
        ])
    }

    @Test func skipsLinesItCannotRead() {
        var errors: [Op.DecodingError] = []
        let ops = Op.decodeBatch(Data("""
            {"op":"create","node":1,"kind":"slider","tappable":false}
            {"op":"glow","node":1}
            not json
            {"op":"remove","node":3}
            """.utf8)) { errors.append($0) }
        #expect(ops == [.remove(node: 3)])
        #expect(errors.count == 3)
    }

    @Test func theScannerAgreesWithJSONDecoder() throws {
        let lines = [
            #"{"op":"create","node":1,"kind":"column","tappable":false}"#,
            #"{"op":"set","node":2,"prop":"content","value":"Tab\there \"q\" \\ \u0001 é ♥"}"#,
            #"{"op":"set","node":2,"prop":"value","value":-12}"#,
            #"{"op":"set","node":2,"prop":"opacity","value":0.25}"#,
            #"{"op":"set","node":2,"prop":"scale","value":1.0}"#,
            #"{"op":"set","node":2,"prop":"offset_y","value":-3.5e2}"#,
            #"{"op":"set","node":2,"prop":"editing","value":true}"#,
            #"{"op":"set","node":2,"prop":"opacity","value":null}"#,
            #" {"op":"children","node":0,"children":[1, 5,4294967295]} "#,
            #"{"op":"children","node":7,"children":[]}"#,
            #"{"op":"remove","node":4}"#,
        ]
        for line in lines {
            let data = Data(line.utf8)
            let fast = data.withUnsafeBytes { OpScanner.decode($0.bindMemory(to: UInt8.self)) }
            #expect(fast != nil, "\(line)")
            // JSONDecoder reads `1.0` as an integer; the scanner keeps the
            // float the runtime wrote. Both are the same number.
            func number(_ op: Op?) -> Op? {
                if case let .set(node, prop, value)? = op, let n = value.number { return .set(node: node, prop: prop, value: .float(n)) }
                return op
            }
            #expect(number(fast) == number(try Op.decode(line: data)), "\(line)")
        }
        let floats = Op.decodeBatch(Data(#"{"op":"set","node":2,"prop":"scale","value":1.0}"#.utf8))
        #expect(floats == [.set(node: 2, prop: "scale", value: .float(1))])
        // A value the scanner leaves to JSONDecoder.
        let emoji = Data(#"{"op":"set","node":2,"prop":"content","value":"\ud83d\ude00"}"#.utf8)
        #expect(emoji.withUnsafeBytes { OpScanner.decode($0.bindMemory(to: UInt8.self)) } == nil)
        #expect(Op.decodeBatch(emoji) == [.set(node: 2, prop: "content", value: .string("😀"))])
    }

    @Test func decodesAFeedSizedBatchQuickly() {
        var text = ""
        for i in 0..<20_000 {
            text += #"{"op":"create","node":\#(i),"kind":"text","tappable":false}"# + "\n"
            text += #"{"op":"set","node":\#(i),"prop":"content","value":"Post number \#(i)"}"# + "\n"
        }
        let data = Data(text.utf8)
        let start = Date()
        let ops = Op.decodeBatch(data)
        let seconds = Date().timeIntervalSince(start)
        #expect(ops.count == 40_000)
        print("decoded 40,000 ops (\(data.count) bytes) in \(Int(seconds * 1000)) ms")
    }

    @Test func valuesAsTextNumbersAndTokens() {
        #expect(Op.Value.int(-3).text == "-3")
        #expect(Op.Value.bool(true).text == "true")
        #expect(Op.Value.int(12).number == 12)
        #expect(Op.Value.string("12").number == nil)
        #expect(Op.Value.string("center").token == "center")
        #expect(Op.Value.int(1).token == nil)
    }
}
