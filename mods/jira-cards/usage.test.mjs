// Run: node --test mods/jira-cards/
import { test } from "node:test";
import assert from "node:assert/strict";
import { accountLabel, accountOf, left, windows } from "./usage.js";

const NOW = 1_800_000_000;

test("left shows hours and minutes, or days and hours", () => {
  assert.equal(left(NOW + 2 * 3600 + 10 * 60, NOW), "2h 10m");
  assert.equal(left(NOW + 3 * 86400 + 4 * 3600 + 59, NOW), "3d 4h");
  assert.equal(left(NOW - 60, NOW), "0h 0m");
});

test("windows gives the 5h window, then the week", () => {
  const saved = {
    at: NOW,
    five_hour: { used_percentage: 44.4, resets_at: NOW + 3600 },
    seven_day: { used_percentage: 7, resets_at: NOW + 2 * 86400 },
  };
  assert.deepEqual(windows(saved, NOW), [
    { id: "five_hour", label: "5h", pct: 44, resets: "resets in 1h 0m" },
    { id: "seven_day", label: "Week", pct: 7, resets: "resets in 2d 0h" },
  ]);
});

test("a window that reset after the save shows 0%", () => {
  const saved = { five_hour: { used_percentage: 90, resets_at: NOW - 1 } };
  assert.deepEqual(windows(saved, NOW), [{ id: "five_hour", label: "5h", pct: 0, resets: "new window" }]);
});

test("no file, or a window without numbers, gives nothing", () => {
  assert.deepEqual(windows(null, NOW), []);
  assert.deepEqual(windows({ five_hour: {}, seven_day: null }, NOW), []);
});

test("accountOf names the account of a saved file", () => {
  assert.equal(accountOf("claude-usage.json"), "");
  assert.equal(accountOf("claude-usage-personal.json"), "personal");
  assert.equal(accountOf("claude-usage-you@example.com.json"), "you@example.com");
  assert.equal(accountOf("claude-usage.json.AbC123"), null); // the script's temp file
  assert.equal(accountOf("other.json"), null);
});

test("accountLabel shows the email, and skips files saved without one", () => {
  assert.equal(accountLabel({ email: "you@example.com" }), "you@example.com");
  assert.equal(accountLabel({ email: null }), "Claude");
  assert.equal(accountLabel({ at: NOW }), null); // saved before the script saved emails
  assert.equal(accountLabel(null), null);
});
