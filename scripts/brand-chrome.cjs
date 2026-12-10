// Rebrands the cloned window chrome as DocuGate and points the layout at it. Idempotent.
const fs = require("fs");
const home = process.argv[2];
const f = `${home}/mods/docugate-chrome/main.js`;
let s = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const logo = `image("frame/welcome/herdr.png").size(20).rounded(5)).child(div().font_semibold().text_color(t.foreground).child("Herdr"))`;
if (s.includes(logo)) {
  s = s.replace(logo, `image("mods/docugate/avatar.svg").size(20).rounded(5)).child(div().font_semibold().text_color(t.foreground).child("DocuGate"))`);
  s = s.replace(`import { theme, run, props, window, shared, setShared, updates, layout } from "herdr";`,
    `import { theme, run, props, window, shared, setShared, updates, layout, setWindowTitle, checking } from "herdr";`);
  s = s.replace(`export default class WorkspaceChrome extends View {\n`,
    `export default class WorkspaceChrome extends View {\n  init() { if (!checking()) setWindowTitle("DocuGate"); }\n`);
  fs.writeFileSync(f, s);
} else if (!s.includes(`child("DocuGate")`)) throw new Error("logo line not found");
const L = `${home}/layouts/claude-usage.json`;
const l = fs.readFileSync(L, "utf8");
const next = l.replace(/"mod": "workspace-chrome"/g, '"mod": "docugate-chrome"');
if (next !== l) fs.writeFileSync(L, next);
console.log("done");
