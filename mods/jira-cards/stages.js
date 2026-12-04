// The delivery steps of a ticket, as bricks on its card. Pure functions: no Herdr imports,
// so `node --test` can run stages.test.mjs against them.
//
// Each step is "done" (green), "fail" (red) or "todo" (grey), with a reason for the tooltip.
// The signals:
//   Planned (shaped)        the Jira label `shaped`, or a plan file .ai/plans/<KEY>*.md in a repo
//   Implementation started  a pull request, or a local branch named <KEY>... with commits
//   PR created              a pull request whose branch or title names the key (red: all closed unmerged)
//   PR approved             every PR approved or merged (red: changes requested on one)
//   Deployed to staging     every PR has the `staging` label (/deploy-to-staging adds it)
//   Tested on staging       every PR has the `tested-automatically` label
//   PR merged               every PR is merged (red: all closed unmerged)
// "Every PR" leaves out PRs closed unmerged, unless all of them were.
//   Slideshow attached      a Jira attachment with "slideshow" in its name

export const STEPS = [
  { id: "planned", label: "Planned (shaped)" },
  { id: "implemented", label: "Implementation started" },
  { id: "pr", label: "PR created" },
  { id: "approved", label: "PR approved" },
  { id: "staging", label: "Deployed to staging" },
  { id: "tested", label: "Tested on staging by Claude" },
  { id: "merged", label: "PR merged" },
  { id: "slideshow", label: "Slideshow attached to Jira" },
];

export const SHAPED_LABEL = "shaped";
export const STAGING_LABEL = "staging";
export const TESTED_LABEL = "tested-automatically";

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Whether text names the key as a whole key: ABC-12 matches "abc-12-fix" and "[ABC-12] Fix",
// not "ABC-123".
export function namesKey(text, key) {
  return new RegExp(`(^|[^A-Za-z0-9])${esc(key)}(?![0-9])`, "i").test(text ?? "");
}

// Every PR that names the ticket's key in its branch or title: open first, then merged,
// then closed; newest first.
export function prsFor(prs, key) {
  const rank = { OPEN: 0, MERGED: 1, CLOSED: 2 };
  return prs
    .filter((p) => namesKey(p.headRefName, key) || namesKey(p.title, key))
    .sort((a, b) => (rank[a.state] ?? 3) - (rank[b.state] ?? 3) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

// The PR that stands for a ticket in its steps: the first of prsFor.
export function pickPr(prs, key) {
  return prsFor(prs, key)[0] ?? null;
}

// The slideshow attachment's file name, or null.
export function slideshowOf(attachments) {
  return attachments.find((name) => /slideshow/i.test(name)) ?? null;
}

// ticket: { key, labels, attachments, plan, branch: { name, ahead } | null }
// prs: every PR of the ticket, or one PR, or null. A PR:
//   { number, state, isDraft, reviewDecision, labels, viaParent }
// The PR steps read every PR that was not closed unmerged: a step is done only when it is
// done for each of them. Closed PRs count only when every PR was closed.
// Returns STEPS with { state, why } added.
export function steps(ticket, prs) {
  const list = Array.isArray(prs) ? prs : prs ? [prs] : [];
  const live = list.filter((p) => p.state !== "CLOSED");
  const labels = ticket.labels ?? [];
  const name = (p) => `PR #${p.number}${p.viaParent ? ` (the parent ticket's)` : ""}`;
  const names = (ps) => ps.map(name).join(", ");
  const allClosed = list.length > 0 && !live.length;
  const closedWhy = `${names(list)} ${list.length === 1 ? "was" : "were"} closed without merging`;
  // done when every live PR passes; the why names the PRs that do not.
  const every = (test, doneWhy, notWhy) => {
    if (allClosed) return ["fail", closedWhy];
    if (!live.length) return ["todo", "No PR yet"];
    const not = live.filter((p) => !test(p));
    return not.length ? ["todo", `${names(not)} ${notWhy}`] : ["done", `${names(live)} ${doneWhy}`];
  };
  const out = {};

  out.planned = labels.includes(SHAPED_LABEL) ? ["done", `Jira label "${SHAPED_LABEL}"`]
    : ticket.plan ? ["done", `Plan file ${ticket.plan}`]
    : ["todo", `No "${SHAPED_LABEL}" label and no .ai/plans/${ticket.key}*.md`];

  out.implemented = live.length ? ["done", `${names(live)} ${live.length === 1 ? "exists" : "exist"}`]
    : ticket.branch?.ahead > 0 ? ["done", `Branch ${ticket.branch.name}: ${ticket.branch.ahead} commit${ticket.branch.ahead === 1 ? "" : "s"}`]
    : ["todo", ticket.branch ? `Branch ${ticket.branch.name} has no commits yet` : "No branch or PR names this ticket"];

  out.pr = allClosed ? ["fail", closedWhy]
    : !live.length ? ["todo", "No PR names this ticket in its branch or title"]
    : ["done", live.map((p) => `${name(p)}${p.isDraft ? " (draft)" : ""}`).join(", ")];

  const changes = live.filter((p) => p.reviewDecision === "CHANGES_REQUESTED");
  out.approved = changes.length ? ["fail", `${names(changes)}: changes requested`]
    : every((p) => p.reviewDecision === "APPROVED" || p.state === "MERGED", "approved or merged", "waiting for review");

  out.staging = every((p) => (p.labels ?? []).includes(STAGING_LABEL),
    `labelled "${STAGING_LABEL}"`, `without the "${STAGING_LABEL}" label`);

  out.tested = every((p) => (p.labels ?? []).includes(TESTED_LABEL),
    `labelled "${TESTED_LABEL}"`, `without the "${TESTED_LABEL}" label`);

  out.merged = every((p) => p.state === "MERGED", "merged", "not merged yet");

  const slide = slideshowOf(ticket.attachments ?? []);
  out.slideshow = slide ? ["done", `Attachment ${slide}`] : ["todo", `No Jira attachment with "slideshow" in its name`];

  return STEPS.map((s) => ({ ...s, state: out[s.id][0], why: out[s.id][1] }));
}

// Nests tickets by their parent. A ticket whose parent is not in the list is a root.
// Roots and children keep the order given.
export function nest(tickets) {
  const byKey = new Map(tickets.map((t) => [t.key, { ...t, children: [] }]));
  const roots = [];
  for (const t of byKey.values()) {
    const parent = t.parent && t.parent !== t.key ? byKey.get(t.parent) : null;
    (parent ? parent.children : roots).push(t);
  }
  return roots;
}

// The tree with only the tickets whose status is in the set, and the tickets that hold
// them. An empty set keeps every status. mineOnly keeps only tickets assigned to you now.
export function byStatus(roots, statuses, mineOnly = false) {
  if (!statuses.size && !mineOnly) return roots;
  const match = (tk) => (!statuses.size || statuses.has(tk.status)) && (!mineOnly || tk.mine === "now");
  const keep = (list) => list
    .map((tk) => ({ ...tk, children: keep(tk.children) }))
    .filter((tk) => match(tk) || tk.children.length);
  return keep(roots);
}
