#if canImport(UIKit)
import DelightHost
import DelightRuntime
import UIKit
import UltraView

/// The app's entry point. It lives in a library target because xtool builds
/// the app from the `DelightApp` product; the XcodeGen app target compiles
/// this same directory.
@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        #if SWIFT_PACKAGE
        ImageDrawing.bundles = [Bundle.module]
        #endif
        let window = UIWindow(windowScene: scene)
        window.rootViewController = AppController()
        // `-animationSpeed 0.2` slows every animation, for recordings.
        let speed = UserDefaults.standard.double(forKey: "animationSpeed")
        if speed > 0 { window.layer.speed = Float(speed) }
        window.makeKeyAndVisible()
        self.window = window
    }
}

/// Shows one of the linked Delight apps full screen, with a picker at the top
/// to switch between them. Each app keeps its session, and its state, while
/// another is shown. `-app Todo` on the command line picks the first one.
final class AppController: UIViewController {
    /// The apps in examples/, by the names in their `app` lines.
    static let apps = ["Counter", "Todo", "Feed"]
    let linked = AppController.apps.filter(CoreRuntime.isLinked)
    private(set) var stages: [String: Stage] = [:]
    private(set) var current: Stage?
    private lazy var picker = UISegmentedControl(items: linked)
    private let container = UIView()
    private var perfRun: PerfRun?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        picker.accessibilityIdentifier = "app picker"
        picker.addTarget(self, action: #selector(picked), for: .valueChanged)
        picker.isHidden = linked.count < 2
        for subview in [picker, container] {
            subview.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(subview)
        }
        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            picker.topAnchor.constraint(equalTo: guide.topAnchor, constant: 4),
            picker.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 16),
            picker.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -16),
            container.topAnchor.constraint(equalTo: linked.count < 2 ? guide.topAnchor : picker.bottomAnchor, constant: linked.count < 2 ? 0 : 4),
            container.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            container.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            container.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
        let requested = UserDefaults.standard.string(forKey: "app")
        let first = linked.first { $0.caseInsensitiveCompare(requested ?? "") == .orderedSame } ?? linked.first
        if let first, let index = linked.firstIndex(of: first) {
            picker.selectedSegmentIndex = index
            show(first)
        }
        if UserDefaults.standard.bool(forKey: "perfRun"), let current {
            perfRun = PerfRun(stage: current)
            perfRun?.start()
        }
    }

    @objc private func picked() {
        show(linked[picker.selectedSegmentIndex])
    }

    private func show(_ name: String) {
        current?.host.removeFromSuperview()
        let stage = stages[name] ?? Stage(session: Session {
            CoreRuntime(app: name) ?? CoreRuntime()
        })
        stages[name] = stage
        current = stage
        stage.host.frame = container.bounds
        stage.host.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.addSubview(stage.host)
        view.endEditing(true)
    }
}
#endif
