// node docuterm/pack/mods/docugate-files/selpath.test.mjs
import assert from "node:assert/strict";
import { selectedPath, cellsText } from "./selpath.js";

const root = "C:\\Users\\me\\repo";
assert.equal(selectedPath("docs/LAUNCH_PLAN.md", root), "docs/LAUNCH_PLAN.md");
assert.equal(selectedPath("of docs/LAUNCH_PLAN.md now covers", root), "docs/LAUNCH_PLAN.md");
assert.equal(selectedPath("`src/app.tsx:42`", root), "src/app.tsx");
assert.equal(selectedPath("./a.md,", root), "a.md");
assert.equal(selectedPath("C:/Users/me/repo/src/x.ts", root), "src/x.ts");
assert.equal(selectedPath("c:\\users\\me\\repo\\src\\x.ts", root), "src/x.ts");
assert.equal(selectedPath("/etc/passwd.d", root), null);
assert.equal(selectedPath("../secret.txt", root), null);
assert.equal(selectedPath("just words", root), null);

const row = (s, wrapped = false) => ({ cells: [...s].map((text) => ({ text, wide: false })), wrapped });
assert.equal(cellsText([row("see docs/A"), row(".md here")], { col: 4 }, { col: 2 }), "docs/A.md");
console.log("selpath ok");
