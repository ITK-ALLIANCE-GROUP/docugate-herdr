// Token savers for Docu tabs → Agent kit. What an installed skill saved this user, measured from Claude Code's
// own session logs (every project on this computer): output tokens per reply on each day after the install,
// against the same user's replies before it. No baseline, no number.
// Run: node savers.mjs [cache file]. Prints one JSON line. Reads only; sends nothing.
import { createReadStream, readdirSync, statSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { join, dirname, basename } from "node:path";

export const SKILLS = [{ id: "ponytail", plugin: "ponytail@ponytail" }];
// Below this a per-reply average swings with one long task; judgement, not a published threshold.
export const MIN_REPLIES = 200, MIN_DAYS = 5;

const day = (ts) => new Date(ts).toLocaleDateString("en-CA"); // YYYY-MM-DD, local

// One log's lines → { [day]: { replies, out } }. A reply is logged once per content block; count each message id once.
export async function sumLines(lines) {
  const days = {}, seen = new Set();
  for await (const line of lines) {
    if (!line.includes('"output_tokens"') || !line.includes('"assistant"')) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    const m = r.message, out = m?.usage?.output_tokens;
    if (r.type !== "assistant" || !r.timestamp || typeof out !== "number" || m.model === "<synthetic>") continue;
    if (m.id) { if (seen.has(m.id)) continue; seen.add(m.id); }
    const d = (days[day(r.timestamp)] ??= { replies: 0, out: 0 });
    d.replies++; d.out += out;
  }
  return days;
}

// Days → the measurement. The install day itself counts on neither side.
export function measure(days, installedAt) {
  const cut = day(installedAt), keys = Object.keys(days).sort();
  const side = (ks) => ({ days: ks.length, replies: ks.reduce((n, k) => n + days[k].replies, 0), out: ks.reduce((n, k) => n + days[k].out, 0) });
  const before = side(keys.filter((k) => k < cut)), after = side(keys.filter((k) => k > cut));
  const base = { installedAt, before: { days: before.days, replies: before.replies }, after: { days: after.days, replies: after.replies } };
  if (before.replies < MIN_REPLIES || before.days < MIN_DAYS) return { ...base, status: "no-baseline" };
  if (after.replies < MIN_REPLIES || after.days < MIN_DAYS) return { ...base, status: "waiting" };
  const perBefore = before.out / before.replies;
  const daily = keys.filter((k) => k > cut).map((k) => ({ day: k, saved: Math.round(perBefore * days[k].replies - days[k].out) }));
  return { ...base, status: "measured", perReply: { before: Math.round(perBefore), after: Math.round(after.out / after.replies) },
    total: daily.reduce((n, d) => n + d.saved, 0), daily: daily.slice(-30) };
}

function logFiles(dir, out = []) {
  let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) logFiles(p, out); else if (e.name.endsWith(".jsonl")) out.push(p);
  }
  return out;
}

const sumFile = (path) => sumLines(createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity }));

// Every log's days, from a cache of per-file sums keyed by size and mtime, so only new or grown logs are read.
export async function allDays(home = homedir(), cacheFile = null) {
  let cache = {}; try { cache = JSON.parse(readFileSync(cacheFile, "utf8")); } catch { /* first run */ }
  const next = {}, days = {};
  for (const f of logFiles(join(home, ".claude", "projects"))) {
    const s = statSync(f), key = `${s.size}:${s.mtimeMs}`;
    next[f] = cache[f]?.key === key ? cache[f] : { key, days: await sumFile(f) };
    for (const [k, v] of Object.entries(next[f].days)) { const d = (days[k] ??= { replies: 0, out: 0 }); d.replies += v.replies; d.out += v.out; }
  }
  if (cacheFile) { mkdirSync(dirname(cacheFile), { recursive: true }); writeFileSync(cacheFile, JSON.stringify(next)); }
  return days;
}

// When each skill was installed, from Claude Code's plugin list; the earliest install if it has several scopes.
export function installs(home = homedir()) {
  let list = {}; try { list = JSON.parse(readFileSync(join(home, ".claude", "plugins", "installed_plugins.json"), "utf8")).plugins ?? {}; } catch { /* none */ }
  return Object.fromEntries(SKILLS.map((s) => [s.id, (list[s.plugin] ?? []).map((i) => i.installedAt).filter(Boolean).sort()[0] ?? null]));
}

export async function main(cacheFile) {
  const at = installs(), any = Object.values(at).some(Boolean);
  const days = any ? await allDays(homedir(), cacheFile) : {};
  return { skills: Object.fromEntries(SKILLS.map((s) => [s.id, at[s.id] ? measure(days, at[s.id]) : { status: "not-installed" }])) };
}

if (process.argv[1] && import.meta.url.endsWith(basename(process.argv[1]))) {
  main(process.argv[2]).then((r) => console.log(JSON.stringify(r)), (e) => console.log(JSON.stringify({ error: String(e?.message ?? e) })));
}
