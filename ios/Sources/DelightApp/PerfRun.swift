#if canImport(UIKit)
import DelightHost
import UIKit
import UltraView

/// A scripted performance pass over the feed, started with `-perfRun YES`:
/// flings through its rows, jumps to the far end and flings back, then sorts
/// it a few times. Each phase is measured by UltraView's `MainThreadMonitor`
/// (busy turns, frames and hitches) and `Diagnostics` (layout, text and
/// drawing on the main thread, which must stay zero), and the list's own
/// `applyChanges` time. It prints one JSON line starting with
/// `DELIGHT_PERF ` and shows a summary on screen.
@MainActor
final class PerfRun {
    let stage: Stage
    private var steps: [(name: String, seconds: Double, action: @MainActor () -> Void)] = []
    private let monitor = MainThreadMonitor.shared
    private var startCounts = Diagnostics.shared.counts

    init(stage: Stage) {
        self.stage = stage
    }

    private var list: UltraListView? {
        stage.session.inspect { tree in tree.listNodes }.first.flatMap(stage.listView)
    }

    func start() {
        steps = [
            ("settle", 2, {}),
            ("fling down", 4, { [weak self] in self?.fling(-14000, times: 4, every: 0.9) }),
            ("fling up", 4, { [weak self] in self?.fling(14000, times: 4, every: 0.9) }),
            ("jump to end", 1.5, { [weak self] in
                guard let list = self?.list else { return }
                list.scrollTo(.init(index: max(0, list.items.count - 1)), transition: .none)
            }),
            ("fling from end", 3, { [weak self] in self?.fling(14000, times: 3, every: 0.9) }),
            ("jump to top", 1.5, { [weak self] in self?.list?.scrollTo(.init(index: 0), transition: .none) }),
            ("sort", 7, { [weak self] in self?.sort(times: 4, every: 1.5) }),
        ]
        monitor.start(phase: "launch")
        run(0)
    }

    private func run(_ index: Int) {
        guard index < steps.count else { return finish() }
        let step = steps[index]
        monitor.beginPhase(step.name)
        step.action()
        DispatchQueue.main.asyncAfter(deadline: .now() + step.seconds) { [weak self] in self?.run(index + 1) }
    }

    private func fling(_ velocity: Double, times: Int, every: Double) {
        for i in 0..<times {
            DispatchQueue.main.asyncAfter(deadline: .now() + Double(i) * every) { [weak self] in
                self?.list?.beginMomentum(velocity: velocity)
            }
        }
    }

    /// Taps the feed's Top, Shuffle and Newest in turn: each moves rows
    /// across the whole list in one `children` op.
    private func sort(times: Int, every: Double) {
        let names = ["Top", "Shuffle", "Newest", "Shuffle"]
        let buttons = names.map { name in stage.session.inspect { $0.tappableNode(text: name) } }
        for i in 0..<times {
            DispatchQueue.main.asyncAfter(deadline: .now() + Double(i) * every) { [weak self] in
                if let button = buttons[i % buttons.count] { self?.stage.session.tap(button) }
            }
        }
    }

    private func finish() {
        monitor.stop()
        let counts = Diagnostics.shared.counts - startCounts
        let applies = stage.listApplyTimes.map { $0 * 1000 }.sorted()
        let commit = stage.host.statistics.current
        var phases: [[String: Any]] = []
        for phase in monitor.summaries {
            phases.append([
                "phase": phase.phase, "seconds": phase.seconds, "turns": phase.turns,
                "maxTurnMs": phase.maxTurnMilliseconds, "p99TurnMs": phase.p99TurnMilliseconds,
                "frames": phase.frames, "maxFrameMs": phase.maxFrameMilliseconds,
                "p99FrameMs": phase.p99FrameMilliseconds, "hitches": phase.hitches,
                "hitchMs": phase.hitchMilliseconds, "stalls": phase.stalls,
            ])
        }
        let report: [String: Any] = [
            "rows": list?.items.count ?? 0,
            "phases": phases,
            "listApplyMs": [
                "count": applies.count, "max": applies.last ?? 0,
                "median": applies.isEmpty ? 0 : applies[applies.count / 2],
                "all": applies,
            ],
            "hostCommits": ["count": commit.commits, "maxMs": commit.maxMilliseconds, "avgMs": commit.averageMilliseconds],
            "mainThreadWork": ["passes": counts.passesOnMain, "measurements": counts.measurementsOnMain, "draws": counts.drawsOnMain],
        ]
        if let data = try? JSONSerialization.data(withJSONObject: report, options: [.sortedKeys]),
           let line = String(data: data, encoding: .utf8) {
            print("DELIGHT_PERF \(line)")
            NSLog("DELIGHT_PERF %@", line)
        }
        let label = UILabel()
        label.accessibilityIdentifier = "perf done"
        label.text = "perf done"
        label.frame = CGRect(x: 0, y: 0, width: 1, height: 1)
        stage.host.window?.addSubview(label)
    }
}
#endif
