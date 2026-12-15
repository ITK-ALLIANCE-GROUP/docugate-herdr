// node docuterm/pack/mods/docugate/mindmap.test.mjs
import assert from "node:assert/strict";
import { readReport, groups, part, sphere } from "./mindmap.mjs";

assert.deepEqual(readReport("- 12 nodes · 30 edges · 4 communities\n- Built from commit: `abc123`"), { nodes: 12, edges: 30, communities: 4, commit: "abc123" });
const graph = {
  nodes: [
    { id: "a", label: "a()", source_file: "src/a.ts", community: 1, community_name: "A" },
    { id: "b", label: "b()", source_file: "src/b.ts", community: 1, community_name: "A" },
    { id: "c", label: "c()", source_file: "src/c.ts", community: 2, community_name: "C" },
    { id: "t", label: "T", source_file: "types.d.ts", community: 3, community_name: "Types" },
  ],
  links: [{ source: "a", target: "b", relation: "calls" }, { source: "a", target: "c", relation: "imports" }, { source: "b", target: "a", relation: "calls" }, { source: "t", target: "a" }],
};
assert.deepEqual(groups(graph).map((g) => [g.name, g.size]), [["A", 2], ["C", 1]]); // .d.ts left out
assert.deepEqual(part(graph, "a").out.map((l) => l.label), ["b()", "c()"]);
const s = sphere(graph);
assert.equal(s.nodes.length, 3);
assert.equal(s.edges.length, 2); // a-b once, a-c; the .d.ts link dropped
for (const n of s.nodes) assert.ok(Math.abs(Math.hypot(n.x, n.y, n.z) - 1) < 0.01, "on the sphere");
assert.deepEqual(sphere(graph).nodes, s.nodes); // same layout every time
console.log("mindmap ok");
