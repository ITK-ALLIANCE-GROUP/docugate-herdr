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
