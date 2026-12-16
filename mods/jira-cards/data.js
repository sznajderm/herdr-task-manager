// Reads what the cards show: tickets from Jira (acli), pull requests from GitHub (gh), and
// plan files and branches from the local repos.
//
// Two environment variables set where to look. Both are optional:
//   JIRA_CARDS_GH_ORG  the GitHub org (or user) to read your pull requests from.
//                      Unset, it reads your pull requests from every repo.
//   JIRA_CARDS_REPOS   folders that hold your cloned repos, split by ":", such as
//                      "~/Code/acme:~/Projects". Unset, it reads no local repos.
import { exec, home } from "herdr";
import { prsFor, nest } from "./stages.js";
import { accountLabel, accountOf } from "./usage.js";

// Tickets assigned to you now, or before, updated in this many days, and not done.
const DAYS = 30;
const OPEN = "statusCategory != Done";
// Your pull requests updated in this many days. Longer than DAYS: a ticket can still be
// open long after its PR was merged.
const PR_DAYS = 120;

// The value of an environment variable, or "" when it is not set.
async function env(name) {
  const r = await exec("printenv", [name], { timeout: 5000 }).catch(() => null);
  return r?.code === 0 ? r.stdout.trim() : "";
}

// Ticket keys at the start of a branch or a plan file: abc-123, WWW-9202-cms-app.
const KEY_PREFIX = /^([a-z][a-z0-9]*-\d+)(?=[-_/.]|$)/i;
const keyOf = (name) => name.match(KEY_PREFIX)?.[1].toUpperCase() ?? null;

async function acli(args, timeout = 60_000) {
  const r = await exec("acli", ["jira", ...args], { timeout });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || `acli exited with ${r.code}`);
  return JSON.parse(r.stdout || "null");
}

const search = (jql, fields = "key,summary,status,issuetype,labels") =>
  acli(["workitem", "search", "--jql", jql, "--fields", fields, "--limit", "200", "--json"]);

// acli's search cannot return the parent or attachments: a single read can.
const view = (key) => acli(["workitem", "view", key, "--fields",
  "summary,status,issuetype,labels,parent,attachment", "--json"], 30_000);

// Runs fn over items, at most n at a time. A failed item gives null.
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]).catch(() => null);
    }
  }));
  return out;
}

function ticketOf(it, mine) {
  const f = it.fields ?? {};
  return {
    key: it.key,
    summary: f.summary ?? "",
    status: f.status?.name ?? "",
    cat: f.status?.statusCategory?.key ?? "",
    type: f.issuetype?.name ?? "",
    labels: f.labels ?? [],
    parent: f.parent?.key ?? null,
    attachments: (f.attachment ?? []).map((a) => a.filename ?? ""),
    mine, // "now" or "before"
  };
}

export async function jiraSite() {
  const r = await exec("acli", ["jira", "auth", "status"], { timeout: 20_000 }).catch(() => null);
  return r?.stdout.match(/Site:\s*(\S+)/)?.[1] ?? null;
}

// Only tickets assigned to you, now or before. A ticket you reported and then handed on is
// left out: Jira assigns a new ticket to its reporter, so "assigned before" would catch it.
//
// A single read is slow (about 15 s), so only these tickets get one: a sub-task or a child
// of another of your tickets (for its parent), and a ticket with attachments (for the
// slideshow). Every other ticket comes from the search alone.
async function tickets() {
  const scope = `updated >= -${DAYS}d AND ${OPEN}`;
  const [now, before] = await Promise.all([
    search(`assignee = currentUser() AND ${scope} ORDER BY updated DESC`),
    search(`assignee WAS currentUser() AND (assignee != currentUser() OR assignee IS EMPTY)
      AND (reporter != currentUser() OR reporter IS EMPTY) AND ${scope} ORDER BY updated DESC`),
  ]);
  const mine = new Map(); // key -> "now" | "before"
  const found = new Map(); // key -> the search answer
  for (const it of now ?? []) { mine.set(it.key, "now"); found.set(it.key, it); }
  for (const it of before ?? []) if (!mine.has(it.key)) { mine.set(it.key, "before"); found.set(it.key, it); }
  if (!mine.size) return [];

  const keys = [...mine.keys()].join(",");
  const needRead = await search(`key in (${keys}) AND (attachments IS NOT EMPTY
    OR issuetype in subTaskIssueTypes() OR parent in (${keys}))`, "key,summary");
  const toRead = (needRead ?? []).map((it) => it.key);
  const answers = await pool(toRead, 8, view);
  const read = new Map(toRead.map((k, i) => [k, answers[i]]).filter(([, it]) => it));
  return [...found.entries()].map(([k, it]) => ticketOf({ ...(read.get(k) ?? it), key: k }, mine.get(k)));
}

// Your pull requests (in JIRA_CARDS_GH_ORG, if set), updated in the window, newest first (up to 300).
async function pullRequests() {
  const since = new Date(Date.now() - PR_DAYS * 86_400_000).toISOString().slice(0, 10);
  const query = `query($q:String!,$after:String){search(query:$q,type:ISSUE,first:100,after:$after){
    pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number title url state isDraft reviewDecision
    headRefName updatedAt repository{nameWithOwner} labels(first:30){nodes{name}}}}}}`;
  const prs = [];
  const org = await env("JIRA_CARDS_GH_ORG");
  const q = `${org ? `org:${org} ` : ""}is:pr author:@me updated:>=${since}`;
  let after = null;
  for (let page = 0; page < 3; page++) {
    const args = ["api", "graphql", "-F", `q=${q}`, "-f", `query=${query}`];
    if (after) args.push("-F", `after=${after}`);
    const r = await exec("gh", args, { timeout: 30_000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || `gh exited with ${r.code}`);
    const s = JSON.parse(r.stdout).data.search;
    prs.push(...s.nodes.filter((n) => n.number).map((n) => ({
      ...n, repo: n.repository?.nameWithOwner ?? "", labels: (n.labels?.nodes ?? []).map((l) => l.name),
    })));
    if (!s.pageInfo.hasNextPage) break;
    after = s.pageInfo.endCursor;
  }
  return prs;
}

async function sh(cmd, args, cwd) {
  try {
    const r = await exec(cmd, args, { cwd, timeout: 15_000 });
    return r.code === 0 ? r.stdout.trim() : null;
  } catch { return null; }
}

// Plan files and branches in the repos inside the JIRA_CARDS_REPOS folders, by ticket key:
// { plans: Map<key, path>, branches: Map<key, { name, ahead }> }.
async function localWork(keys) {
  const plans = new Map(), branches = new Map();
  const roots = (await env("JIRA_CARDS_REPOS")).split(":").filter(Boolean)
    .map((r) => r.replace(/^~(?=\/|$)/, home()));
  const repos = [];
  for (const root of roots) {
    for (const name of ((await sh("ls", ["-1", root])) ?? "").split("\n").filter(Boolean)) {
      repos.push({ name, dir: `${root}/${name}` });
    }
  }
  await pool(repos, 4, async ({ name, dir }) => {
    for (const file of ((await sh("ls", ["-1", `${dir}/.ai/plans`])) ?? "").split("\n")) {
      const k = keyOf(file);
      if (k && keys.has(k) && !plans.has(k)) plans.set(k, `${name}/.ai/plans/${file}`);
    }
    const refs = await sh("git", ["for-each-ref", "--format=%(refname:short)", "refs/heads"], dir);
    if (!refs) return;
    const base = (await sh("git", ["rev-parse", "--verify", "-q", "origin/main"], dir)) ? "origin/main" : "main";
    for (const branch of refs.split("\n")) {
      const k = keyOf(branch);
      if (!k || !keys.has(k)) continue;
      const ahead = Number((await sh("git", ["rev-list", "--count", `${base}..${branch}`], dir)) ?? 0);
      const seen = branches.get(k);
      if (!seen || ahead > seen.ahead) branches.set(k, { name: `${name}:${branch}`, ahead });
    }
  });
  return { plans, branches };
}

// Claude's usage limits as scripts/save-claude-usage.sh saved them: [{ account, label, saved }],
// one per account, by file name. Files without a label (accountLabel) are left out.
export async function claudeUsage() {
  const dir = `${home()}/.cache`;
  const files = ((await sh("ls", ["-1", dir])) ?? "").split("\n")
    .map((file) => ({ file, account: accountOf(file) }))
    .filter((f) => f.account !== null)
    .sort((a, b) => a.account.localeCompare(b.account));
  const list = await Promise.all(files.map(async ({ file, account }) => {
    try {
      const saved = JSON.parse(await sh("cat", [`${dir}/${file}`]));
      const label = accountLabel(saved);
      return label ? { account, label, saved } : null;
    } catch { return null; }
  }));
  return list.filter(Boolean);
}

// Everything the cards need: { at, site, roots, errors }. roots are nested tickets, each
// with its pr and local work. A source that fails adds to errors; Jira failing throws.
export async function load() {
  const errors = [];
  const [list, prs, site] = await Promise.all([
    tickets(),
    pullRequests().catch((e) => { errors.push(`GitHub: ${e.message ?? e}`); return []; }),
    jiraSite(),
  ]);
  const local = await localWork(new Set(list.map((t) => t.key)))
    .catch((e) => { errors.push(`Local repos: ${e.message ?? e}`); return { plans: new Map(), branches: new Map() }; });

  const byKey = new Map(list.map((t) => [t.key, t]));
  const own = new Map(list.map((t) => [t.key, prsFor(prs, t.key)]));
  const full = list.map((t) => {
    // A sub-task built on its parent's branch has no PR of its own: show the parent's.
    // pr is the first one, open first; the card links every one and the steps read them all.
    let all = own.get(t.key);
    if (!all.length && t.parent && byKey.has(t.parent)) all = own.get(t.parent).map((p) => ({ ...p, viaParent: true }));
    return { ...t, pr: all[0] ?? null, prs: all, plan: local.plans.get(t.key) ?? null, branch: local.branches.get(t.key) ?? null };
  });

  // Open work first, then not started, then done; Jira's order (newest update) inside each.
  const order = { indeterminate: 0, new: 1, done: 2 };
  full.sort((a, b) => (order[a.cat] ?? 1) - (order[b.cat] ?? 1));
  return { at: Date.now(), site, roots: nest(full), errors };
}
