// Adds the "Agents goals" button to the cloned tab bar and points the layout at the clone.
const fs = require("fs");
const home = process.argv[2];
const f = `${home}/mods/docugate-tabs/main.js`;
let s = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const anchor = `      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))\n`;
const stopLine = `    const stop = (_e, cx) => cx.stop_propagation();\n`;
if (!s.includes(anchor) || !s.includes(stopLine)) throw new Error("anchor not found");
if (!s.includes("agents-goals")) {
  s = s.replace(anchor, anchor + `      .when(Boolean(goalsBlock), el => el.child(h_flex().id("agents-goals").h(26).px(8).flex_none().items_center().rounded(6)
        .text_size(12).bg(goalsBlock?.hidden ? t.chrome : t.selected).text_color(goalsBlock?.hidden ? t.muted : t.foreground)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => run("layout.toggle", { id: goalsBlock.id })).child("Agents goals")))\n`);
  s = s.replace(stopLine, stopLine + `    const goalsBlock = findMod(layout(), "docugate");\n`);
  s += `
// DocuGate: the layout block that shows a mod, or null.
function findMod(node, name) {
  if (!node || typeof node !== "object") return null;
  if (node.content?.mod === name && node.id) return node;
  for (const v of Object.values(node)) { const r = findMod(v, name); if (r) return r; }
  return null;
}
`;
  fs.writeFileSync(f, s);
}
const L = `${home}/layouts/claude-usage.json`;
const l = fs.readFileSync(L, "utf8");
const next = l.replace(/("id": "tabs",[\s\S]*?"mod": )"tabs"/, '$1"docugate-tabs"');
if (next !== l) fs.writeFileSync(L, next);
console.log("done");
