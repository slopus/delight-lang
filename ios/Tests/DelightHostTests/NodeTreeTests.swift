import Foundation
import Testing
import UltraView
@testable import DelightHost

/// The first batch `delight run examples/counter.dl -- --ops` prints.
let counterOps = """
    {"op":"create","node":1,"kind":"column","tappable":false}
    {"op":"set","node":1,"prop":"gap","value":12}
    {"op":"set","node":1,"prop":"padding","value":24}
    {"op":"create","node":2,"kind":"text","tappable":false}
    {"op":"set","node":2,"prop":"content","value":"Hello, Delight!"}
    {"op":"set","node":2,"prop":"font","value":"title"}
    {"op":"create","node":3,"kind":"text","tappable":false}
    {"op":"set","node":3,"prop":"content","value":"Count: 0"}
    {"op":"set","node":3,"prop":"color","value":"primary"}
    {"op":"create","node":4,"kind":"row","tappable":false}
    {"op":"set","node":4,"prop":"gap","value":12}
    {"op":"set","node":4,"prop":"align","value":"center"}
    {"op":"create","node":5,"kind":"button","tappable":true}
    {"op":"set","node":5,"prop":"content","value":"-"}
    {"op":"create","node":6,"kind":"button","tappable":true}
    {"op":"set","node":6,"prop":"content","value":"+"}
    {"op":"create","node":7,"kind":"spacer","tappable":false}
    {"op":"create","node":8,"kind":"button","tappable":true}
    {"op":"set","node":8,"prop":"content","value":"step 1"}
    {"op":"children","node":4,"children":[5,6,7,8]}
    {"op":"children","node":1,"children":[2,3,4]}
    {"op":"children","node":0,"children":[1]}

    """

func ops(_ text: String) -> [Op] {
    Op.decodeBatch(Data(text.utf8)) { Issue.record("\($0)") }
}

@Suite struct NodeTreeTests {
    @Test func buildsTheCounter() throws {
        let tree = NodeTree { _ in }
        tree.apply(ops(counterOps))

        let column = try #require(tree.node(1))
        #expect(tree.root.children.map(ObjectIdentifier.init) == [ObjectIdentifier(column)])
        #expect(column.style.flexDirection == .column)
        #expect(column.style.gap == 12)
        #expect(column.style.layout.paddings == Edges(all: 24))
        #expect(column.style.flexGrow == 1)
        #expect(column.children.count == 3)

        let title = try #require(tree.node(2) as? UltraTextNode)
        #expect(title.text == "Hello, Delight!")
        #expect(title.textStyle.fontSize == 28)
        #expect(title.textStyle.fontWeight == .bold)

        let count = try #require(tree.node(3) as? UltraTextNode)
        #expect(count.text == "Count: 0")
        #expect(count.textStyle.color == Theme.primary)
        #expect(count.accessibility == Accessibility(label: "Count: 0", role: .text))
        #expect(count.onPress == nil)

        let row = try #require(tree.node(4))
        #expect(row.style.flexDirection == .row)
        #expect(row.style.alignItems == .center)
        #expect(row.children.map(ObjectIdentifier.init) == [5, 6, 7, 8].map { ObjectIdentifier(tree.node($0)!) })

        let plus = try #require(tree.node(6) as? UltraTextNode)
        #expect(plus.text == "+")
        #expect(plus.onPress != nil)
        #expect(plus.textStyle.color == Theme.accent)
        #expect(plus.accessibility == Accessibility(label: "+", role: .button))
        #expect(tree.tappableNode(text: "+") == 6)
        #expect(tree.tappableNode(text: "Count: 0") == nil)

        #expect(tree.node(7)?.style.flex == 1)
    }

    @Test func setsChangeOnlyTheirNode() throws {
        let tree = NodeTree { _ in }
        tree.apply(ops(counterOps))
        tree.apply(ops("""
            {"op":"set","node":3,"prop":"content","value":"Count: -1"}
            {"op":"set","node":3,"prop":"color","value":"red"}
            {"op":"set","node":1,"prop":"justify","value":"between"}
            {"op":"set","node":1,"prop":"background","value":"surface"}
            {"op":"set","node":4,"prop":"flex","value":2}
            {"op":"set","node":2,"prop":"font","value":"caption"}
            """))
        let count = try #require(tree.node(3) as? UltraTextNode)
        #expect(count.text == "Count: -1")
        #expect(count.textStyle.color == Theme.color("red"))
        #expect(tree.node(1)?.style.justifyContent == .spaceBetween)
        #expect(tree.node(1)?.style.backgroundColor == Theme.color("surface"))
        #expect(tree.node(1)?.style.gap == 12)
        #expect(tree.node(4)?.style.flex == 2)
        #expect((tree.node(2) as? UltraTextNode)?.textStyle.fontSize == 12)
    }

    @Test func padsAButtonEvenly() {
        let tree = NodeTree { _ in }
        tree.apply(ops("""
            {"op":"create","node":1,"kind":"button","tappable":true}
            {"op":"set","node":1,"prop":"padding","value":4}
            """))
        #expect(tree.node(1)?.style.layout.paddings == Edges(all: 4))
    }

    @Test func childrenKeepTheirOrderAndRemovalsGoDeep() {
        let tree = NodeTree { _ in }
        tree.apply(ops(counterOps))
        tree.apply(ops("""
            {"op":"create","node":9,"kind":"text","tappable":false}
            {"op":"set","node":9,"prop":"content","value":"That's a lot of counting."}
            {"op":"children","node":1,"children":[4,9,2,3]}
            """))
        let order = [4, 9, 2, 3].map { ObjectIdentifier(tree.node($0)!) }
        #expect(tree.node(1)?.children.map(ObjectIdentifier.init) == order)

        let row = tree.node(4)!
        tree.apply(ops("""
            {"op":"remove","node":4}
            {"op":"children","node":1,"children":[9,2,3]}
            """))
        #expect(row.parent == nil)
        #expect(tree.node(4) == nil)
        #expect(tree.node(6) == nil)
        #expect(tree.tappableNode(text: "+") == nil)
        #expect(tree.node(1)?.children.count == 3)
    }

    @Test func ignoresWhatItDoesNotKnow() {
        let tree = NodeTree { _ in }
        tree.apply(ops(counterOps))
        tree.apply(ops("""
            {"op":"set","node":42,"prop":"content","value":"nobody"}
            {"op":"set","node":1,"prop":"align","value":"sideways"}
            {"op":"set","node":3,"prop":"color","value":"chartreuse"}
            {"op":"children","node":3,"children":[2]}
            """))
        #expect(tree.node(1)?.style.alignItems == .flexStart)
        #expect((tree.node(3) as? UltraTextNode)?.textStyle.color == Theme.primary)
        #expect(tree.node(3)?.children.isEmpty == true)
    }
}

/// The counter's runtime, played back: taps on node 6 add one.
final class FakeCounter: AppRuntime {
    var count = 0
    var pending = counterOps

    func takeOps() -> Data {
        defer { pending = "" }
        return Data(pending.utf8)
    }

    func tap(node: UInt32) -> Bool {
        guard node == 6 else { return false }
        count += 1
        pending += "{\"op\":\"set\",\"node\":3,\"prop\":\"content\",\"value\":\"Count: \(count)\"}\n"
        return true
    }
}

@Suite struct SessionTests {
    @Test func opensOffTheCallerAndAppliesTaps() throws {
        let session = Session { FakeCounter() }
        let plus = try #require(session.tappableNode(text: "+"))
        session.tap(plus)
        session.tap(plus)
        #expect(session.text(ofNode: 3) == "Count: 2")
        #expect(session.decodingErrors.isEmpty)
        #expect(session.root.children.count == 1)
    }
}
