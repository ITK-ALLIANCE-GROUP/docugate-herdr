// node docuterm/pack/mods/docugate/activity.test.mjs
import assert from "node:assert/strict";
import { kindOf, testResult, readSession, logDir } from "./activity.mjs";

assert.equal(kindOf("Bash", { command: "npm test" }), "test");
assert.equal(kindOf("Bash", { command: "git commit -m x && git push" }), "ship");
assert.equal(kindOf("Bash", { command: "grep -n test main.js" }), "run");
assert.equal(kindOf("ToolSearch", {}), null);
assert.equal(kindOf("Bash", { command: "cat x", description: "Read Herdr docs" }), "look");
assert.equal(kindOf("Bash", { command: "npm i", description: "Install packages" }), "run");
assert.deepEqual(testResult("tests 12\n# pass 8\n4 failed", false), { ok: false, note: "4 of 12 failed" });
assert.deepEqual(testResult("12 passed", false), { ok: true, note: "12 passed" });
assert.match(logDir("C:\\Users\\me\\Doc Gate"), /C--Users-me-Doc-Gate$/);

const at = "2026-12-14T09:15:00Z";
const tool = (id, name, input) => ({ type: "assistant", timestamp: at, message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (id, content, is_error = false) => ({ type: "user", timestamp: at, message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });
const s = readSession([
  { type: "user", timestamp: at, message: { content: "Ship the pricing page" } },
  { type: "user", timestamp: at, message: { content: "<system-reminder>skip me</system-reminder>" } },
  tool("a", "Read", { file_path: "/r/src/a.ts" }), tool("b", "Grep", { pattern: "x", path: "/r/src" }),
  tool("c", "Edit", { file_path: "/r/src/a.ts", old_string: "x", new_string: "y\nz" }),
  tool("d", "Edit", { file_path: "/r/src/a.ts", old_string: "q", new_string: "w" }),
  tool("e", "Bash", { command: "npm test", description: "Run the tests" }), result("e", "4 failed\n8 passed"),
  tool("f", "Agent", { description: "Review the change" }),
  { type: "assistant", isSidechain: true, timestamp: at, message: { content: [{ type: "tool_use", id: "g", name: "Edit", input: { file_path: "/r/b.ts" } }] } },
  { type: "ai-title", aiTitle: "Pricing page" },
], "/r");
assert.equal(s.title, "Pricing page");
assert.deepEqual(s.steps.map((x) => x.kind), ["ask", "read", "edit", "test", "agent"]);
assert.equal(s.steps[1].files, 2);
assert.deepEqual([s.steps[2].file, s.steps[2].plus, s.steps[2].minus], ["src/a.ts", 3, 2]);
assert.deepEqual([s.steps[3].ok, s.steps[3].note], [false, "4 of 12 failed"]);
const { toolGroup, tally } = await import("./activity.mjs");
assert.deepEqual(toolGroup("mcp__claude-in-chrome__navigate"), ["Browser", "navigate"]);
assert.deepEqual(toolGroup("Bash", { command: "docugate actions run site-smoke --arg x" }), ["Saved actions", "site-smoke"]);
assert.deepEqual(toolGroup("Bash", { command: "git status" }), ["Terminal", "git"]);
assert.deepEqual(toolGroup("mcp__claude_ai_Google_Sheets__read"), ["Connectors", "Google Sheets"]);
assert.deepEqual(toolGroup("Skill", { skill: "ponytail" }), ["Skills", "ponytail"]);
assert.equal(toolGroup("TodoWrite"), null);
const g = tally([tool("x", "Bash", { command: "git log" }), tool("y", "Bash", { command: "git diff" }), tool("z", "Read", {})]);
assert.deepEqual([...g.get("Terminal")], [["git", 2]]);
console.log("activity ok");
{
  const { tally, whatOf } = await import("./activity.mjs");
  assert.equal(whatOf({ command: "git log", description: "Show history" }), "Show history");
  assert.equal(whatOf({ url: "https://x.dev" }), "https://x.dev");
  const g = tally([tool("a", "mcp__claude-in-chrome__navigate", { url: "https://x.dev" })]);
  assert.deepEqual(g.recent.get("Browser").map((c) => [c.name, c.what]), [["navigate", "https://x.dev"]]);
  console.log("recent calls ok");
}
assert.equal((await import("./activity.mjs")).whatOf({ actions: [{ name: "navigate", input: { url: "http://localhost:5191/pricing" } }, { name: "computer", input: { action: "screenshot" } }, { name: "computer", input: { action: "screenshot" } }] }), "open localhost:5191/pricing, screenshot");
console.log("browser batch ok");
