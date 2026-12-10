// Run: node --test mods/session-agents/
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSession, transcriptPath, clip, digest, inBackground, userName, excerpt, fallback } from "./sessions.js";

const REPLY = '{"type":"assistant","message":{"content":[{"type":"text","text":"TEST_REPLY"}]}}';
const TURN_END = '{"type":"system","subtype":"turn_duration"}';
const PROMPT = '{"type":"user","message":{"content":"TEST_PROMPT"}}';
const META = '{"type":"user","isMeta":true,"message":{"content":"<system-reminder>TEST_NOTE</system-reminder>"}}';

test("parseSession keeps interactive sessions only", () => {
  assert.equal(parseSession('{"pid":1,"sessionId":"S","cwd":"/a","kind":"interactive"}').sessionId, "S");
  assert.equal(parseSession('{"pid":1,"sessionId":"S","cwd":"/a"}').sessionId, "S");
  assert.equal(parseSession('{"pid":1,"sessionId":"S","cwd":"/a","kind":"print"}'), null);
  assert.equal(parseSession("nope"), null);
  assert.equal(parseSession(null), null);
});

test("transcriptPath turns the cwd into a slug", () => {
  assert.equal(transcriptPath("/h", "/Users/x/my.proj", "S"), "/h/.claude/projects/-Users-x-my-proj/S.jsonl");
});

test("clip flattens whitespace and cuts long text", () => {
  assert.equal(clip("a\n  b", 10), "a b");
  assert.equal(clip("abcdef", 3), "abc…");
});

test("digest reads the title, prompt and recent steps from a cut tail", () => {
  const d = digest([
    "half a line",
    '{"type":"ai-title","aiTitle":"TEST_TITLE"}',
    '{"type":"last-prompt","lastPrompt":"TEST_PROMPT"}',
    '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"ls"}}]}}',
    REPLY,
  ].join("\n"));
  assert.equal(d.title, "TEST_TITLE");
  assert.equal(d.lastPrompt, "TEST_PROMPT");
  assert.deepEqual(d.recent, ['tool Bash: {"command":"ls"}', "assistant: TEST_REPLY"]);
});

test("digest sees where the turn ended", () => {
  assert.equal(digest([REPLY, TURN_END].join("\n")).turnEnded, true);
  assert.equal(digest(REPLY).turnEnded, false);
  assert.equal(digest([REPLY, TURN_END, META].join("\n")).turnEnded, true, "a hidden note keeps the end");
  assert.equal(digest([REPLY, TURN_END, PROMPT].join("\n")).turnEnded, false, "a new prompt clears it");
});

test("inBackground: the turn ended but a shell or subagent still runs", () => {
  assert.equal(inBackground({ status: "shell" }, true), true);
  assert.equal(inBackground({ status: "busy" }, true), true);
  assert.equal(inBackground({ status: "shell" }, false), false);
  assert.equal(inBackground({ status: "idle" }, true), false);
  assert.equal(inBackground(null, true), false);
});

test("userName keeps only a name the user gave", () => {
  assert.equal(userName({ name: "MINE", nameSource: "user" }), "MINE");
  assert.equal(userName({ name: "proj-e9", nameSource: "derived" }), null);
  assert.equal(userName({ nameSource: "user" }), null);
});

test("excerpt and fallback", () => {
  const d = digest(['{"type":"last-prompt","lastPrompt":"P"}', REPLY].join("\n"));
  assert.equal(excerpt(d), "Last user prompt: P\nassistant: TEST_REPLY");
  assert.equal(fallback(d), "assistant: TEST_REPLY");
  assert.equal(fallback(digest("")), "No activity yet.");
});
