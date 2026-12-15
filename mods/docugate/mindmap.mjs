// Mind map for Docu tabs → Memory: graphify (github.com/safishamsi/graphify), used as it is.
// node mindmap.mjs status <root>   → { installed, built, nodes, edges, communities, commit, head, at }
// node mindmap.mjs build <root>    → graphify update <root> (code only, no AI, no tokens), then graphify claude install --project and hook install
// node mindmap.mjs install         → uv tool install graphifyy, else pipx, else pip
// Prints one JSON line.
import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// No shell: folder names with spaces stay one argument. graphify, uv, pipx and git are .exe on Windows.
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: "utf8", timeout: 15 * 60_000, ...opts });
const ok = (r) => r.status === 0;

// The numbers graphify's own report leads with.
export function readReport(text) {
  const n = (re) => { const m = text.match(re); return m ? Number(m[1]) : null; };
  return { nodes: n(/(\d+) nodes/), edges: n(/(\d+) edges/), communities: n(/(\d+) communities/), commit: text.match(/Built from commit: `(\w+)`/)?.[1] ?? null };
}

export function status(root) {
  const installed = ok(run("graphify", ["--help"], { timeout: 20_000 }));
  const out = join(root, "graphify-out");
  let report = null, at = null;
  try { report = readFileSync(join(out, "GRAPH_REPORT.md"), "utf8"); at = statSync(join(out, "graph.html")).mtimeMs; } catch { /* not built yet */ }
  const head = run("git", ["rev-parse", "--short=8", "HEAD"], { cwd: root, timeout: 10_000 }).stdout?.trim() || null;
  return { installed, built: !!report && !!at, at, head, ...(report ? readReport(report) : {}) };
}

// graphify's own graph, read as it is: its groups (communities, by its names) and their most-linked parts.
export function groups(graph, max = 40, per = 14) {
  const degree = new Map();
  for (const l of graph.links) for (const id of [l.source, l.target]) degree.set(id, (degree.get(id) ?? 0) + 1);
  const by = new Map();
  // Type declaration files (vendored .d.ts) and outside packages are noise here: the repo's own code only.
  for (const n of graph.nodes) {
    if (!n.source_file || /\.d\.ts$/.test(n.source_file)) continue;
    const g = by.get(n.community) ?? by.set(n.community, { id: n.community, name: n.community_name ?? `Group ${n.community}`, size: 0, parts: [] }).get(n.community);
    g.size++; g.parts.push({ id: n.id, label: n.label, file: n.source_file ?? null, links: degree.get(n.id) ?? 0 });
  }
  return [...by.values()].sort((a, b) => b.size - a.size).slice(0, max)
    .map((g) => ({ ...g, parts: g.parts.sort((a, b) => b.links - a.links).slice(0, per) }));
}

// One part and what it links to, both ways, as graphify recorded them (calls, imports, ...).
export function part(graph, id, max = 30) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const n = byId.get(id);
  if (!n) return null;
  const side = (mine, other) => graph.links.filter((l) => l[mine] === id).slice(0, max)
    .map((l) => { const o = byId.get(l[other]); return { id: l[other], label: o?.label ?? l[other], file: o?.source_file ?? null, relation: l.relation }; });
  return { id, label: n.label, file: n.source_file ?? null, at: n.source_location ?? null, group: n.community_name ?? null, out: side("source", "target"), in: side("target", "source") };
}

// The whole graph as a sphere: the most-linked parts of the repo's own code, each group (graphify's
// communities) around its own point on the sphere, and the links between them. Positions are fixed
// (hashed from ids), so the sphere looks the same each time it opens.
export function sphere(graph, max = 400, maxEdges = 1200) {
  const degree = new Map();
  for (const l of graph.links) for (const id of [l.source, l.target]) degree.set(id, (degree.get(id) ?? 0) + 1);
  const picked = graph.nodes.filter((n) => n.source_file && !/\.d\.ts$/.test(n.source_file))
    .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0)).slice(0, max);
  const groupCount = new Map();
  for (const n of picked) groupCount.set(n.community, (groupCount.get(n.community) ?? 0) + 1);
  const order = [...groupCount.keys()].sort((a, b) => groupCount.get(b) - groupCount.get(a)), K = order.length;
  // Group centres spread evenly over the sphere (Fibonacci points).
  const centre = new Map(order.map((c, k) => {
    const y = 1 - (2 * (k + 0.5)) / K, r = Math.sqrt(1 - y * y), a = k * Math.PI * (3 - Math.sqrt(5));
    return [c, [r * Math.cos(a), y, r * Math.sin(a)]];
  }));
  const hash = (s, k) => { let h = 2166136261 ^ k; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return ((h >>> 0) / 4294967295) * 2 - 1; };
  const index = new Map();
  const nodes = picked.map((n, i) => {
    index.set(n.id, i);
    const [cx, cy, cz] = centre.get(n.community), spread = 0.28;
    let x = cx + hash(n.id, 1) * spread, y = cy + hash(n.id, 2) * spread, z = cz + hash(n.id, 3) * spread;
    const len = Math.hypot(x, y, z) || 1;
    const r3 = (v) => Math.round((v / len) * 1000) / 1000;
    return { id: n.id, label: n.label, file: n.source_file, g: order.indexOf(n.community), links: degree.get(n.id) ?? 0, x: r3(x), y: r3(y), z: r3(z) };
  });
  const seen = new Set(), edges = [];
  for (const l of graph.links) {
    const a = index.get(l.source), b = index.get(l.target);
    if (a === undefined || b === undefined || a === b) continue;
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (seen.has(key)) continue;
    seen.add(key); edges.push([a, b]);
    if (edges.length >= maxEdges) break;
  }
  const names = order.map((c) => graph.nodes.find((n) => n.community === c)?.community_name ?? `Group ${c}`);
  return { nodes, edges, groups: names, total: graph.nodes.length };
}

const readGraph = (root) => JSON.parse(readFileSync(join(root, "graphify-out", "graph.json"), "utf8"));

function main([cmd, root, id]) {
  if (cmd === "status") return status(root);
  if (cmd === "groups") return { groups: groups(readGraph(root)) };
  if (cmd === "sphere") return sphere(readGraph(root));
  if (cmd === "part") return { part: part(readGraph(root), id) };
  if (cmd === "build") {
    const r = run("graphify", ["update", root], { cwd: root, env: { ...process.env, GRAPHIFY_BACKEND: "none" } });
    if (!ok(r)) return { error: (r.stderr || r.stdout || "graphify failed").trim().split(/\r?\n/).pop() };
    // Then agents use it, the way graphify sets that up: its AGENTS.md/CLAUDE.md section and Claude Code hooks
    // (normal, not strict), and git hooks that rebuild it on commit. Both keep what is there and are safe to rerun.
    run("graphify", ["claude", "install", "--project"], { cwd: root, timeout: 60_000 });
    run("graphify", ["hook", "install"], { cwd: root, timeout: 60_000 });
    return status(root);
  }
  if (cmd === "install") {
    for (const [c, a] of [["uv", ["tool", "install", "graphifyy"]], ["pipx", ["install", "graphifyy"]], ["pip", ["install", "--user", "graphifyy"]]])
      if (ok(run(c, a))) return { installed: true, with: c };
    return { error: "Could not install graphify: needs Python 3.11+ with uv, pipx or pip." };
  }
  return { error: `unknown command ${cmd}` };
}

if (process.argv[1]?.endsWith("mindmap.mjs")) console.log(JSON.stringify(main(process.argv.slice(2))));
