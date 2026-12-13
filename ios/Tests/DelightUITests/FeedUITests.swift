import XCTest

/// examples/feed.dl in the app: 10,000 posts in a virtualized list. Sorting
/// moves rows, and what the screen shows follows the app's order.
final class FeedUITests: XCTestCase {
    @MainActor
    func testSortingMovesRowsAndTheScreenFollows() {
        let app = XCUIApplication()
        app.launchArguments = ["-app", "Feed"]
        app.launch()
        XCTAssertTrue(app.staticTexts["Post number 1"].waitForExistence(timeout: 20))
        XCTAssertTrue(app.staticTexts["10000 posts, newest"].exists)
        XCTAssertEqual(Array(visibleTitles(app).prefix(3)), ["Post number 1", "Post number 2", "Post number 3"])

        app.buttons["Top"].tap()
        XCTAssertTrue(app.staticTexts["10000 posts, top"].waitForExistence(timeout: 5))
        // The most liked post (likes 999) is first; its title follows from
        // examples/feed.dl's `i * 7919 % 1000`.
        let top = expectation(for: NSPredicate { _, _ in
            let titles = self.visibleTitles(app)
            return !titles.isEmpty && titles.first != "Post number 1" && app.buttons["♥ 999"].exists
        }, evaluatedWith: app)
        wait(for: [top], timeout: 8)
        let likes = visibleLikes(app)
        XCTAssertEqual(likes, likes.sorted(by: >), "rows on screen are in the app's order")
        keep(app, "top")

        app.buttons["Newest"].tap()
        let back = expectation(for: NSPredicate { _, _ in
            Array(self.visibleTitles(app).prefix(3)) == ["Post number 1", "Post number 2", "Post number 3"]
        }, evaluatedWith: app)
        wait(for: [back], timeout: 8)
    }

    /// Titles on screen, top to bottom.
    @MainActor
    func visibleTitles(_ app: XCUIApplication) -> [String] {
        let screen = app.windows.firstMatch.frame
        return app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Post number'")).allElementsBoundByIndex
            .filter { $0.frame.intersects(screen) && $0.frame.minY > 120 }
            .sorted { $0.frame.midY < $1.frame.midY }.map(\.label)
    }

    /// Like counts on screen, top to bottom.
    @MainActor
    func visibleLikes(_ app: XCUIApplication) -> [Int] {
        let screen = app.windows.firstMatch.frame
        return app.buttons.matching(NSPredicate(format: "label BEGINSWITH '♥ '")).allElementsBoundByIndex
            .filter { $0.frame.intersects(screen) && $0.frame.minY > 120 && $0.frame.maxY < screen.maxY }
            .sorted { $0.frame.midY < $1.frame.midY }
            .compactMap { Int($0.label.dropFirst(2)) }
    }

    @MainActor
    func keep(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
