// Same rules as parseGoals in packages/docugate/src/goals.ts: keep the two in step.
export function parseGoals(md) {
  const result = { mission: null, goals: [] };
  let current = null;
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      current = { title: heading[1].trim(), owner: null, status: null, objective: null, docs: null, criteria: [] };
      result.goals.push(current);
      continue;
    }
    const box = /^[-*]\s+\[([ xX])\]\s+(.+)$/.exec(line);
    if (box && current) {
      current.criteria.push({ text: box[2].trim(), done: box[1] !== " " });
      continue;
    }
    const owner = /^Owner:\s*([^·|]+)/i.exec(line);
    if (owner && current) current.owner = owner[1].trim();
    const status = /(?:^|·|\|)\s*Status:\s*([\w-]+)/i.exec(line);
    if (status && current) current.status = status[1].toLowerCase();
    const objective = /^Objective:\s*(.+)$/i.exec(line);
    if (objective && current) current.objective = objective[1].trim();
    const docs = /^Docs:\s*([^·|]+)/i.exec(line);
    if (docs && current) current.docs = docs[1].trim();
    const mission = /^Mission:\s*(.+)$/i.exec(line);
    if (mission && !current) result.mission = mission[1].trim();
  }
  return result;
}

const DAYS = { daily: 1, weekly: 7, monthly: 30 };
export const DAY = 86_400_000;

/** When a check is next due, as a time, or null when it is off. Exported for the test. */
export function dueAt(every, lastRun, hour, now = Date.now()) {
  if (!DAYS[every]) return null;
  if (!lastRun) { const d = new Date(now); d.setHours(hour, 0, 0, 0); return d.getTime(); }
  const d = new Date(lastRun + DAYS[every] * DAY); d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

/** checks.md: "## <check name>" then one "- " line per thing it looks for. */
export function parseChecks(text) {
  const out = {};
  let current = null;
  for (const line of String(text).split(/\r?\n/)) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) { current = h[1]; out[current] = []; continue; }
    const item = /^\s*[-*]\s+(?:\[[ xX]\]\s+)?(.+?)\s*$/.exec(line);
    if (item && current) out[current].push(item[1]);
  }
  return out;
}

export function renderChecks(lists) {
  return "# Checks\n\n<!-- What each Code quality check in Docu tabs looks for. Add a line to check one more thing. -->\n\n" +
    Object.entries(lists).map(([name, items]) => `## ${name}\n${items.map((i) => `- ${i}`).join("\n")}\n`).join("\n");
}

/** ideas.md: the "## Ranked" table (# | Idea | Fit | Effort | Why | Next step) and the "## Dropped" table (Idea | Why). */
export function parseIdeas(text) {
  const out = { ranked: [], dropped: [] };
  let section = null;
  for (const line of String(text).split(/\r?\n/)) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) { section = /^ranked/i.test(h[1]) ? "ranked" : /^dropped/i.test(h[1]) ? "dropped" : null; continue; }
    if (!section || !/^\s*\|/.test(line) || /^\s*\|\s*[-:]/.test(line)) continue;
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (section === "ranked" && /^\d+$/.test(cells[0]))
      out.ranked.push({ rank: Number(cells[0]), idea: cells[1], fit: Number(cells[2]) || null, effort: cells[3] || null, why: cells[4] || "", next: cells[5] || "" });
    if (section === "dropped" && cells.length >= 2 && !/^idea$/i.test(cells[0])) out.dropped.push({ idea: cells[0], why: cells[1] });
  }
  return out;
}

/** .env files from three `git ls-files` lists. Templates (.env.example ...), folders and node_modules are left out.
 *  state: "tracked" (in git: everyone with the repo has it), "open" (not ignored: one `git add .` from being
 *  committed), "ignored" (fine). history: paths that were committed before, so they sit in old commits. */
export function envFiles({ tracked = "", open = "", ignored = "", history = [] }) {
  const lines = (s) => String(s).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.endsWith("/") && !/(^|\/)node_modules\//.test(l));
  const isEnv = (p) => /(^|\/)\.env([.\w-]*)$/i.test(p) && !/\.(example|sample|template|dist|defaults?)$/i.test(p);
  const out = new Map();
  for (const [list, state] of [[ignored, "ignored"], [open, "open"], [tracked, "tracked"]])
    for (const p of lines(list)) if (isEnv(p)) out.set(p, { path: p, state, history: history.includes(p) });
  const rank = { tracked: 0, open: 1, ignored: 2 };
  return [...out.values()].sort((a, b) => rank[a.state] - rank[b.state] || a.path.localeCompare(b.path));
}

/** .docugate/map.md (built by `docugate map build`): its folder lines, the files to read first, and the Notes people wrote. */
export function parseMap(text) {
  const out = { folders: [], readFirst: [], notes: "" };
  let section = null;
  const notes = [];
  for (const line of String(text).split(/\r?\n/)) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) { section = h[1].toLowerCase(); continue; }
    if (section === "read first" && line.trim()) out.readFirst = line.split("·").map((s) => s.trim()).filter(Boolean);
    if (section === "notes" && !/^<!--.*-->$/.test(line.trim())) notes.push(line);
    const f = section === "folders" && /^- (\S+) \((\d+) files?\)(?: \[([^\]]+)\])?(?::\s*(.*))?$/.exec(line);
    if (f) out.folders.push({ dir: f[1], files: Number(f[2]), features: f[3] ? f[3].split("; ") : [], top: f[4] ?? "" });
  }
  out.notes = notes.join("\n").trim();
  return out;
}

/** An action card's `key: value` lines between --- fences (actions/<name>.md). */
export function parseCard(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text));
  const out = {};
  for (const line of (m?.[1] ?? "").split(/\r?\n/)) {
    const kv = /^([a-z-]+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].trim();
  }
  return out;
}

/** Action names from actions/INDEX.md ("- **name**: ..."). */
export const actionNames = (index) => [...String(index).matchAll(/^- \*\*([a-z0-9-]+)\*\*/gm)].map((m) => m[1]);

/** The last run of each action from .docugate/local/actions-log.jsonl, and how many of its runs failed. */
export function parseRuns(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    try {
      const r = JSON.parse(line);
      const prev = out[r.name] ?? { runs: 0, failed: 0 };
      out[r.name] = { ...r, runs: prev.runs + 1, failed: prev.failed + (r.ok ? 0 : 1) };
    } catch {}
  }
  return out;
}
