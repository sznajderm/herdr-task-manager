// Jira cards: one card per Jira ticket assigned to you now or before, updated
// in the last 30 days and not done. A sub-task's card sits inside its parent's card.
//
// It opens as a popup (mod.open, from the palette), or docked as a panel in a layout block.
// In the tasks layout, cmd-shift-j shows or hides the docked panel (block jira-panel). Docked, it never
// takes the keyboard and refreshes every 10 minutes while the window shows.
//
// The chips above the cards filter by Jira status. Click a chip to add its status to the
// filter, click it again to take it out. All clears the filter. A card stays when it or a
// card inside it matches one of the statuses. "Assigned to me" keeps only the tickets
// assigned to you now, and works with the statuses. All clears both. The choices are
// kept in localStorage.
//
// Each card has a row of bricks, one per delivery step (stages.js): green when done, red
// when it failed, grey when not reached. Hover a brick to see the step and why. The card
// also shows the Jira status and a link to every pull request that names the ticket. The
// ticket key links to Jira. A PR brick is green only when it is done for every PR.
//
// Data: Jira through the Atlassian CLI (acli), pull requests through gh, plan files
// from the local repos (data.js). The last answer is kept in shared state, so the
// popup opens at once and refreshes in the background.
//
// Above the header, a strip shows Claude's usage limits: the 5-hour and the weekly window,
// with the time to reset (usage.js), one line per Claude account. It reads them every
// minute from the files that scripts/save-claude-usage.sh writes from the status line.
//
// Each card can hold a note of your own, kept in localStorage by ticket key and never sent
// to Jira. Click "+ note" (or the note) to edit it. Click outside the note to close it.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, TextareaState, Textarea } from "gpui-base";
import { checking, closeOverlay, exec, props, setShared, shared, theme, window } from "herdr";
import * as kit from "./kit.js";
import { load, claudeUsage } from "./data.js";
import { steps, byStatus } from "./stages.js";
import { windows } from "./usage.js";
import { withTimeout } from "./timeout.js";

const CACHE_KEY = "jira-cards.data";
const JIRA_BLUE = "#579dff";
const BRICK = { done: "#22c55e", fail: "#ef4444" }; // todo: grey from the theme
const STATE_TEXT = { done: "done", fail: "failed", todo: "not yet" };
const DOCKED_EVERY = 10 * 60_000;
const USAGE_EVERY = 60_000;
// A refresh that has not ended by then fails, so a lost answer cannot block every later one.
const REFRESH_LIMIT = 5 * 60_000;

// The statuses kept in localStorage. Earlier versions kept a single status as plain text.
function readPicked() {
  const raw = localStorage.getItem("status");
  if (!raw) return new Set();
  try {
    const list = JSON.parse(raw);
    if (Array.isArray(list)) return new Set(list);
  } catch {}
  return new Set([raw]);
}

const ago = (at) => {
  const m = Math.round((Date.now() - at) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

export default class JiraCards extends View {
  init(_props, cx) {
    this.docked = !props()?.overlay;
    this.picked = readPicked(); // the Jira statuses shown; empty shows all
    this.mineOnly = localStorage.getItem("mine") === "1"; // only tickets assigned to you now
    this.loading = false;
    this.error = null;
    this.usage = []; // Claude's usage limits per account, from claudeUsage()
    this.notes = new Map(); // ticket key -> its TextareaState, made the first time the note opens
    this.editing = null; // the ticket key whose note is open
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    if (!this.docked) {
      this.handle.focus();
      cx.timer.after(300, () => this.handle.focus());
    }
    if (checking()) return;
    this.refresh(cx);
    this.readUsage(cx);
    cx.timer.every(USAGE_EVERY, (cx) => { if (!this.docked || window()?.visible) this.readUsage(cx); });
    if (this.docked) cx.timer.every(DOCKED_EVERY, (cx) => { if (window()?.visible) this.refresh(cx); });
  }

  // The last answer, shared by the popup and the docked panel: a refresh in one redraws both.
  get data() { return shared(CACHE_KEY) ?? null; }

  refresh(cx) {
    // A refresh older than the limit was lost (its task too, not only its answer): start again.
    if (this.loading && Date.now() - this.loadingSince < REFRESH_LIMIT) return;
    this.loading = true;
    this.loadingSince = Date.now();
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        setShared(CACHE_KEY, await withTimeout(load(), REFRESH_LIMIT, (ms, fn) => cx.timer.after(ms, fn)));
      } catch (e) {
        this.error = String(e.message ?? e);
      }
      this.loading = false;
      cx.notify();
    });
  }

  readUsage(cx) {
    cx.spawn(async (cx) => {
      this.usage = await claudeUsage();
      cx.notify();
    });
  }

  close() { closeOverlay(props().overlay); }

  open(url) {
    if (url) exec("open", [url]).catch(() => null);
  }

  jiraUrl(key) {
    return this.data?.site ? `https://${this.data.site}/browse/${key}` : null;
  }

  key(e, cx) {
    const k = (e.key ?? "").toLowerCase();
    const mods = e.modifiers ?? {};
    if (mods.platform || mods.control || mods.alt) return;
    if (this.editing) return; // the keys go to the note
    if (k === "r") { this.refresh(cx); cx.stop_propagation(); }
  }

  // Adds the status to the filter, or takes it out. null clears the filter.
  toggleStatus(status, cx) {
    if (status === null) { this.picked.clear(); this.toggleMine(false); }
    else if (this.picked.has(status)) this.picked.delete(status);
    else this.picked.add(status);
    if (this.picked.size) localStorage.setItem("status", JSON.stringify([...this.picked]));
    else localStorage.removeItem("status");
    cx.notify();
  }

  // Shows only the tickets assigned to you now, or every ticket again.
  toggleMine(on) {
    this.mineOnly = on;
    if (on) localStorage.setItem("mine", "1");
    else localStorage.removeItem("mine");
  }

  // The Jira statuses of every ticket, with counts: work in progress first, then to do.
  statuses(roots) {
    const all = new Map();
    const walk = (list) => list.forEach((tk) => {
      const s = all.get(tk.status) ?? { status: tk.status, cat: tk.cat, n: 0 };
      s.n++;
      all.set(tk.status, s);
      walk(tk.children);
    });
    walk(roots);
    const order = { indeterminate: 0, new: 1, done: 2 };
    return [...all.values()].sort((a, b) => (order[a.cat] ?? 1) - (order[b.cat] ?? 1) || b.n - a.n);
  }

  countMine(list) {
    return list.reduce((n, tk) => n + (tk.mine === "now" ? 1 : 0) + this.countMine(tk.children), 0);
  }

  chip(t, id, label, n, on, color, onClick) {
    const c = color ?? t.muted;
    return h_flex().id(id).flex_none().gap(5).items_center().px(8).py(2).rounded(10).cursor_pointer()
      .border_1().border_color(on ? kit.alpha(c, "aa") : kit.hairline(t))
      .bg(on ? kit.alpha(c, "2e") : "#00000000")
      .hover((s) => s.bg(on ? kit.alpha(c, "3a") : kit.rowHover(t)))
      .on_click((_e, cx) => onClick(cx))
      .child(div().text_size(11.5).font_medium().text_color(on ? c : t.muted).child(label))
      .child(div().text_size(10.5).text_color(t.dim).child(String(n)));
  }

  filterBar(t, list, picked, mine) {
    const total = list.reduce((n, s) => n + s.n, 0);
    return h_flex().flex_none().flex_wrap().gap(6).items_center()
      .child(this.chip(t, "status-all", "All", total, !picked.size && !this.mineOnly, kit.hue(t, 1), (cx) => this.toggleStatus(null, cx)))
      .children(list.map((s, i) => this.chip(t, `status-${i}`, s.status || "?", s.n, picked.has(s.status),
        this.catColor(t, s.cat), (cx) => this.toggleStatus(s.status, cx))))
      .child(this.chip(t, "status-mine", "Assigned to me", mine, this.mineOnly, BRICK.done,
        (cx) => { this.toggleMine(!this.mineOnly); cx.notify(); }));
  }

  catColor(t, cat) {
    return { new: t.dim, indeterminate: JIRA_BLUE, done: t.ansi2 }[cat] ?? t.dim;
  }

  statusTag(t, tk) {
    return kit.tag(t, tk.status || "?", this.catColor(t, tk.cat));
  }

  bricks(t, tk) {
    return h_flex().flex_none().gap(3).items_center().children(steps(tk, tk.prs ?? tk.pr).map((s, i) =>
      div().id(`brick-${tk.key}-${s.id}`).flex_none().w(22).h(10).rounded(3)
        .bg(BRICK[s.state] ?? kit.tint(t, "26"))
        .when(s.state === "todo", (el) => el.border_1().border_color(kit.tint(t, "1a")))
        .tooltip(`${i + 1}. ${s.label}: ${STATE_TEXT[s.state]}\n${s.why}`)));
  }

  // A green "Me" tag for a ticket assigned to you now. Nothing for one that was yours before.
  mineTick(t, tk) {
    return div().id(`mine-${tk.key}`).flex_none().px(7).py(1).rounded(6)
      .bg(kit.alpha(BRICK.done, "2e")).border_1().border_color(kit.alpha(BRICK.done, "40"))
      .text_size(11).font_bold().text_color(BRICK.done).tooltip("Assigned to you").child("Me");
  }

  // The ticket key, as a link to the ticket in Jira.
  keyLink(t, tk) {
    return this.link(t, `jira-${tk.key}`, tk.key, this.jiraUrl(tk.key)).text_size(12).font_bold();
  }

  // "my-app #7336 ↗", with "(merged)", "(closed)", "(draft)" or "(parent's)".
  prLabel(p) {
    const notes = [p.state === "MERGED" ? "merged" : p.state === "CLOSED" ? "closed" : p.isDraft ? "draft" : null,
      p.viaParent ? "parent's" : null].filter(Boolean);
    return `${p.repo.split("/").pop()} #${p.number}${notes.length ? ` (${notes.join(", ")})` : ""} ↗`;
  }

  link(t, id, label, url, color) {
    return div().id(id).flex_none().cursor_pointer().text_size(11.5).font_medium()
      .text_color(color ?? JIRA_BLUE).hover((s) => s.underline())
      .tooltip(url ?? label).on_click(() => this.open(url)).child(label);
  }

  // Opens the ticket's note. Its text state is made once and kept, so it must not be made in render.
  editNote(key, cx) {
    let state = this.notes.get(key);
    if (!state) {
      state = TextareaState.new({ value: localStorage.getItem(`note:${key}`) ?? "", placeholder: "Your note" });
      state.set_auto_grow(2, 8);
      state.on("change", () => {
        const text = state.value();
        if (text.trim()) localStorage.setItem(`note:${key}`, text);
        else localStorage.removeItem(`note:${key}`);
      });
      state.on("blur", (_e, cx) => { if (this.editing === key) this.editing = null; cx.notify(); });
      this.notes.set(key, state);
    } else {
      // The other view (popup or docked panel) may have changed the note since.
      state.set_value(localStorage.getItem(`note:${key}`) ?? "");
    }
    this.editing = key;
    state.focus();
    cx.notify();
  }

  // The open note, the saved note, or a "+ note" link.
  note(t, tk) {
    if (this.editing === tk.key) {
      return Textarea.new(this.notes.get(tk.key)).w_full().p(8).rounded(6)
        .border_1().border_color(kit.alpha(JIRA_BLUE, "aa")).bg(t.background)
        .text_color(t.foreground).text_size(12);
    }
    const text = localStorage.getItem(`note:${tk.key}`);
    if (!text) {
      return div().id(`note-add-${tk.key}`).flex_none().cursor_pointer().text_size(11).text_color(t.dim)
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.editNote(tk.key, cx)).child("+ note");
    }
    return v_flex().id(`note-${tk.key}`).w_full().px(8).py(6).rounded(6).cursor_pointer()
      .bg(kit.tint(t, "07")).border_l_2().border_color(kit.alpha("#eab308", "aa"))
      .hover((s) => s.bg(kit.rowHover(t))).tooltip("Click to edit")
      .on_click((_e, cx) => this.editNote(tk.key, cx))
      .children(text.split("\n").map((line) => div().text_size(12).text_color(t.muted).child(line || " ")));
  }

  card(t, tk, depth) {
    const pr = tk.pr;
    // An epic has no delivery steps of its own: no bricks, no "No PR" and no step count.
    const epic = tk.type === "Epic";
    const done = steps(tk, tk.prs ?? pr).filter((s) => s.state === "done").length;
    const links = h_flex().flex_wrap().gap_x(14).gap_y(4).items_center()
      .children(pr
        ? (tk.prs ?? [pr]).map((p) => this.link(t, `pr-${tk.key}-${p.repo}-${p.number}`, this.prLabel(p), p.url,
          p.state === "OPEN" ? kit.hue(t, 1) : t.dim))
        : epic ? [] : [div().text_size(11.5).text_color(t.dim).child("No PR")])
      .when(tk.mine === "before", (el) => el.child(kit.tag(t, "previously yours")))
      .when(!epic, (el) => el.child(div().flex_1())
        .child(div().text_size(11).text_color(t.dim).child(`${done}/8`)));

    return v_flex().id(`card-${tk.key}`).flex_none().gap(8).p(12).rounded(10)
      .border_1().border_color(kit.hairline(t))
      .bg(depth ? kit.tint(t, "04") : kit.tint(t, "07"))
      .child(this.docked
        // Narrow: the key and status on one line, the summary under them.
        ? v_flex().gap(4).min_w(0)
          .child(h_flex().gap(8).items_center()
            .child(this.keyLink(t, tk))
            .child(div().flex_1().text_size(12).text_color(t.muted).child(`· ${tk.type}`))
            .when(tk.mine === "now", (el) => el.child(this.mineTick(t, tk)))
            .child(this.statusTag(t, tk)))
          .child(div().id(`sum-${tk.key}`).min_w(0).truncate().text_size(13).font_semibold().tooltip(tk.summary).child(tk.summary))
        : h_flex().gap(10).items_center().min_w(0)
          .child(this.keyLink(t, tk))
          .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().child(tk.summary))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(tk.type))
          .when(tk.mine === "now", (el) => el.child(this.mineTick(t, tk)))
          .child(this.statusTag(t, tk)))
      .when(!epic, (el) => el.child(this.bricks(t, tk)))
      .when(!epic || Boolean(pr) || tk.mine === "before", (el) => el.child(links))
      .child(this.note(t, tk))
      .when(tk.children.length > 0, (el) => el.child(
        v_flex().gap(8).pl(12).border_l_2().border_color(kit.alpha(kit.hue(t), "55"))
          .children(tk.children.map((c) => this.card(t, c, depth + 1)))));
  }

  legend(t) {
    const item = (color, text) => h_flex().flex_none().gap(5).items_center()
      .child(div().w(14).h(8).rounded(2).bg(color)).child(div().text_size(11).text_color(t.dim).child(text));
    return h_flex().flex_none().flex_wrap().gap_x(14).gap_y(4).items_center()
      .child(item(BRICK.done, "done"))
      .child(item(BRICK.fail, "failed"))
      .child(item(kit.tint(t, "26"), "not yet"))
      .when(!this.docked, (el) => el.child(div().text_size(11).text_color(t.dim).child("· hover a brick for the step and why")));
  }

  body(t) {
    const roots = this.data?.roots ?? [];
    if (!this.data) {
      return this.error
        ? kit.emptyState(t, { title: "Jira did not answer", body: this.error })
        : kit.emptyState(t, { title: "Reading Jira…", body: "The first load takes a minute or two." });
    }
    if (!roots.length) return kit.emptyState(t, { title: "No tickets", body: "Nothing open assigned to you in the last 30 days." });
    // A status no ticket has any more is left out of the filter.
    const list = this.statuses(roots);
    const picked = new Set(list.map((s) => s.status).filter((s) => this.picked.has(s)));
    const notes = [
      ...(this.error ? [`Refresh failed, showing the last answer: ${this.error}`] : []),
      ...(this.data.errors ?? []),
    ];
    return v_flex().flex_1().min_h(0).gap(10)
      .child(this.filterBar(t, list, picked, this.countMine(roots)))
      .child(this.legend(t))
      .children(notes.map((n) => div().text_size(11.5).text_color(t.blocked).child(n)))
      .child(v_flex().id("cards").flex_1().min_h(0).gap(10).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(byStatus(roots, picked, this.mineOnly).map((r) => this.card(t, r, 0))));
  }

  refreshButton(t) {
    return div().id("jira-cards-refresh").flex_none().cursor_pointer().px(6).rounded(5)
      .text_size(14).text_color(t.muted).hover((s) => s.bg(kit.rowHover(t)).text_color(t.foreground))
      .tooltip("Refresh").on_click((_e, cx) => this.refresh(cx)).child("↻");
  }

  // Green under 50%, yellow under 80%, red from 80%: as in the status line.
  usageColor(pct) {
    return pct >= 80 ? BRICK.fail : pct >= 50 ? "#eab308" : BRICK.done;
  }

  // "you@example.com  5h [bar] 44% resets in 2h 10m   Week [bar] 7% resets in 6d 4h",
  // one line per account, named by its email.
  usageBar(t) {
    const accounts = this.usage.length ? this.usage : [{ account: "", label: "Claude", saved: null }];
    return v_flex().flex_none().gap(4).py(8)
      .children(accounts.map(({ account, label, saved }) => this.usageLine(t, account, label, saved)));
  }

  usageLine(t, account, label, usage) {
    const list = windows(usage, Date.now() / 1000);
    const saved = usage?.at ? `Saved ${ago(usage.at * 1000)}` : "";
    const meter = (w) => h_flex().id(`usage-${account}-${w.id}`).flex_none().gap(6).items_center().tooltip(saved)
      .child(div().text_size(11).font_medium().text_color(t.muted).child(w.label))
      .child(div().flex_none().w(60).h(6).rounded(3).bg(kit.tint(t, "1a"))
        .child(div().h_full().w(Math.round(60 * Math.min(w.pct, 100) / 100)).rounded(3).bg(this.usageColor(w.pct))))
      .child(div().text_size(11).font_bold().text_color(this.usageColor(w.pct)).child(`${w.pct}%`))
      .child(div().text_size(11).text_color(t.dim).child(w.resets));
    return h_flex().flex_none().flex_wrap().gap_x(14).gap_y(4).items_center()
      .px(this.docked ? 12 : 16)
      .child(div().flex_none().text_size(11.5).font_bold().text_color(t.foreground)
        .child(label))
      .children(list.length ? list.map(meter)
        : [div().text_size(11).text_color(t.dim).child("No usage yet. See README: Claude usage.")]);
  }

  render() {
    const t = kit.skin(theme(), "jira-cards");
    const count = (list) => list.reduce((n, x) => n + 1 + count(x.children), 0);
    const status = this.loading ? "Refreshing…" : this.data ? `Updated ${ago(this.data.at)}` : "";
    if (this.docked) {
      return kit.shell(t, "jira-cards").size_full()
        .child(this.usageBar(t))
        .child(kit.divider(t))
        .child(kit.headerBar(t, 44, h_flex().px(12).gap(8).items_center()
          .child(div().flex_none().text_size(13).font_bold().text_color(t.foreground).child("Jira cards"))
          .child(kit.countPill(t, count(this.data?.roots ?? [])))
          .child(div().flex_1())
          .child(div().flex_none().text_size(11).text_color(t.dim).child(status))
          .child(this.refreshButton(t))))
        .child(kit.divider(t))
        .child(v_flex().flex_1().min_h(0).px(10).py(10).child(this.body(t)));
    }
    return kit.shell(t, "jira-cards").track_focus(this.handle).h(820) // the dialog height in mod.json
      .on_key_down((e, cx) => this.key(e, cx))
      .child(this.usageBar(t))
      .child(kit.divider(t))
      .child(kit.headerBar(t, 58, h_flex().px(16).gap(10).items_center()
        .child(kit.badgeIcon(t, "mods/workspace-chrome/layers.svg"))
        .child(div().flex_none().text_size(15).font_bold().text_color(t.foreground).child("Jira cards"))
        .child(kit.countPill(t, count(this.data?.roots ?? [])))
        .child(div().flex_1())
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(status))
        .child(this.refreshButton(t))
        .child(div().id("jira-cards-esc").flex_none().cursor_pointer().on_click(() => this.close()).child(kit.keyCap(t, "esc")))))
      .child(kit.divider(t))
      .child(v_flex().flex_1().min_h(0).px(16).py(12).child(this.body(t)))
      .child(kit.divider(t))
      .child(kit.footer(t, { left: [["r", "refresh"], ["esc", "close"]] }));
  }
}
