// Run: node --test mods/jira-cards/
import { test } from "node:test";
import assert from "node:assert/strict";
import { withTimeout } from "./timeout.js";

test("withTimeout gives the answer when it comes in time", async () => {
  assert.equal(await withTimeout(Promise.resolve(42), 1000), 42);
});

test("withTimeout passes on the error when the work fails in time", async () => {
  await assert.rejects(withTimeout(Promise.reject(new Error("boom")), 1000), /boom/);
});

test("withTimeout fails when the work never ends", async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 20), /timed out after/);
});
