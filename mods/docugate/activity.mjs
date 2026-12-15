// Agent activity for Docu tabs → Memory. Reads Claude Code's session logs for a project and prints
// each recent session as a task: what the agent did, step by step, by kind of action.
// Run: node activity.mjs <project root>. Prints one JSON line: { tasks: [...] }. Reads only; sends nothing.
import { createReadStream, readdirSync, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { join, relative, basename, isAbsolute } from "node:path";

const READS = ["Read", "Grep", "Glob", "LS"];
const EDITS = ["Edit", "Write", "MultiEdit", "NotebookEdit"];
const TEST = /\b(test|tests|vitest|jest|pytest|mocha|smoke|tsc|typecheck)\b/i;
// A command that only looks around (by its description): part of exploring, not of the work.
const LOOK = /^(read|find|check|show|list|inspect|look|search|survey|scan|see|compare|count|view|print|get|locate|explore|verify)\b/i;
const MAX_STEPS = 120;

// The kind of action a tool call is; null for tools that aren't the work itself (search for tools, web, MCP).
export function kindOf(name, input = {}) {
  if (READS.includes(name)) return "read";
  if (EDITS.includes(name)) return "edit";
  if (name === "Agent" || name === "Task") return "agent";
  if (name === "Bash" || name === "PowerShell") {
    const c = input.command ?? "";
    if (/\bgit\s+(commit|push)\b|\bgh\s+pr\s+create\b/.test(c)) return "ship";
    if (TEST.test(c) && !/\b(grep|cat|sed|ls)\b/.test(c.split(/[|;&]/)[0])) return "test";
    return LOOK.test(input.description ?? "") ? "look" : "run";
  }
  return null;
}

const lines = (s) => (s ? String(s).split("\n").length : 0);
const short = (s, n = 90) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const textOf = (c) => typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => b.text ?? "").join("\n") : "";

// A test run's result from its output: "12 passed", "4 failed", else the tool's error flag.
export function testResult(out, isError) {
  const failed = out.match(/(\d+)\s+(failed|failing)/i), passed = out.match(/(\d+)\s+(passed|passing)/i) ?? out.match(/# pass\s+(\d+)/);
  const f = failed ? Number(failed[1]) : 0, p = passed ? Number(passed[1]) : null;
  const ok = !isError && f === 0;
  return { ok, note: f ? (p !== null ? `${f} of ${f + p} failed` : `${f} failed`) : p !== null ? `${p} passed` : ok ? "passed" : "failed" };
}

// One session's records (parsed log lines) → { title, start, end, steps }.
export function readSession(records, root) {
  let title = null, firstAsk = null, start = null, end = null;
  const steps = [], byId = new Map();
  const file = (p) => { if (!p) return ""; const r = isAbsolute(p) && root ? relative(root, p) : p; return (r.startsWith("..") ? basename(p) : r).replace(/\\/g, "/"); };
  const add = (s) => {
    const last = steps[steps.length - 1];
    // Reads in a row are one step; edits in a row to one file are one step.
    if (last && s.kind === "read" && last.kind === "read") { last.files.add(s.file); last.at = s.at; return last; }
    if (last && s.kind === "edit" && last.kind === "edit" && last.file === s.file) { last.plus += s.plus; last.minus += s.minus; last.at = s.at; return last; }
    if (s.kind === "read") s.files = new Set([s.file]);
    steps.push(s); return s;
  };
  for (const r of records) {
    if (r.type === "ai-title" && r.aiTitle) title = r.aiTitle;
    if (r.type !== "user" && r.type !== "assistant") continue;
    if (r.isSidechain) continue; // a sub-agent's own steps; its parent's Agent step stands for them
    const at = r.timestamp ?? null;
    if (at) { start ??= at; end = at; }
    const content = r.message?.content;
    if (r.type === "user") {
      if (typeof content === "string" || (Array.isArray(content) && content.every((b) => b.type === "text"))) {
        const text = textOf(content).trim();
        // Skip what the harness injects (command output, reminders, hook text).
        if (!text || text.startsWith("<") || r.isMeta) continue;
        firstAsk ??= text;
        add({ kind: "ask", text: short(text, 160), at });
        continue;
      }
      for (const b of Array.isArray(content) ? content : []) {
        const s = b.type === "tool_result" && byId.get(b.tool_use_id);
        if (!s) continue;
        if (s.kind === "test") Object.assign(s, testResult(textOf(b.content), !!b.is_error));
        else if (b.is_error) s.ok = false;
      }
      continue;
    }
    for (const b of Array.isArray(content) ? content : []) {
      if (b.type !== "tool_use") continue;
      const i = b.input ?? {}, kind = kindOf(b.name, i);
      if (!kind) continue;
      let s;
      if (kind === "read") s = add({ kind, file: file(i.file_path ?? i.path ?? i.pattern ?? ""), at });
      else if (kind === "edit") s = add({ kind, file: file(i.file_path ?? i.notebook_path), plus: lines(i.new_string ?? i.content ?? i.new_source), minus: lines(i.old_string), at });
      else s = add({ kind, text: short(i.description || i.command || i.prompt), at });
      byId.set(b.id, s);
    }
  }
  return {
    title: title ?? short(firstAsk ?? "Untitled session", 70), start, end,
    steps: steps.slice(-MAX_STEPS).map((s) => s.files ? { ...s, files: [...s.files].filter(Boolean).length } : s),
    hidden: Math.max(0, steps.length - MAX_STEPS),
  };
}

// How the agent works: every tool call sorted into the means it used, with the most-used names in each.
export function toolGroup(name, input = {}) {
  if (/chrome|browser/i.test(name)) return ["Browser", name.replace(/^mcp__[^_]+(_[^_]+)*?__/, "").replace(/^mcp__.*__/, "")];
  if (name === "Bash" || name === "PowerShell") {
    const saved = (input.command ?? "").match(/docugate actions run\s+([\w-]+)/);
    // The program that does the work: past a leading `cd x &&` and `VAR=value`.
    const cmd = (input.command ?? "").replace(/^\s*(cd\s+("[^"]*"|\S+)\s*(&&|;)\s*)+/, "").replace(/^\s*(\w+=\S*\s+)+/, "").trim();
    const prog = cmd.split(/\s+/)[0]?.replace(/^.*[\\/]/, "").replace(/[^\w.-]/g, "");
    return saved ? ["Saved actions", saved[1]] : ["Terminal", prog || name];
  }
  if (READS.includes(name) || EDITS.includes(name)) return ["Files", name];
  if (name === "WebSearch" || name === "WebFetch") return ["Web", name === "WebSearch" ? "search" : "read a page"];
  if (name === "Agent" || name === "Task") return ["Sub-agents", input.subagent_type || "general"];
  if (name === "Skill") return ["Skills", input.skill || "skill"];
  const mcp = name.match(/^mcp__(.+?)__(.+)$/);
  if (mcp) return ["Connectors", mcp[1].replace(/^claude_ai_|^plugin_[^_]+_/, "").replace(/_/g, " ")];
  return null; // bookkeeping tools (todos, tool search, questions)
}

// What one call did, in a line: its own description, else the command, page, file or question it was given.
export function whatOf(input = {}) {
  const i = input;
  return short(i.description || i.url || i.query || i.command || i.file_path || i.pattern || i.skill || i.prompt
    // A browser batch: the pages it opened and the steps it took, e.g. "open localhost:5191/pricing, screenshot".
    || (Array.isArray(i.actions) ? i.actions.map((a) => a.input?.url ? `open ${a.input.url.replace(/^https?:\/\//, "")}` : (a.input?.action ?? a.name ?? "").replace(/^javascript_exec$/, "run script"))
      .filter((x, k, all) => x && x !== all[k - 1]).join(", ") : "") || i.text || "", 110);
}

// Counts by group and name, and each group's recent calls (what was done, when).
export function tally(records, keep = 12) {
  const groups = new Map(), recent = new Map();
  for (const r of records) {
    if (r.type !== "assistant") continue;
    for (const b of Array.isArray(r.message?.content) ? r.message.content : []) {
      const g = b.type === "tool_use" && toolGroup(b.name, b.input);
      if (!g) continue;
      const items = groups.get(g[0]) ?? groups.set(g[0], new Map()).get(g[0]);
      items.set(g[1], (items.get(g[1]) ?? 0) + 1);
      const list = recent.get(g[0]) ?? recent.set(g[0], []).get(g[0]);
      list.push({ name: g[1], what: whatOf(b.input), at: r.timestamp ?? null });
      if (list.length > keep) list.shift();
    }
  }
  groups.recent = recent;
  return groups;
}

// Claude Code keeps a project's logs in ~/.claude/projects/<root with every other character as "-">.
export const logDir = (root) => join(homedir(), ".claude", "projects", root.replace(/[^a-zA-Z0-9]/g, "-"));

async function readLog(path) {
  const records = [];
  for await (const line of createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity })) {
    // Only the records the timeline uses; the rest (request blobs) are large and skipped unparsed.
    if (!/"type":\s?"(user|assistant|ai-title)"/.test(line)) continue;
    try { records.push(JSON.parse(line)); } catch { /* a line still being written */ }
  }
  return records;
}

export async function main(root, count = 8) {
  const dir = logDir(root);
  let files;
  try { files = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).map((f) => ({ f, m: statSync(join(dir, f)).mtimeMs })); }
  catch { return { tasks: [], none: true }; }
  files.sort((a, b) => b.m - a.m);
  const tasks = [], groups = new Map(), recent = new Map();
  for (const { f } of files.slice(0, count)) {
    const records = await readLog(join(dir, f));
    const t = readSession(records, root);
    if (t.steps.length) tasks.push({ id: f.replace(/\.jsonl$/, ""), ...t });
    const t2 = tally(records);
    for (const [g, items] of t2) {
      const all = groups.get(g) ?? groups.set(g, new Map()).get(g);
      for (const [k, n] of items) all.set(k, (all.get(k) ?? 0) + n);
      recent.set(g, [...(recent.get(g) ?? []), ...t2.recent.get(g)]);
    }
  }
  const tools = [...groups].map(([group, items]) => ({ group, count: [...items.values()].reduce((a, b) => a + b, 0),
    items: [...items].sort((a, b) => b[1] - a[1]).slice(0, 6),
    // Paths inside the project read relative to it.
    recent: recent.get(group).filter((c) => c.at).map((c) => ({ ...c, what: c.what.split(root).join("").split(root.replace(/\\/g, "/")).join("").replace(/^[\\/]/, "") })).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12) })).sort((a, b) => b.count - a.count);
  return { tasks, tools, sessions: Math.min(count, files.length) };
}

if (process.argv[1] && import.meta.url.endsWith(basename(process.argv[1]))) {
  main(process.argv[2] ?? process.cwd()).then((r) => console.log(JSON.stringify(r)), (e) => console.log(JSON.stringify({ error: String(e?.message ?? e) })));
}
