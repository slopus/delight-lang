@testable import DelightHost
import Foundation
import Synchronization
import Testing
import UIKit
import UltraView

/// A hand-written app: a stack with a field over a reorderable list of
/// `count` rows. It records events, and answers a `move` the way the core
/// does, with the list's children in the new order.
final class ScriptedApp: AppRuntime, @unchecked Sendable {
    let lock = Mutex<(pending: String, events: [String], order: [UInt32])>(("", [], []))

    init(rows count: Int) {
        var ops = """
            {"op":"create","node":1,"kind":"column","tappable":false}
            {"op":"set","node":1,"prop":"padding","value":16}
            {"op":"create","node":2,"kind":"field","tappable":false}
            {"op":"set","node":2,"prop":"placeholder","value":"New todo"}
            {"op":"create","node":3,"kind":"list","tappable":false}
            {"op":"set","node":3,"prop":"reorderable","value":true}
            {"op":"create","node":4,"kind":"text","tappable":false}
            {"op":"set","node":4,"prop":"content","value":"Motion"}

            """
        var order: [UInt32] = []
        for i in 0..<count {
            let row = UInt32(100 + i * 2)
            order.append(row)
            ops += """
                {"op":"create","node":\(row),"kind":"row","tappable":false}
                {"op":"set","node":\(row),"prop":"padding","value":12}
                {"op":"create","node":\(row + 1),"kind":"text","tappable":true}
                {"op":"set","node":\(row + 1),"prop":"content","value":"Row \(i)"}
                {"op":"children","node":\(row),"children":[\(row + 1)]}

                """
        }
        ops += """
            {"op":"children","node":3,"children":[\(order.map(String.init).joined(separator: ","))]}
            {"op":"children","node":1,"children":[2,4,3]}
            {"op":"children","node":0,"children":[1]}

            """
        lock.withLock { $0 = (ops, [], order) }
    }

    func push(_ ops: String) { lock.withLock { $0.pending += ops + "\n" } }

    var events: [String] { lock.withLock { $0.events } }

    func takeOps() -> Data {
        Data(lock.withLock { state in
            defer { state.pending = "" }
            return state.pending
        }.utf8)
    }

    func tap(node: UInt32) -> Bool {
        lock.withLock { $0.events.append("tap \(node)") }
        return true
    }

    func send(event json: Data) -> Bool {
        let object = (try? JSONSerialization.jsonObject(with: json)) as? [String: Any] ?? [:]
        let name = object["event"] as? String ?? "?"
        lock.withLock { state in
            switch name {
            case "move":
                let from = object["from"] as! Int, to = object["to"] as! Int
                let row = state.order.remove(at: from)
                state.order.insert(row, at: to)
                state.pending += "{\"op\":\"children\",\"node\":3,\"children\":[\(state.order.map(String.init).joined(separator: ","))]}\n"
                state.events.append("move \(from) \(to)")
            case "text":
                state.events.append("text \(object["value"] as? String ?? "")")
            default:
                state.events.append("\(name) \(object["node"] as? Int ?? -1)")
            }
        }
        return true
    }
}

@MainActor
func show(_ stage: Stage) -> UIView {
    let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first!
    let view = stage.host
    view.frame = window.bounds
    window.addSubview(view)
    return view
}

@MainActor
func waitUntil(_ timeout: Double = 3, _ condition: () -> Bool) async -> Bool {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
        if condition() { return true }
        try? await Task.sleep(for: .milliseconds(16))
    }
    return condition()
}

@MainActor
@Suite(.serialized) struct StageTests {
    @Test func aListShowsItsRowsAndAnimatesAReorder() async throws {
        let app = ScriptedApp(rows: 30)
        let stage = Stage(session: Session { app })
        let view = show(stage)
        defer { view.removeFromSuperview() }
        let list = try #require(await waitUntil(10) { stage.listView(3)?.window != nil && !stage.visibleRows(of: 3).isEmpty } ? stage.listView(3) : nil)
        #expect(list.items.count == 30)
        #expect(Array(stage.visibleRows(of: 3).prefix(3)) == [100, 102, 104])

        // The app reverses the list: one children op, which the list
        // animates as moves.
        let reversed = (0..<30).reversed().map { String(100 + $0 * 2) }.joined(separator: ",")
        app.push(#"{"op":"children","node":3,"children":[\#(reversed)]}"#)
        stage.session.send(.submit(node: 2))
        #expect(await waitUntil { stage.shownRows(of: 3).first == 158 })
        // Mid-flight, a row that was on screen and stays there (index 7
        // moves to 22, the screen shows about 25) is still on its way.
        let index = stage.shownRows(of: 3).firstIndex(of: 114)!
        if let presented = list.presentedFrame(at: index), let settled = list.settledFrame(at: index) {
            #expect(abs(presented.minY - settled.minY) > 1, "row 114 is already settled")
        }
        #expect(await waitUntil { stage.visibleRows(of: 3).first == 158 })
        #expect(stage.listApplyTimes.count >= 2)
    }

    @Test func aFieldGetsANativeTextFieldWhileEditing() async throws {
        let app = ScriptedApp(rows: 3)
        let stage = Stage(session: Session { app })
        let view = show(stage)
        defer { view.removeFromSuperview() }
        #expect(await waitUntil { stage.listView(3)?.window != nil })
        app.push("""
            {"op":"set","node":2,"prop":"value","value":"Tea"}
            {"op":"set","node":2,"prop":"editing","value":true}
            """)
        stage.session.send(.submit(node: 999))
        #expect(await waitUntil { stage.editingField == 2 })
        let field = try #require(view.window?.firstSubview(of: UITextField.self))
        #expect(field.text == "Tea")
        field.text = "Tea and cake"
        field.sendActions(for: .editingChanged)
        _ = field.delegate?.textFieldShouldReturn?(field)
        #expect(await waitUntil { app.events.contains("submit 2") })
        #expect(app.events.contains("text Tea and cake"))
        app.push(#"{"op":"set","node":2,"prop":"editing","value":false}"#)
        stage.session.send(.submit(node: 999))
        #expect(await waitUntil { stage.editingField == nil })
        // Submitted once, by return, though editing ended later.
        #expect(app.events.filter { $0 == "submit 2" }.count == 1)
    }

    @Test func animatedPropertiesRetargetFromWhereTheyAre() async throws {
        let app = ScriptedApp(rows: 1)
        let stage = Stage(session: Session { app })
        let view = show(stage)
        defer { view.removeFromSuperview() }
        #expect(await waitUntil { stage.listView(3)?.window != nil })
        app.push("""
            {"op":"set","node":4,"prop":"animate","value":"gentle"}
            {"op":"set","node":4,"prop":"offset_x","value":120.0}
            {"op":"set","node":4,"prop":"opacity","value":0.5}
            """)
        stage.session.send(.submit(node: 999))
        #expect(await waitUntil { stage.presentedValue(.offsetX, of: 4) != nil })
        try? await Task.sleep(for: .milliseconds(80))
        let midway = try #require(stage.presentedValue(.offsetX, of: 4))
        #expect(midway > 1 && midway < 119)
        app.push(#"{"op":"set","node":4,"prop":"offset_x","value":0.0}"#)
        stage.session.send(.submit(node: 999))
        try? await Task.sleep(for: .milliseconds(1500))
        #expect(abs(stage.presentedValue(.offsetX, of: 4)! - 0) < 0.05)
        #expect(abs(stage.presentedValue(.opacity, of: 4)! - 0.5) < 0.01)
    }
}

extension UIView {
    func firstSubview<T: UIView>(of type: T.Type) -> T? {
        for subview in subviews {
            if let match = subview as? T { return match }
            if let match = subview.firstSubview(of: type) { return match }
        }
        return nil
    }
}

@MainActor
@Suite struct FarReorderTests {
    @Test func aWholeListSortCrossfadesButABoostSprings() {
        let old = (0..<1000).map(UInt32.init)
        // Rows 0..<10 loaded. Boosting row 3 to the top keeps them near.
        var boosted = old
        boosted.insert(boosted.remove(at: 3), at: 0)
        #expect(!ListController.comesFromAfar(old: old, new: boosted, loaded: 0..<10))
        // Sorting brings rows from hundreds of places away.
        let sorted = old.sorted { ($0 * 7919 % 1000) > ($1 * 7919 % 1000) }
        #expect(ListController.comesFromAfar(old: old, new: sorted, loaded: 0..<10))
        // Reversing a short list keeps every row near.
        #expect(!ListController.comesFromAfar(old: Array(old.prefix(30)), new: Array(old.prefix(30)).reversed(), loaded: 0..<25))
    }
}
