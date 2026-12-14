// Claude's usage limits for the strip above the cards: the 5-hour window and the weekly
// window. scripts/save-claude-usage.sh saves them from the Claude Code status line.
// Times are in seconds since 1970, as Claude Code gives them.

// The account a saved file belongs to: "" for claude-usage.json, "personal" for
// claude-usage-personal.json, null for any other file.
export function accountOf(file) {
  const m = /^claude-usage(?:-(.+))?\.json$/.exec(file);
  return m ? m[1] ?? "" : null;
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
