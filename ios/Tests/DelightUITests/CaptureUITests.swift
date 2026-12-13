import XCTest

/// Not a check: holds the screen still at moments worth a screenshot (a row
/// mid-drag, a title being edited, the feed mid-sort) while a recorder
/// outside captures it. Runs only with TEST_RUNNER_DELIGHT_CAPTURE=1.
final class CaptureUITests: XCTestCase {
    override func setUpWithError() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["DELIGHT_CAPTURE"] == "1")
    }

    @MainActor
    func testCaptureTodoAndFeed() {
        let todo = XCUIApplication()
        todo.launchArguments = ["-app", "Todo"]
        todo.launch()
        XCTAssertTrue(todo.buttons["Buy oat milk"].waitForExistence(timeout: 10))
        sleep(1)
        // Drag the first row down and hold it between the others.
        let start = todo.buttons["Buy oat milk"].coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        let middle = todo.buttons["Water the plants"].coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: -0.2))
        start.press(forDuration: 0.6, thenDragTo: middle, withVelocity: .slow, thenHoldForDuration: 3)
        sleep(2)
        todo.buttons["Call Grandma"].tap()
        XCTAssertTrue(todo.textFields.firstMatch.waitForExistence(timeout: 5))
        todo.textFields.firstMatch.typeText(" back")
        sleep(3)
        todo.textFields.firstMatch.typeText("\n")
        sleep(1)

        let feed = XCUIApplication()
        feed.launchArguments = ["-app", "Feed", "-animationSpeed", "0.12"]
        feed.launch()
        XCTAssertTrue(feed.staticTexts["Post number 1"].waitForExistence(timeout: 20))
        sleep(2)
        feed.buttons["Top"].tap()
        sleep(3)
        // Boost the fourth post: it rises to the top and the rows above it
        // make way, slowed down for the recorder.
        feed.buttons.matching(NSPredicate(format: "label == 'Boost'")).element(boundBy: 3).tap()
        sleep(3)
        feed.buttons["Shuffle"].tap()
        sleep(3)
    }

    /// Screenshots as fast as the runner can take them, into
    /// DELIGHT_CAPTURE_DIR.
    @MainActor
    func burst(_ name: String) {
        guard let dir = ProcessInfo.processInfo.environment["DELIGHT_CAPTURE_DIR"] else { return }
        for i in 0..<16 {
            let png = XCUIScreen.main.screenshot().pngRepresentation
            try? png.write(to: URL(fileURLWithPath: "\(dir)/\(name)-\(String(format: "%02d", i)).png"))
        }
    }
}
