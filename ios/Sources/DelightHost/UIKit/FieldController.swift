#if canImport(UIKit)
import UIKit
import UltraView

/// Edits a Delight `field`: while it is being edited, a native `UITextField`
/// sits exactly over the field's text node (which hides), sending `text` on
/// every edit and `submit` once when editing ends.
@MainActor
final class FieldController: NSObject, UITextFieldDelegate {
    private(set) var fields: [UInt32: FieldUpdate] = [:]
    private let send: (Event) -> Void
    private var editing: Editing?
    private var link: CADisplayLink?
    /// Frames to keep waiting for a field's view to be mounted.
    private var waiting: (node: UInt32, frames: Int)?

    private struct Editing {
        let node: UInt32
        let textField: UITextField
        weak var textView: UIView?
        var submitted = false
    }

    init(send: @escaping (Event) -> Void) {
        self.send = send
    }

    func apply(_ update: FieldUpdate) {
        fields[update.node] = update
        if var editing, editing.node == update.node {
            if !update.editing {
                // The app ended editing itself: nothing to tell it.
                editing.submitted = true
                self.editing = editing
                end(update.node)
            } else if update.valueChanged, editing.textField.text != update.value {
                editing.textField.text = update.value
            }
        } else if update.editing {
            begin(update.node)
        }
    }

    /// Focuses a field: the app asked for it, or the person pressed it.
    func begin(_ node: UInt32) {
        guard let update = fields[node] else { return }
        if let editing, editing.node != node { end(editing.node) }
        guard editing == nil else { return }
        guard let textView = update.view.view, let container = textView.superview, textView.window != nil else {
            // Mounted by a later commit: try again on the next frames.
            waiting = (node, 120)
            startLink()
            return
        }
        waiting = nil
        let textField = UITextField(frame: textView.frame)
        textField.font = Self.font(update)
        textField.textColor = .label
        textField.text = update.value
        textField.placeholder = update.placeholder
        textField.returnKeyType = .done
        textField.delegate = self
        textField.accessibilityIdentifier = "field-\(node)"
        textField.addTarget(self, action: #selector(changed(_:)), for: .editingChanged)
        container.addSubview(textField)
        textView.isHidden = true
        editing = Editing(node: node, textField: textField, textView: textView)
        startLink()
        textField.becomeFirstResponder()
    }

    /// The field left the tree (the app showed something else in its place):
    /// editing ends, and there is no one to send `submit` to.
    func remove(_ node: UInt32) {
        fields[node] = nil
        if waiting?.node == node { waiting = nil }
        guard var current = editing, current.node == node else { return }
        current.submitted = true
        editing = current
        end(node)
    }

    private func end(_ node: UInt32) {
        guard let current = editing, current.node == node else { return }
        editing = nil
        current.textView?.isHidden = false
        current.textField.delegate = nil
        current.textField.resignFirstResponder()
        current.textField.removeFromSuperview()
        if !current.submitted { send(.submit(node: node)) }
    }

    @objc private func changed(_ textField: UITextField) {
        guard let editing else { return }
        send(.text(node: editing.node, value: textField.text ?? ""))
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        guard var editing else { return true }
        editing.submitted = true
        self.editing = editing
        send(.submit(node: editing.node))
        // The app ends editing by setting `editing: false`; a field it keeps
        // editing (such as one that adds a todo) stays up for the next.
        DispatchQueue.main.async { [weak self] in
            guard var current = self?.editing, current.node == editing.node else { return }
            current.submitted = false
            self?.editing = current
        }
        return false
    }

    func textFieldDidEndEditing(_ textField: UITextField) {
        guard let editing, editing.textField === textField else { return }
        end(editing.node)
    }

    /// Keeps the text field over its node while the node moves (a row that
    /// slides, a list that scrolls), and retries a field not yet mounted.
    private func startLink() {
        guard link == nil else { return }
        let link = CADisplayLink(target: self, selector: #selector(tick))
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    @objc private func tick() {
        if let waiting {
            self.waiting = waiting.frames > 0 ? (waiting.node, waiting.frames - 1) : nil
            begin(waiting.node)
        }
        if let editing, let textView = editing.textView, let container = textView.superview {
            if editing.textField.superview !== container { container.addSubview(editing.textField) }
            let frame = textView.layer.presentation()?.frame ?? textView.frame
            if editing.textField.frame != frame { editing.textField.frame = frame }
        }
        if editing == nil, waiting == nil {
            link?.invalidate()
            link = nil
        }
    }

    var editingNode: UInt32? { editing?.node }

    static func font(_ update: FieldUpdate) -> UIFont {
        let weight: UIFont.Weight = switch update.fontWeight {
        case .bold: .bold
        case .semibold: .semibold
        case .medium: .medium
        default: .regular
        }
        return UIFontMetrics(forTextStyle: .body).scaledFont(for: .systemFont(ofSize: update.fontSize, weight: weight))
    }
}
#endif
