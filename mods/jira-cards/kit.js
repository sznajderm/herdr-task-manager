// The popup look of Jira cards.
//
// The popup has one gradient (its "hues"), pink to turquoise. It paints the top strip,
// the glow behind the header, the selected row and the counts. Keep it to two colors, and
// keep green and red out of it: green marks primary buttons, red destructive ones.
// Get it in render with `const t = kit.skin(theme())` and pass t everywhere.
//
// GPUI's .bg() takes only a color, so a gradient is painted as a path
// (window.paint_path) with a linear-gradient background. Buttons never use one.
import { div, svg, Background, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

const HUES = ["#ff4fa3", "#22d3ee"]; // hot pink, then turquoise

// The theme with the shared hues added. The name argument is no longer used.
export function skin(t, _name) {
  return { ...t, hues: HUES };
}

const hues = (t) => t.hues ?? [t.accent];
export const hue = (t, i = 0) => hues(t)[i % hues(t).length];
export const lastHue = (t) => hues(t)[hues(t).length - 1];

// ---- colors

// A color with a new alpha (two hex digits).
export const alpha = (color, a) => color.slice(0, 7) + a;

// A tint of the theme's text color. a is the alpha as two hex digits.
export const tint = (t, a) => t.foreground.slice(0, 7) + a;

export const hairline = (t) => tint(t, "14");
export const rowHover = (t) => tint(t, "0a");
// The selected row and message: violet, where the pink and the turquoise meet.
export const SELECTED = "#a78bfa";
export const rowSelected = (_t) => alpha(SELECTED, "30");

// A rectangle that fills the painted bounds, built once.
let fullRect = null;
const rect = () => fullRect ??= PathBuilder.fill()
  .move_to(0, 0).line_to("100%", 0).line_to("100%", "100%").line_to(0, "100%").close().build();

// A smooth left-to-right gradient that fills its parent (the parent needs .relative()).
// stops: colors with or without alpha. Put it first so the content draws over it.
// The GPU paints each pair of stops as one real gradient, so there are no bands.
// The last two arguments are unused; they are kept so older calls still work.
export function gradient(stops, _slices, _radius) {
  const pairs = stops.length < 2 ? [[stops[0], stops[0]]] : stops.slice(1).map((c, i) => [stops[i], c]);
  return h_flex().absolute().inset_0()
    .children(pairs.map(([a, b]) => div().flex_1().h_full().relative()
      .child(window.paint_path(rect(),
        Background.linear_gradient(90, Background.stop(a, 0), Background.stop(b, 1)).color_space("oklab"))
        .absolute().inset_0())));
}

// ---- pieces

// The popup's outer box. Herdr draws the frame around it.
export function shell(t, id) {
  return v_flex().id(id).w_full().bg(t.popover).text_size(13).text_color(t.foreground);
}

// The header area: the hues as a thin strip on top and a glow fading to the right.
// content: the header's own row, such as h_flex().px(18).gap(10).items_center()....
export function headerBar(t, height, content) {
  return v_flex().flex_none()
    .child(div().flex_none().h(3).w_full().relative().child(gradient(hues(t), 60)))
    .child(div().flex_none().h(height - 3).w_full().relative()
      .child(gradient([alpha(hue(t), "38"), alpha(hue(t, 1), "14"), alpha(lastHue(t), "00")], 48))
      .child(content.size_full()));
}

// A header icon in the first hue, with nothing behind it.
export function badgeIcon(t, icon) {
  return svg(icon).flex_none().size(18).text_color(hue(t));
}

// A full-width line between areas.
export function divider(t) {
  return div().flex_none().h(1).w_full().bg(hairline(t));
}

// A count. With a color it glows in that color; zero stays neutral but readable.
export function countPill(t, n, color) {
  const c = color ?? hue(t);
  return div().flex_none().px(7).rounded(6)
    .bg(n ? alpha(c, "33") : tint(t, "24"))
    .text_size(11).font_bold().text_color(n ? c : t.muted).child(String(n));
}

// A count of things waiting for you, like an app's notification badge: a solid soft red with
// white text, so a waiting count stands out. Zero falls back to the quiet countPill.
export function alertCount(t, n) {
  if (!n) return countPill(t, 0);
  return div().flex_none().px(7).rounded(6).bg("#ef4444")
    .text_size(11).font_bold().text_color("#ffffff").child(String(n));
}

// A small tag. A color gives it a tint of that color; none keeps it neutral.
export function tag(t, text, color) {
  return div().flex_none().px(7).py(1).rounded(6)
    .bg(color ? alpha(color, "2e") : tint(t, "10"))
    .border_1().border_color(color ? alpha(color, "40") : "#00000000")
    .text_size(11).font_medium().text_color(color ?? t.muted).child(text);
}

// A dot and a label, for a source or a state.
export function dotLabel(t, text, color) {
  return h_flex().flex_none().gap(6).items_center()
    .child(div().size(7).rounded_full().bg(color))
    .child(div().text_size(11.5).font_medium().text_color(color).child(text));
}

// A keyboard key drawn as a physical key: black text on a white face, sitting on a grey lip
// along the bottom. Every key looks the same, on the popup and on buttons alike.
// The last three arguments of keyCap are unused; they are kept so older calls still work.
function cap(key) {
  return div().flex_none().rounded(5).pb(2).bg("#b4b9c280").border_1().border_color("#00000040")
    .child(h_flex().h(16).min_w(16).px(4).rounded(4).items_center().justify_center()
      .bg("#ffffff99")
      .text_size(10.5).font_semibold().text_color("#000000").child(key));
}

export function keyCap(_t, key, _color, _border) {
  return cap(key);
}

// A list row. Selected: one solid tint of the first hue. No gradient, bar or border.
export function row(t, id, on) {
  return h_flex().id(id).relative().rounded(8).cursor_pointer()
    .when(on, (el) => el.bg(rowSelected(t)))
    .hover((s) => s.bg(on ? rowSelected(t) : rowHover(t)));
}

// A section label in a list: a colored dot, the title in small capitals in that color,
// a count, a hint.
export function sectionLabel(t, { id, title, color, count, hint }) {
  const c = color ?? t.muted;
  return h_flex().id(id).flex_none().gap(8).items_center().px(12).pt(14).pb(6)
    .child(div().size(7).rounded_full().bg(c))
    .child(div().text_size(11).font_bold().text_color(c).child(title.toUpperCase()))
    .when(count !== undefined, (el) => el.child(countPill(t, count, c)))
    .when(Boolean(hint), (el) => el.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(hint)));
}

// A raised card inside the popup, such as a detail panel. Its top edge carries the hues.
export function card(t) {
  return v_flex().flex_none().relative().rounded(12).overflow_hidden().border_1().border_color(hairline(t)).bg(tint(t, "05"))
    .child(div().absolute().top(0).left(12).right(12).h(2).child(gradient(hues(t).map((c) => alpha(c, "aa")), 40)));
}

// Solid button colors, the same in every popup: [fill, fill on hover]. All three come from
// the terminal theme's own colors, not from the popup gradient, and all take dark text.
const BUTTON_FILL = {
  primary: (t) => [t.ansi2, t.ansi10], // green: the action you came to do
  danger: (t) => [t.ansi1, t.ansi9], // red: deletes or cannot be undone
  secondary: (t) => [t.ansi4, t.ansi12], // blue: every other button
};

// A button, always one solid color. kind: "primary" (green), "danger" (red) or none
// (secondary, blue). primary: true is the same as kind: "primary".
export function button(t, { id, label, key, kind, primary, onClick }) {
  const ink = "#10181a";
  const fill = BUTTON_FILL[kind ?? (primary ? "primary" : "secondary")](t);
  return h_flex().id(id).flex_none().gap(6).items_center().h(28).px(10).rounded(7).cursor_pointer()
    .text_size(12).font_semibold()
    .bg(fill[0]).border_1().border_color(fill[0]).text_color(ink)
    .hover((x) => x.bg(fill[1]).border_color(fill[1]))
    .on_click((e, cx) => onClick(e, cx))
    .child(label)
    .when(Boolean(key), (el) => el.child(
      cap(key)));
}

// The key hints along the bottom: [[key, what], ...] on the left, more on the right.
// A notice replaces the hints for a moment.
export function footer(t, { left = [], right = [], notice, noticeColor }) {
  const hint = ([key, what]) => h_flex().flex_none().gap(6).items_center()
    .child(keyCap(t, key)).child(div().text_size(11).text_color(t.dim).child(what));
  const bar = h_flex().flex_none().h(38).px(18).gap(14).items_center().relative()
    .child(gradient([alpha(lastHue(t), "00"), alpha(lastHue(t), "10"), alpha(lastHue(t), "22")], 40));
  if (notice) return bar.child(div().text_size(11.5).font_medium().text_color(noticeColor ?? t.done).child(notice));
  return bar.children(left.map(hint)).child(div().flex_1()).children(right.map(hint));
}

// A centered message for an empty or waiting list.
export function emptyState(t, { icon, title, body }) {
  return v_flex().flex_1().items_center().justify_center().gap(12)
    .when(Boolean(icon), (el) => el.child(svg(icon).size(40).text_color(hue(t, 1))))
    .child(div().text_size(16).font_bold().text_color(hue(t, 1)).child(title))
    .when(Boolean(body), (el) => el.child(div().text_size(12).text_color(t.dim).child(body)));
}
