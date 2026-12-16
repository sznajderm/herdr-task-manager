// Claude's usage limits for the strip above the cards: the 5-hour window and the weekly
// window. scripts/save-claude-usage.sh saves them from the Claude Code status line.
// Times are in seconds since 1970, as Claude Code gives them.

// The account a saved file belongs to: "" for claude-usage.json, "you@example.com" for
// claude-usage-you@example.com.json, null for any other file.
export function accountOf(file) {
  const m = /^claude-usage(?:-(.+))?\.json$/.exec(file);
  return m ? m[1] ?? "" : null;
}

// The name the strip shows for an account: its email, or "Claude" when the save had
// none. null for a file from before the script saved emails: the panel skips it, because
// two such files can belong to one account.
export function accountLabel(saved) {
  if (!saved || !("email" in saved)) return null;
  return saved.email || "Claude";
}

// "2h 10m", or "3d 4h" when a day or more is left.
export function left(resetsAt, now) {
  const s = Math.max(0, resetsAt - now);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : `${h}h ${m}m`;
}

// [{ id, label, pct, resets }] from the saved file. A window that reset after the save
// shows 0%: its new reset time comes with the next save.
export function windows(saved, now) {
  return [["five_hour", "5h"], ["seven_day", "Week"]].flatMap(([id, label]) => {
    const w = saved?.[id];
    if (typeof w?.used_percentage !== "number" || typeof w?.resets_at !== "number") return [];
    if (w.resets_at <= now) return [{ id, label, pct: 0, resets: "new window" }];
    return [{ id, label, pct: Math.round(w.used_percentage), resets: `resets in ${left(w.resets_at, now)}` }];
  });
}
