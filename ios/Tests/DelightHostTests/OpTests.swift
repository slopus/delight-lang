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

    @Test func valuesAsTextNumbersAndTokens() {
        #expect(Op.Value.int(-3).text == "-3")
        #expect(Op.Value.bool(true).text == "true")
        #expect(Op.Value.int(12).number == 12)
        #expect(Op.Value.string("12").number == nil)
        #expect(Op.Value.string("center").token == "center")
        #expect(Op.Value.int(1).token == nil)
    }
}
