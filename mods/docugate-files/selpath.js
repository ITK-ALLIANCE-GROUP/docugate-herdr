/** The file a terminal selection names, relative to root: "docs/PLAN.md", "`src/a.ts:12`", or a full path under root. Null otherwise. */
export function selectedPath(text, root) {
  const m = /[\w.~\-\\/:]*[\w\-]\.[A-Za-z0-9]{1,8}/.exec(String(text ?? "").trim());
  if (!m) return null;
  let p = m[0].replace(/\\/g, "/").replace(/^\.\//, "");
  const base = root ? root.replace(/\\/g, "/").replace(/\/$/, "") + "/" : null;
  const full = /^([A-Za-z]:\/|\/)/.test(p);
  if (full) {
    if (!base || !p.toLowerCase().startsWith(base.toLowerCase())) return null;
    p = p.slice(base.length);
  }
  return p && !p.split("/").includes("..") ? p : null;
}

/** The text between two terminal cells, read from terminalRows' rows (start row first). */
export function cellsText(rows, start, end) {
  return rows.map((row, i) => row.cells.map((c) => c.text)
    .slice(i === 0 ? start.col : 0, i === rows.length - 1 ? end.col + 1 : undefined).join("")).join("");
}
