import DelightHost
import DelightRuntime
import Testing

/// examples/counter.dl, as `scripts/build-rust.sh` builds it by default.
@Suite struct CounterTests {
    @Test func tapsChangeTheCount() throws {
        let session = Session { CoreRuntime() }
        #expect(session.text(ofNode: 3) == "Count: 0")
        let plus = try #require(session.tappableNode(text: "+"))
        let minus = try #require(session.tappableNode(text: "-"))
        session.tap(plus)
        session.tap(plus)
        session.tap(minus)
        #expect(session.text(ofNode: 3) == "Count: 1")
        #expect(session.decodingErrors.isEmpty)
    }

    @Test func aBiggerStepShowsTheCaption() throws {
        let session = Session { CoreRuntime() }
        let step = try #require(session.tappableNode(text: "step 1"))
        session.tap(step)
        #expect(session.tappableNode(text: "step 10") == step)
        session.tap(try #require(session.tappableNode(text: "+")))
        #expect(session.text(ofNode: 3) == "Count: 10")
        #expect(session.root.children.first?.children.count == 4)
    }
}
