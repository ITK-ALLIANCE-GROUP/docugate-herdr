// node alarms.test.mjs: the .env helpers, and `add` end to end against a fake API in a scratch folder.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "alarm-"));
mkdirSync(join(home, ".docugate")); writeFileSync(join(home, ".docugate", "credentials.json"), JSON.stringify({ token: "dg_cli_test" }));
const calls = [];
const server = createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
    calls.push([req.method, req.url, req.headers.authorization]);
    res.setHeader("Content-Type", "application/json");
    if (req.method === "POST") return res.end(JSON.stringify({ key: "dgp_aaaaaaaaaaaaaaaaaaaaaaaa_KEYVALUE", alarm: { id: "a1", hint: "LUE", name: JSON.parse(body).name } }));
    res.end("{}");
  });
});
await new Promise((r) => server.listen(0, r));
process.env.DOCUGATE_HOME = join(home, ".docugate");
process.env.DOCUGATE_URL = `http://127.0.0.1:${server.address().port}`;
const { appendLine, hasName, valueOf, main, login } = await import("./alarms.mjs");

assert.equal(appendLine("A=1\r\nB=2", "C", "x"), "A=1\r\nB=2\r\nC=x\r\n");
assert.equal(appendLine("A=1\n", "C", "x"), "A=1\nC=x\n");
assert.equal(appendLine("", "C", "x"), "C=x\n");
assert.ok(hasName("export STRIPE_KEY = 1\n", "STRIPE_KEY"));
assert.ok(!hasName("STRIPE_KEY_2=1\n", "STRIPE_KEY"));
assert.equal(valueOf('A="q"\n', "A"), "q");

const repo = join(home, "repo"); mkdirSync(repo);
writeFileSync(join(repo, ".env"), "REAL=1\r\n");
const out = await main(["add", repo, ".env", "STRIPE_KEY"]);
assert.equal(out.ok, true);
assert.ok(!JSON.stringify(out).includes("KEYVALUE"), "the key is never printed");
assert.equal(readFileSync(join(repo, ".env"), "utf8"), "REAL=1\r\nSTRIPE_KEY=dgp_aaaaaaaaaaaaaaaaaaaaaaaa_KEYVALUE\r\n");
assert.deepEqual(await main(["add", repo, ".env", "STRIPE_KEY"]), { error: "name_taken" });
assert.deepEqual(await main(["add", repo, ".env", "lower"]), { error: "invalid_name" });
await assert.rejects(main(["add", repo, "../x/.env", "A_KEY"]), /not_env_file/);
await assert.rejects(main(["add", repo, "config.json", "A_KEY"]), /not_env_file/);
await main(["test", repo, ".env", "STRIPE_KEY"]);
assert.deepEqual(calls.at(-1), ["GET", "/api/projects/self", "Bearer dgp_aaaaaaaaaaaaaaaaaaaaaaaa_KEYVALUE"]);
assert.equal(calls.filter(([m]) => m === "POST")[0][2], "Bearer dg_cli_test");
// Sign-in: the browser comes back to the local callback with the state it was given; anything else is refused.
{
  const { rmSync } = await import("node:fs");
  rmSync(join(home, ".docugate", "credentials.json"));
  assert.deepEqual(await main(["status"]), { signedIn: false });
  const back = (bad) => (url) => {
    const u = new URL(url), port = u.searchParams.get("port"), state = bad ? "wrong" : u.searchParams.get("state");
    fetch(`http://127.0.0.1:${port}/callback?state=${state}&token=dg_cli_new`, { redirect: "manual" }).catch(() => {});
  };
  assert.deepEqual(await login({ open: back(true), timeoutMs: 1500 }), { error: "timed_out" });
  assert.deepEqual(await main(["status"]), { signedIn: false });
  assert.deepEqual(await login({ open: back(false) }), { ok: true });
  assert.equal(JSON.parse(readFileSync(join(home, ".docugate", "credentials.json"), "utf8")).token, "dg_cli_new");
}
server.close();
console.log("alarms ok");
