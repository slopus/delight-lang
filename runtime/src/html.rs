//! A static HTML snapshot of the live tree, laid out with flexbox.

use crate::layout::flatten;
use crate::ui::{Live, LiveElement};
use crate::{Kind, Prop, Value};

const PAGE_STYLE: &str = "body{margin:0;padding:24px;font:15px/1.4 -apple-system,system-ui,sans-serif;\
color:#1d1d1f;background:#fff}.v{display:flex;flex-direction:column;align-items:flex-start}\
.h{display:flex;flex-direction:row;align-items:center}.s{flex:1}\
button{font:inherit;color:#0a64ff;background:none;border:0;padding:0;cursor:pointer}\
@media(prefers-color-scheme:dark){body{color:#f5f5f7;background:#111}button{background:#1c2a44;color:#6aa3ff}}";

pub fn render_html<S>(title: &str, roots: &[Live<S>]) -> String {
    let mut body = String::new();
    for e in flatten(roots) {
        element(e, &mut body);
    }
    format!(
        "<!doctype html>\n<html><head><meta charset=\"utf-8\"><title>{}</title>\
         <style>{PAGE_STYLE}</style></head>\n<body>\n{body}</body></html>\n",
        escape(title)
    )
}

fn color(token: &str) -> &'static str {
    match token {
        "red" => "#e5484d",
        "green" => "#30a46c",
        "yellow" => "#f5a524",
        "accent" | "blue" => "#0a64ff",
        "purple" => "#8e4ec6",
        "teal" => "#12a594",
        "surface" => "rgba(127,127,127,.12)",
        "secondary" => "#86868b",
        _ => "inherit",
    }
}

fn flex_value(token: &str) -> &'static str {
    match token {
        "center" => "center",
        "end" => "flex-end",
        "stretch" => "stretch",
        "between" => "space-between",
        _ => "flex-start",
    }
}

fn element<S>(e: &LiveElement<S>, out: &mut String) {
    let mut css = String::new();
    let num = |p| e.prop(p).map(Value::as_int);
    let token = |p| e.prop(p).map(Value::as_str);
    if let Some(n) = num(Prop::Padding) {
        css += &format!("padding:{n}px;");
    }
    if let Some(n) = num(Prop::Gap) {
        css += &format!("gap:{n}px;");
    }
    if let Some(n) = num(Prop::Radius) {
        css += &format!("border-radius:{n}px;");
    }
    if let Some(n) = num(Prop::Flex) {
        css += &format!("flex:{n};");
    }
    if let Some(v) = token(Prop::Align) {
        css += &format!("align-items:{};", flex_value(&v));
    }
    if let Some(v) = token(Prop::Justify) {
        css += &format!("justify-content:{};", flex_value(&v));
    }
    if let Some(v) = token(Prop::Color) {
        css += &format!("color:{};", color(&v));
    }
    if let Some(v) = token(Prop::Background) {
        css += &format!("background:{};", color(&v));
    }
    if let Some(v) = e.prop(Prop::Font) {
        css += match v.as_str().as_str() {
            "title" => "font-size:28px;font-weight:700;",
            "headline" => "font-weight:600;",
            "caption" => "font-size:12px;opacity:.7;",
            _ => "",
        };
    }
    let id =
        e.id.map(|id| format!(" id=\"{}\"", escape(id)))
            .unwrap_or_default();
    let style = if css.is_empty() {
        String::new()
    } else {
        format!(" style=\"{css}\"")
    };
    let content = || escape(&e.prop(Prop::Content).map(Value::as_str).unwrap_or_default());
    match e.kind {
        Kind::Text => *out += &format!("<span{id}{style}>{}</span>\n", content()),
        Kind::Button => *out += &format!("<button{id}{style}>{}</button>\n", content()),
        Kind::Spacer => *out += "<div class=\"s\"></div>\n",
        Kind::Column | Kind::Row => {
            let class = if e.kind == Kind::Column { "v" } else { "h" };
            *out += &format!("<div class=\"{class}\"{id}{style}>\n");
            for kid in flatten(&e.children) {
                element(kid, out);
            }
            *out += "</div>\n";
        }
    }
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
