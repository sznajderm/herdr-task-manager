// Run: node --test mods/jira-cards/
import { test } from "node:test";
import assert from "node:assert/strict";
import { steps, pickPr, prsFor, namesKey, nest, slideshowOf, byStatus } from "./stages.js";

const state = (list) => Object.fromEntries(list.map((s) => [s.id, s.state]));
const ticket = (more = {}) => ({ key: "ABC-12", labels: [], attachments: [], plan: null, ...more });

test("namesKey matches whole keys only", () => {
  assert.ok(namesKey("abc-12-fix-login", "ABC-12"));
  assert.ok(namesKey("[ABC-12] Fix", "ABC-12"));
  assert.ok(!namesKey("ABC-123 other", "ABC-12"));
  assert.ok(!namesKey("XABC-12", "ABC-12"));
});

test("the steps go in delivery order: deploy, testing and slideshow before the merge", () => {
  assert.deepEqual(steps(ticket(), null).map((s) => s.id),
    ["planned", "pr", "approved", "deployed", "tested", "slideshow", "merged"]);
});

test("a new ticket is all grey", () => {
  assert.deepEqual(Object.values(state(steps(ticket(), null))), Array(7).fill("todo"));
});

test("shaped label or plan file", () => {
  assert.equal(state(steps(ticket({ labels: ["shaped"] }), null)).planned, "done");
  assert.equal(state(steps(ticket({ plan: "my-app/.ai/plans/ABC-12.md" }), null)).planned, "done");
});

test("the dev or the staging label marks the PR deployed", () => {
  const pr = (labels) => ({ number: 1, state: "OPEN", labels });
  assert.equal(state(steps(ticket(), pr(["dev"]))).deployed, "done");
  assert.equal(state(steps(ticket(), pr(["staging"]))).deployed, "done");
  assert.equal(state(steps(ticket(), pr(["tested-automatically"]))).deployed, "todo");
  assert.equal(state(steps(ticket(), [pr(["dev"]), { ...pr(["staging"]), number: 2 }])).deployed, "done");
});

test("open PR with changes requested is red on approval", () => {
  const s = state(steps(ticket(), { number: 1, state: "OPEN", reviewDecision: "CHANGES_REQUESTED", labels: [] }));
  assert.equal(s.pr, "done");
  assert.equal(s.approved, "fail");
  assert.equal(s.merged, "todo");
});

test("merged, staged, tested and slideshow", () => {
  const s = state(steps(ticket({ attachments: ["abc-12-slideshow.gif"] }),
    { number: 1, state: "MERGED", reviewDecision: "APPROVED", labels: ["staging", "tested-automatically"] }));
  assert.deepEqual([s.pr, s.approved, s.merged, s.deployed, s.tested, s.slideshow], Array(6).fill("done"));
});

test("PR steps are done only when every PR is; a closed PR is left out", () => {
  const merged = { number: 1, state: "MERGED", reviewDecision: "APPROVED", labels: ["staging", "tested-automatically"] };
  const open = { number: 2, state: "OPEN", reviewDecision: "APPROVED", labels: ["staging"] };
  const closed = { number: 3, state: "CLOSED", labels: [] };
  const s = state(steps(ticket(), [open, merged, closed]));
  assert.deepEqual([s.pr, s.approved, s.deployed, s.tested, s.merged], ["done", "done", "done", "todo", "todo"]);
  assert.equal(state(steps(ticket(), [merged, closed])).merged, "done");
  assert.equal(state(steps(ticket(), [merged, { ...open, reviewDecision: "CHANGES_REQUESTED" }])).approved, "fail");
  assert.equal(state(steps(ticket(), [closed, { ...closed, number: 4 }])).merged, "fail");
});

test("closed unmerged PR is red", () => {
  const s = state(steps(ticket(), { number: 1, state: "CLOSED", labels: [] }));
  assert.equal(s.pr, "fail");
  assert.equal(s.merged, "fail");
});

test("pickPr prefers open, then merged, then newest", () => {
  const prs = [
    { number: 1, state: "CLOSED", headRefName: "ABC-12-a", title: "", updatedAt: "2026-12-01" },
    { number: 2, state: "MERGED", headRefName: "x", title: "ABC-12 fix", updatedAt: "2026-11-01" },
    { number: 3, state: "MERGED", headRefName: "abc-12-b", title: "", updatedAt: "2026-11-20" },
    { number: 4, state: "OPEN", headRefName: "ABC-123", title: "", updatedAt: "2026-12-02" },
  ];
  assert.equal(pickPr(prs, "ABC-12").number, 3);
  assert.equal(pickPr(prs, "ABC-9"), null);
  assert.deepEqual(prsFor(prs, "ABC-12").map((p) => p.number), [3, 2, 1]);
});

test("slideshowOf finds slideshow anywhere in the name", () => {
  assert.equal(slideshowOf(["x.png", "abc-2718-invitation-expiry-slideshow.pdf"]), "abc-2718-invitation-expiry-slideshow.pdf");
  assert.equal(slideshowOf(["Slideshow.gif"]), "Slideshow.gif");
  assert.equal(slideshowOf(["abc-12-tests.md"]), null);
});

test("nest puts children under parents in the list", () => {
  const roots = nest([{ key: "A-1" }, { key: "A-2", parent: "A-1" }, { key: "A-3", parent: "EPIC-1" }]);
  assert.deepEqual(roots.map((r) => r.key), ["A-1", "A-3"]);
  assert.deepEqual(roots[0].children.map((c) => c.key), ["A-2"]);
});

test("byStatus keeps tickets in any picked status and their parents", () => {
  const roots = nest([
    { key: "A-1", status: "To Do" },
    { key: "A-2", status: "In Review", parent: "A-1" },
    { key: "A-3", status: "In Progress" },
    { key: "A-4", status: "Blocked" },
  ]);
  const keys = (list) => list.map((r) => `${r.key}[${r.children.map((c) => c.key)}]`);
  assert.deepEqual(keys(byStatus(roots, new Set())), ["A-1[A-2]", "A-3[]", "A-4[]"]);
  assert.deepEqual(keys(byStatus(roots, new Set(["In Review", "In Progress"]))), ["A-1[A-2]", "A-3[]"]);
  assert.deepEqual(keys(byStatus(roots, new Set(["To Do"]))), ["A-1[]"]);
});

test("byStatus with mineOnly keeps tickets assigned to you now and their parents", () => {
  const roots = nest([
    { key: "A-1", status: "To Do", mine: "before" },
    { key: "A-2", status: "In Review", mine: "now", parent: "A-1" },
    { key: "A-3", status: "In Progress", mine: "now" },
    { key: "A-4", status: "In Progress", mine: "before" },
  ]);
  const keys = (list) => list.map((r) => `${r.key}[${r.children.map((c) => c.key)}]`);
  assert.deepEqual(keys(byStatus(roots, new Set(), true)), ["A-1[A-2]", "A-3[]"]);
  assert.deepEqual(keys(byStatus(roots, new Set(["In Progress"]), true)), ["A-3[]"]);
});
