import XCTest

/// examples/todo.dl in the app: a tap edits a title in place through a native
/// text field, and a long press drags a row to a new place.
final class TodoUITests: XCTestCase {
    @MainActor
    func launch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-app", "Todo"]
        app.launch()
        XCTAssertTrue(app.buttons["Call Grandma"].waitForExistence(timeout: 10))
        return app
    }

    @MainActor
    func testATapEditsATitleInPlace() {
        let app = launch()
        app.buttons["Call Grandma"].tap()
        let field = app.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        XCTAssertEqual(field.value as? String, "Call Grandma")
        keep(app, "editing")
        field.typeText(" back\n")
        XCTAssertTrue(app.buttons["Call Grandma back"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.textFields.firstMatch.exists)
        XCTAssertEqual(order(app), ["Buy oat milk", "Call Grandma back", "Water the plants"])
    }

    @MainActor
    func testDraggingARowReorders() {
        let app = launch()
        XCTAssertEqual(order(app), ["Buy oat milk", "Call Grandma", "Water the plants"])
        let first = app.buttons["Buy oat milk"], last = app.buttons["Water the plants"]
        let start = first.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        let end = last.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 1.2))
        start.press(forDuration: 0.6, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.3)
        let moved = expectation(for: NSPredicate { _, _ in
            self.order(app) == ["Call Grandma", "Water the plants", "Buy oat milk"]
        }, evaluatedWith: app)
        wait(for: [moved], timeout: 5)
        keep(app, "after-drag")
    }

    @MainActor
    func testAddingATodo() {
        let app = launch()
        app.staticTexts["What needs doing?"].tap()
        let field = app.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.typeText("Fix the bike\n")
        XCTAssertTrue(app.buttons["Fix the bike"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["4 left"].exists)
    }

    /// The titles top to bottom, by where they are on screen.
    @MainActor
    func order(_ app: XCUIApplication) -> [String] {
        let titles = ["Buy oat milk", "Call Grandma", "Call Grandma back", "Water the plants"]
        return titles.map { app.buttons[$0] }.filter(\.exists)
            .sorted { $0.frame.midY < $1.frame.midY }.map(\.label)
    }

    @MainActor
    func keep(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
