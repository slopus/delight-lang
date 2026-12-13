import UltraView

/// Delight's design tokens as UltraView values. Each colour has a light and a
/// dark variant; UltraView resolves them off the main thread for the host's
/// current appearance.
public enum Theme {
    public static let background = Color.dynamic(light: .white, dark: Color(hex: 0x000000))
    public static let primary = Color.dynamic(light: Color(hex: 0x1D1D1F), dark: Color(hex: 0xF5F5F7))
    public static let secondary = Color.dynamic(light: Color(hex: 0x86868B), dark: Color(hex: 0x98989D))
    public static let accent = Color.dynamic(light: Color(hex: 0x0A64FF), dark: Color(hex: 0x6AA3FF))
    /// The fill behind a button.
    public static let buttonFill = Color.dynamic(light: Color(hex: 0x0A64FF, alpha: 0.12), dark: Color(hex: 0x1C2A44))

    /// A `color` or `background` token, or nil for one this host doesn't know.
    public static func color(_ token: String) -> Color? {
        switch token {
        case "primary": primary
        case "secondary": secondary
        case "accent": accent
        case "blue": Color.dynamic(light: Color(hex: 0x0A64FF), dark: Color(hex: 0x6AA3FF))
        case "red": Color.dynamic(light: Color(hex: 0xE5484D), dark: Color(hex: 0xFF6369))
        case "green": Color.dynamic(light: Color(hex: 0x30A46C), dark: Color(hex: 0x3DD68C))
        case "yellow": Color.dynamic(light: Color(hex: 0xF5A524), dark: Color(hex: 0xFFC53D))
        case "purple": Color.dynamic(light: Color(hex: 0x8E4EC6), dark: Color(hex: 0xBF7AF0))
        case "teal": Color.dynamic(light: Color(hex: 0x12A594), dark: Color(hex: 0x0BD8B6))
        case "surface": Color.dynamic(light: Color(hex: 0x7F7F7F, alpha: 0.12), dark: Color(hex: 0x7F7F7F, alpha: 0.24))
        default: nil
        }
    }

    /// A `font` token, or nil for one this host doesn't know. Sizes follow
    /// Dynamic Type through UltraView's text nodes.
    public static func font(_ token: String) -> (size: Double, weight: FontWeight)? {
        switch token {
        case "title": (28, .bold)
        case "headline": (17, .semibold)
        case "body": (17, .regular)
        case "caption": (12, .regular)
        default: nil
        }
    }
}
