import Foundation
import Synchronization
import Testing
import UltraView
@testable import DelightHost

/// A todo-like screen: a background image under a column holding a field
/// and a reorderable list of rows.
let todoOps = """
    {"op":"create","node":1,"kind":"stack","tappable":false}
    {"op":"create","node":2,"kind":"image","tappable":false}
    {"op":"set","node":2,"prop":"source","value":"TodoBackground"}
    {"op":"set","node":2,"prop":"fit","value":"fill"}
    {"op":"create","node":3,"kind":"column","tappable":false}
    {"op":"create","node":4,"kind":"field","tappable":false}
    {"op":"set","node":4,"prop":"placeholder","value":"New todo"}
    {"op":"set","node":4,"prop":"value","value":""}
    {"op":"create","node":5,"kind":"list","tappable":false}
    {"op":"set","node":5,"prop":"reorderable","value":true}
    {"op":"set","node":5,"prop":"gap","value":8}
    {"op":"create","node":10,"kind":"row","tappable":false}
    {"op":"create","node":11,"kind":"text","tappable":true}
    {"op":"set","node":11,"prop":"content","value":"Buy milk"}
    {"op":"children","node":10,"children":[11]}
    {"op":"create","node":20,"kind":"row","tappable":false}
    {"op":"create","node":21,"kind":"text","tappable":true}
    {"op":"set","node":21,"prop":"content","value":"Walk"}
    {"op":"children","node":20,"children":[21]}
    {"op":"children","node":5,"children":[10,20]}
    {"op":"children","node":3,"children":[4,5]}
    {"op":"children","node":1,"children":[2,3]}
    {"op":"children","node":0,"children":[1]}

    """

@Suite struct ListOpsTests {
    @Test func decodesTheNewKinds() {
        let decoded = ops("""
            {"op":"create","node":1,"kind":"stack","tappable":false}
            {"op":"create","node":2,"kind":"image","tappable":false}
            {"op":"create","node":3,"kind":"field","tappable":false}
            {"op":"create","node":4,"kind":"list","tappable":false}
            {"op":"set","node":4,"prop":"opacity","value":0.5}
            {"op":"set","node":4,"prop":"scale","value":1.0}
            """)
        #expect(decoded == [
            .create(node: 1, kind: .stack, tappable: false),
            .create(node: 2, kind: .image, tappable: false),
            .create(node: 3, kind: .field, tappable: false),
            .create(node: 4, kind: .list, tappable: false),
            .set(node: 4, prop: "opacity", value: .float(0.5)),
            .set(node: 4, prop: "scale", value: .float(1)),
        ])
        #expect(Op.Value.int(1).number == 1)
    }

    @Test func eventsAreTheProtocolsJSON() throws {
        func object(_ event: Event) throws -> NSDictionary {
            try #require(JSONSerialization.jsonObject(with: event.json) as? NSDictionary)
        }
        #expect(try object(.tap(node: 7)) == ["event": "tap", "node": 7])
        #expect(try object(.text(node: 9, value: "Buy \"oat\" milk")) == ["event": "text", "node": 9, "value": "Buy \"oat\" milk"])
        #expect(try object(.submit(node: 9)) == ["event": "submit", "node": 9])
        #expect(try object(.move(list: 5, from: 3, to: 0)) == ["event": "move", "node": 5, "from": 3, "to": 0])
    }

    @Test func aListBecomesAnUpdateNotChildren() throws {
        let tree = NodeTree { _ in }
        let effects = tree.apply(ops(todoOps))
        let list = try #require(tree.node(5))
        #expect(list.children.isEmpty)
        #expect(list.style.flex == 1)
        let updates = effects.compactMap { if case .list(let u) = $0 { u } else { nil } }
        #expect(updates.count == 1)
        let update = try #require(updates.first)
        #expect(update.node == 5 && update.rows == [10, 20])
        #expect(update.reorderable)
        #expect(update.curve == .spring(.standard))
        #expect(update.placeholder === list)
        // Each row is wrapped, with half the gap above and below.
        let wrapper = try #require(update.rowNodes[10])
        #expect(wrapper.children.first === tree.node(10))
        #expect(wrapper.style.layout.paddings.top == .points(4))
        #expect(wrapper.style.layout.paddings.bottom == .points(4))
    }

    @Test func aReorderIsOneListUpdateWithTheSameNodes() throws {
        let tree = NodeTree { _ in }
        let first = tree.apply(ops(todoOps))
        let again = tree.apply(ops(#"{"op":"children","node":5,"children":[20,10]}"#))
        guard case .list(let before)? = first.first(where: { if case .list = $0 { true } else { false } }),
              case .list(let after)? = again.first else {
            Issue.record("no list updates"); return
        }
        #expect(again.count == 1)
        #expect(after.rows == [20, 10])
        #expect(after.rowNodes[10] === before.rowNodes[10])
        #expect(tree.rows(of: 5) == [20, 10])
    }

    @Test func removingARowDropsItFromTheList() {
        let tree = NodeTree { _ in }
        tree.apply(ops(todoOps))
        let effects = tree.apply(ops("""
            {"op":"remove","node":10}
            {"op":"children","node":5,"children":[20]}
            """))
        guard effects.count == 1, case .list(let update) = effects[0] else { Issue.record("\(effects)"); return }
        #expect(update.rows == [20])
        #expect(Set(update.rowNodes.keys) == [20])
        #expect(tree.node(11) == nil)
    }

    @Test func aWindowedListNamesRowsBeforeTheirContent() throws {
        let tree = NodeTree { _ in }
        tree.apply(ops(todoOps))
        // Rows 30 and 40 are named, but only 30's content arrives.
        let named = tree.apply(ops(#"{"op":"children","node":5,"children":[10,20,30,40]}"#))
        guard case .list(let first)? = named.first else { Issue.record("no update"); return }
        #expect(first.rows == [10, 20, 30, 40])
        #expect(Set(first.rowNodes.keys) == [10, 20])
        #expect(first.revisions[30] == 0)
        let arrived = tree.apply(ops("""
            {"op":"create","node":30,"kind":"row","tappable":false}
            {"op":"create","node":31,"kind":"text","tappable":false}
            {"op":"set","node":31,"prop":"content","value":"Late"}
            {"op":"children","node":30,"children":[31]}
            """))
        guard case .list(let second)? = arrived.first else { Issue.record("no update"); return }
        #expect(second.rows == [10, 20, 30, 40])
        #expect(second.rowNodes[30]?.children.first === tree.node(30))
        #expect(second.revisions[30] == 1)
        #expect(second.rowNodes[30]?.style.layout.paddings.top == .points(4))
        // Content leaving the window makes it a placeholder again.
        let left = tree.apply(ops(#"{"op":"remove","node":30}"#))
        guard case .list(let third)? = left.first else { Issue.record("no update"); return }
        #expect(third.rowNodes[30] == nil && third.revisions[30] == 2)
    }

    @Test func animateNoneJumps() throws {
        let tree = NodeTree { _ in }
        tree.apply(ops(todoOps))
        let effects = tree.apply(ops(#"{"op":"set","node":5,"prop":"animate","value":"none"}"#))
        guard case .list(let update)? = effects.first else { Issue.record("no update"); return }
        #expect(update.curve == nil)
    }

    @Test func stackChildrenFillTheStack() throws {
        let tree = NodeTree { _ in }
        tree.apply(ops(todoOps))
        let image = try #require(tree.node(2))
        let column = try #require(tree.node(3))
        #expect(image.style.flexGrow == 1 && image.style.alignSelf == .stretch)
        #expect(column.style.position == .absolute)
        #expect(column.style.layout.insets == Edges(all: .points(0)))
        #expect(tree.node(1)?.children.count == 2)
    }

    @Test func fieldsShowTheirPlaceholderAndReportEditing() throws {
        let tree = NodeTree { _ in }
        let first = tree.apply(ops(todoOps))
        let field = try #require(tree.node(4) as? UltraTextNode)
        #expect(field.text == "New todo")
        #expect(field.textStyle.color == Theme.secondary)
        #expect(field.onPress != nil)
        let created = first.compactMap { if case .field(let f) = $0 { f } else { nil } }
        #expect(created.count == 1 && created[0].editing == false && created[0].valueChanged == false)

        let effects = tree.apply(ops("""
            {"op":"set","node":4,"prop":"value","value":"Tea"}
            {"op":"set","node":4,"prop":"editing","value":true}
            """))
        guard case .field(let update)? = effects.first else { Issue.record("no field update"); return }
        #expect(update.editing && update.value == "Tea" && update.placeholder == "New todo")
        #expect(update.valueChanged)
        #expect(field.text == "Tea")
        #expect(field.textStyle.color == Theme.primary)
    }

    @Test func motionWithoutAnimateJumpsInTheStyle() throws {
        let tree = NodeTree { _ in }
        tree.apply(ops(todoOps))
        let effects = tree.apply(ops("""
            {"op":"set","node":3,"prop":"opacity","value":0.5}
            {"op":"set","node":3,"prop":"offset_y","value":12.0}
            """))
        guard case .motion(let motion)? = effects.first else { Issue.record("no motion"); return }
        #expect(motion.curve == nil)
        #expect(motion.target == MotionTarget(opacity: 0.5, offsetY: 12))
        #expect(tree.node(3)?.style.opacity == 0.5)
        #expect(tree.node(3)?.style.transform == [.translate(x: 0, y: 12)])
    }

    @Test func motionWithAnimateLeavesTheStyleToTheStage() throws {
        let tree = NodeTree { _ in }
        tree.apply(ops(todoOps))
        let effects = tree.apply(ops("""
            {"op":"set","node":3,"prop":"animate","value":"gentle"}
            {"op":"set","node":3,"prop":"scale","value":0.9}
            """))
        guard case .motion(let motion)? = effects.first else { Issue.record("no motion"); return }
        #expect(motion.curve == .spring(.gentle))
        #expect(motion.target.scale == 0.9)
        // The stage writes it, after adding the animation.
        #expect(tree.node(3)?.style.transform == [])
        // Restyling keeps what the stage wrote.
        tree.node(3)?.updateStyle { $0.opacity = 0.25 }
        tree.apply(ops(#"{"op":"set","node":3,"prop":"gap","value":4}"#))
        #expect(tree.node(3)?.style.opacity == 0.25)
        #expect(tree.node(3)?.style.gap == 4)
    }

    @Test func anyNodeCanBeTappable() throws {
        let tree = NodeTree { _ in }
        tree.apply(ops(todoOps))
        #expect(tree.node(11)?.onPress != nil)
        #expect(tree.tappableNode(text: "Walk") == 21)
        #expect(tree.node(10)?.onPress == nil)
    }
}

/// Plays back the todo screen and records the events it gets.
final class FakeTodo: AppRuntime, @unchecked Sendable {
    var pending = todoOps
    var events: [Data] = []

    func takeOps() -> Data {
        defer { pending = "" }
        return Data(pending.utf8)
    }

    func tap(node: UInt32) -> Bool { node == 11 || node == 21 }

    func send(event json: Data) -> Bool {
        events.append(json)
        let object = try? JSONSerialization.jsonObject(with: json) as? [String: Any]
        if object?["event"] as? String == "move" {
            pending = #"{"op":"children","node":5,"children":[20,10]}"# + "\n"
        }
        return true
    }
}

@Suite struct SessionEffectsTests {
    @Test func effectsReachTheListenerInOrder() async throws {
        let todo = FakeTodo()
        let session = Session { todo }
        let received = Mutex<[HostEffect]>([])
        session.listen { effects in received.withLock { $0 += effects } }
        session.sync()
        session.send(.move(list: 5, from: 0, to: 1))
        session.sync()
        let lists = received.withLock { $0 }.compactMap { if case .list(let u) = $0 { u.rows } else { nil } }
        #expect(lists == [[10, 20], [20, 10]])
        #expect(todo.events.count == 1)
        #expect(session.inspect { $0.rows(of: 5) } == [20, 10])
    }
}
