#!/usr/bin/env node
// Installs the DocuGate pack into Herdr: node install.mjs [--update]
// Copies layouts/docugate.json and mods/docugate* into Herdr's home, never touching anything else.
// Without --update an existing file that differs stops the install; --update replaces only the pack's own files.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const pack = path.dirname(fileURLToPath(import.meta.url));
const home = process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app");
const update = process.argv.includes("--update");

if (!fs.existsSync(home)) {
  console.error(`Herdr's home ${home} does not exist. Install Herdr (herdr.dev) and open it once, then run this again.`);
  process.exit(1);
}

// Every file the pack installs, as [source, destination].
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(path.join(pack, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) walk(rel);
    // Herdr writes its own .d.ts and jsconfig.json into mod folders; skip ours.
    else if (!/\.test\.mjs$|\.d\.ts$|^jsconfig\.json$/.test(e.name)) files.push(rel);
  }
};
walk("layouts");
walk("mods");

const clashes = files.filter((rel) => {
  const dest = path.join(home, rel);
  return fs.existsSync(dest) && !fs.readFileSync(dest).equals(fs.readFileSync(path.join(pack, rel)));
});
if (clashes.length && !update) {
  console.error("These files already exist in Herdr and differ from the pack:\n  " + clashes.join("\n  ") +
    "\nRun with --update to replace them with the pack's version.");
  process.exit(1);
}
for (const rel of files) {
  fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true });
  fs.copyFileSync(path.join(pack, rel), path.join(home, rel));
}
console.log(`Copied ${files.length} files into ${home}`);

// Herdr opened from the app menu may not have nvm's PATH; the mods start this Node.
fs.mkdirSync(path.join(home, "data/docugate"), { recursive: true });
fs.writeFileSync(path.join(home, "data/docugate/node-path"), process.execPath + "\n");

// Keys: add the pack's keys, never replace one the person already uses.
const keysFile = path.join(home, "keys.json");
const mine = fs.existsSync(keysFile) ? JSON.parse(fs.readFileSync(keysFile, "utf8")) : {};
const ours = JSON.parse(fs.readFileSync(path.join(pack, "keys.json"), "utf8"));
let changed = false;
for (const [section, keys] of Object.entries(ours)) {
  if (section === "terminal" && process.platform !== "linux") continue; // only Linux Herdr sends Ctrl+V to the program instead of pasting
  mine[section] ??= {};
  for (const [key, action] of Object.entries(keys)) {
    // The old Alt+G toggled the Goals block, whose id Herdr may have rewritten. A layout.toggle of a block
    // the new layout doesn't have does nothing, so it is ours to replace.
    const ids = JSON.stringify(JSON.parse(fs.readFileSync(path.join(pack, "layouts/docugate.json"), "utf8")));
    const cur = mine[section][key];
    const dead = cur?.command === "layout.toggle" && (cur.args?.id === "goals" || !ids.includes(`"id":"${cur.args?.id}"`));
    if (!(key in mine[section]) || dead) { mine[section][key] = action; changed = true; }
    else if (JSON.stringify(mine[section][key]) !== JSON.stringify(action))
      console.log(`Kept your ${key} (${JSON.stringify(mine[section][key])}); the pack's ${key} was not added.`);
  }
}
if (changed) {
  if (fs.existsSync(keysFile)) fs.copyFileSync(keysFile, keysFile + ".before-docugate");
  fs.writeFileSync(keysFile, JSON.stringify(mine, null, 2) + "\n");
  console.log("Added the pack's keys to keys.json (Alt+G: Goals, Ctrl+S: save in Files" + (process.platform === "linux" ? ", Ctrl+V and Ctrl+Shift+V: paste in a terminal)" : ")"));
}

// Switch the open window to the DocuGate layout, if Herdr is running.
const exe = process.platform === "win32"
  ? path.join(process.env.LOCALAPPDATA ?? "", "Programs", "herdr-app", "herdr-app.exe")
  : "herdr-app";
try {
  execFileSync(exe, ["do", "layout.switch", JSON.stringify({ name: "docugate" })], { stdio: "ignore" });
  console.log("Switched Herdr to the DocuGate layout. Ctrl+Shift+L switches back.");
} catch {
  console.log("Open Herdr and pick the DocuGate layout (Ctrl+Shift+L cycles layouts).");
}
