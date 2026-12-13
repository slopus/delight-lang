import XCTest

/// examples/counter.dl in the app: UltraView draws the text, and each node's
/// accessibility carries it, so UI automation finds buttons and labels.
final class CounterUITests: XCTestCase {
    @MainActor
    func testTappingPlusCounts() {
        let app = XCUIApplication()
        app.launchArguments = ["-app", "Counter"]
        app.launch()
        XCTAssertTrue(app.staticTexts["Hello, Delight!"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Count: 0"].exists)
        keepScreenshot(of: app, named: "before")

        app.buttons["+"].tap()
        XCTAssertTrue(app.staticTexts["Count: 1"].waitForExistence(timeout: 5))
        keepScreenshot(of: app, named: "after-plus")

        app.buttons["step 1"].tap()
        XCTAssertTrue(app.buttons["step 10"].waitForExistence(timeout: 5))
        app.buttons["-"].tap()
        XCTAssertTrue(app.staticTexts["Count: -9"].waitForExistence(timeout: 5))
        keepScreenshot(of: app, named: "after-step-minus")
    }

    /// Kept in the result bundle, for a look at what UltraView drew.
    @MainActor
    private func keepScreenshot(of app: XCUIApplication, named name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
