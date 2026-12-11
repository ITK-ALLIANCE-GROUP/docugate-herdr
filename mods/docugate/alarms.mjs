// Leak alarm keys for Docu tabs. Runs as `node alarms.mjs <action> ...`, reads the DocuGate sign-in from
// ~/.docugate/credentials.json and talks to trydocugate.site. It prints JSON with names and last 4 characters
// only: an alarm key never reaches the panel, a command line or the screen.
//   status                        -> { signedIn }
//   list                          -> { alarms, mail }
//   add <root> <file> <name>      -> makes a key and appends NAME=key to <root>/<file>
//   test <root> <file> <name>     -> tries the key in that file against DocuGate, as a thief would
//   remove <id>
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const BASE = process.env.DOCUGATE_URL ?? "https://trydocugate.site";
const CREDS = join(process.env.DOCUGATE_HOME ?? join(homedir(), ".docugate"), "credentials.json");
const NAME = /^[A-Z][A-Z0-9_]{1,63}$/;

const token = () => { try { const t = JSON.parse(readFileSync(CREDS, "utf8")).token; return typeof t === "string" ? t : null; } catch { return null; } };

/** Whether NAME is already set in the .env text (`NAME=`, `export NAME=`, spaces allowed). */
export const hasName = (text, name) => new RegExp(`^\\s*(export\\s+)?${name}\\s*=`, "m").test(text);

/** The .env text with `NAME=value` added on its own line, keeping the file's line endings. */
export function appendLine(text, name, value) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return `${text}${text && !text.endsWith("\n") ? eol : ""}${name}=${value}${eol}`;
}

/** The value of NAME in the .env text, or null. Quotes are taken off. */
export const valueOf = (text, name) => {
  const m = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*)$`, "m").exec(text);
  return m ? m[1].trim().replace(/^(['"])(.*)\1$/, "$2") : null;
};

/** <root>/<file>, refused unless it is a .env file inside root. */
function envPath(root, file) {
  const full = resolve(root, file);
  if (!full.startsWith(resolve(root) + sep) || !/(^|[\\/])\.env[\w.-]*$/.test(full)) throw new Error("not_env_file");
  return full;
}

async function api(path, init = {}) {
  const t = token();
  if (!t) return { error: "signed_out" };
  const res = await fetch(`${BASE}/api${path}`, { ...init, headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000) });
  const body = await res.json().catch(() => ({}));
  return res.ok ? body : { error: body.error ?? `http_${res.status}` };
}

export async function main([action, ...args]) {
  if (action === "status") return { signedIn: !!token() };
  if (action === "list") return api("/alarms");
  if (action === "remove") return api(`/alarms/${encodeURIComponent(args[0] ?? "")}`, { method: "DELETE" });
  const [root, file, name] = args;
  const full = envPath(root, file);
  const rel = file.split(sep).join("/");
  if (action === "add") {
    if (!NAME.test(name ?? "")) return { error: "invalid_name" };
    const before = existsSync(full) ? readFileSync(full, "utf8") : null;
    if (before == null) return { error: "no_file" };
    if (hasName(before, name)) return { error: "name_taken" };
    const made = await api("/alarms", { method: "POST", body: JSON.stringify({ project: basename(resolve(root)), file: rel, name }) });
    if (made.error) return made;
    try {
      // Re-read right before writing: if the file changed meanwhile, give up rather than overwrite someone's edit.
      if (readFileSync(full, "utf8") !== before) throw new Error("changed");
      writeFileSync(full, appendLine(before, name, made.key));
    } catch {
      await api(`/alarms/${made.alarm.id}`, { method: "DELETE" });
      return { error: "write_failed" };
    }
    return { ok: true, alarm: made.alarm };
  }
  if (action === "test") {
    const key = valueOf(readFileSync(full, "utf8"), name);
    if (!key) return { error: "not_found" };
    // Exactly what a thief would do with a DocuGate token: call the API with it. No sign-in involved.
    await fetch(`${BASE}/api/projects/self`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) }).catch(() => null);
    return { ok: true };
  }
  return { error: "unknown_action" };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main(process.argv.slice(2)).then((r) => console.log(JSON.stringify(r)), (e) => console.log(JSON.stringify({ error: e.message })));
