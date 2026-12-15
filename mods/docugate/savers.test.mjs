// node docuterm/pack/mods/docugate/savers.test.mjs
import assert from "node:assert/strict";
import { sumLines, measure, MIN_REPLIES } from "./savers.mjs";

const reply = (id, ts, out) => JSON.stringify({ type: "assistant", timestamp: ts, message: { id, model: "m", usage: { output_tokens: out } } });
// The same message logged twice (two content blocks) counts once; synthetic and user lines don't count.
const days = await sumLines([reply("a", "2026-11-01T10:00:00Z", 100), reply("a", "2026-11-01T10:00:00Z", 100), reply("b", "2026-11-01T11:00:00Z", 50),
  JSON.stringify({ type: "assistant", timestamp: "2026-11-01T12:00:00Z", message: { id: "c", model: "<synthetic>", usage: { output_tokens: 9 } } }),
  JSON.stringify({ type: "user", timestamp: "2026-11-01T12:00:00Z", message: { content: "output_tokens" } }), "not json"]);
assert.deepEqual(Object.values(days), [{ replies: 2, out: 150 }]);

// Ten days before at 100 tokens a reply, ten after at 60: each after-day saves 40 per reply.
const span = (from, n, per) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`2026-11-${String(from + i).padStart(2, "0")}`, { replies: 50, out: 50 * per }]));
const m = measure({ ...span(1, 10, 100), "2026-11-11": { replies: 9, out: 1 }, ...span(12, 10, 60) }, "2026-11-11T12:00:00");
assert.equal(m.status, "measured");
assert.deepEqual(m.perReply, { before: 100, after: 60 });
assert.equal(m.daily.length, 10);
assert.equal(m.daily[0].saved, 2000);
assert.equal(m.total, 20000);
// A day that used more than before shows as a negative saving, not hidden.
assert.equal(measure({ ...span(1, 10, 100), ...span(12, 9, 60), "2026-11-21": { replies: 50, out: 6000 } }, "2026-11-11T12:00:00").daily.at(-1).saved, -1000);

// No logs from before the install: no number at all.
const none = measure(span(12, 10, 60), "2026-11-11T12:00:00");
assert.equal(none.status, "no-baseline");
assert.equal(none.total, undefined);
// A baseline but too little since: waiting.
assert.equal(measure({ ...span(1, 10, 100), ...span(12, 2, 60) }, "2026-11-11T12:00:00").status, "waiting");
assert.ok(MIN_REPLIES > 0);
console.log("savers ok");
