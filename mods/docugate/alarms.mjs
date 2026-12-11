// Leak alarm keys for Docu tabs. Runs as `node alarms.mjs <action> ...`, reads the DocuGate sign-in from
// ~/.docugate/credentials.json and talks to trydocugate.site. It prints JSON with names and last 4 characters
// only: an alarm key never reaches the panel, a command line or the screen.
//   status                        -> { signedIn }
//   login                         -> signs in through the browser (GitHub), saves the token -> { ok }
//   me <saveDir>                  -> { user: { name, login, email, plan } }, and the GitHub picture saved as <saveDir>/avatar.png
//   logout                        -> forgets the token on this computer
//   latest                        -> { version } of the pack on GitHub, to offer an update
//   update                        -> installs the pack from GitHub over this one (only its own files)
//   workspace <root>              -> this repo, its folders, the spaces you can link (by workspace), and what is linked
//   connect <root> <path> <type> <spaceId|none> -> links one folder (a codebase) to a space, saves its project token
//   list                          -> { alarms, mail }
//   add <root> <file> <name>      -> makes a key and appends NAME=key to <root>/<file>
//   test <root> <file> <name>     -> tries the key in that file against DocuGate, as a thief would
//   remove <id>
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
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

function openBrowser(url) {
  // Not `cmd /c start`: cmd cuts the URL at `&`. rundll32 hands it over untouched.
  const [cmd, args] = process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
    : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  // No opener (e.g. no xdg-open on Linux) must not crash the helper: the panel still offers the link.
  spawn(cmd, args, { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}

/** The same browser sign-in as `docugate login`: a one-off local callback, the token saved with owner-only rights. */
export function login({ open = openBrowser, timeoutMs = 5 * 60 * 1000, linkFile = null } = {}) {
  const state = randomBytes(24).toString("base64url");
  return new Promise((done) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? "/", "http://127.0.0.1");
      if (u.pathname !== "/callback") return res.writeHead(404).end();
      const finish = `${BASE}/api/auth/cli/done`, t = u.searchParams.get("token") ?? "";
      if (u.searchParams.get("state") !== state || !t.startsWith("dg_cli_")) return res.writeHead(302, { Location: `${finish}?error=state` }).end();
      res.writeHead(302, { Location: finish }).end();
      clearTimeout(timer); server.close();
      mkdirSync(join(CREDS, ".."), { recursive: true });
      writeFileSync(CREDS, JSON.stringify({ token: t }) + "\n", { mode: 0o600 });
      done({ ok: true });
    });
    const timer = setTimeout(() => { server.close(); done({ error: "timed_out" }); }, timeoutMs);
    // The link is also left in linkFile (owner-only) while it waits, so the panel can offer to copy it
    // when no browser opens. It is removed once the sign-in ends either way.
    const forget = () => { if (linkFile) rmSync(linkFile, { force: true }); };
    server.on("close", forget);
    server.listen(0, "127.0.0.1", () => {
      const url = `${BASE}/api/auth/cli?port=${server.address().port}&state=${state}`;
      if (linkFile) { mkdirSync(join(linkFile, ".."), { recursive: true }); writeFileSync(linkFile, url, { mode: 0o600 }); }
      open(url);
    });
  });
}

const TYPES = ["frontend", "backend", "serverless", "monorepo"];
const TOKENS = () => join(CREDS, "..", "projects.json");

/** `owner/name` from a GitHub remote, else null. */
export const repoFromRemote = (url) => /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(String(url).trim())?.[1] ?? null;

function repoOf(root) {
  try { return repoFromRemote(execFileSync("git", ["remote", "get-url", "origin"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) ?? basename(resolve(root)); }
  catch { return basename(resolve(root)); }
}

/** A guess only, the person picks. Same signs as `docugate connect`. */
export function guessType(dir) {
  const has = (n) => existsSync(join(dir, n));
  const front = ["frontend", "client", "web"].some(has), back = ["backend", "server", "api"].some(has);
  let pkg = {}; try { pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")); } catch {}
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  if (pkg.workspaces || has("pnpm-workspace.yaml") || has("turbo.json") || (front && back)) return "monorepo";
  if (["index.html", "vite.config.ts", "vite.config.js", "next.config.js", "next.config.mjs", "next.config.ts", "angular.json", "svelte.config.js"].some(has)
    || ["react", "vue", "svelte", "next", "@angular/core", "expo", "react-native"].some((d) => deps[d]) || front) return "frontend";
  if (["wrangler.toml", "wrangler.jsonc", "serverless.yml", "vercel.json", "netlify.toml"].some(has)) return "serverless";
  return "backend";
}

/** The repo itself, then folders one or two levels down that are a codebase of their own. */
export function foldersOf(root) {
  const code = (d) => ["package.json", "go.mod", "pyproject.toml", "requirements.txt", "Cargo.toml", "pom.xml", "build.gradle", "composer.json", "Gemfile"].some((n) => existsSync(join(d, n)));
  const skip = (n) => n.startsWith(".") || ["node_modules", "dist", "build", "out", "coverage", "vendor", "target"].includes(n);
  const dirs = (d) => { try { return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !skip(e.name)).map((e) => e.name); } catch { return []; } };
  const out = [{ path: "", guess: guessType(root) }];
  for (const a of dirs(root)) {
    if (code(join(root, a))) out.push({ path: a, guess: guessType(join(root, a)) });
    else for (const b of dirs(join(root, a))) if (code(join(root, a, b))) out.push({ path: `${a}/${b}`, guess: guessType(join(root, a, b)) });
  }
  return out.slice(0, 30);
}

export async function main([action, ...args]) {
  if (action === "status") return { signedIn: !!token() };
  // The panel asks only when signed out, and a saved token may have expired: always sign in afresh.
  if (action === "login") return login({ linkFile: args[0] ? join(args[0], "login-link.txt") : null });
  // Only DocuGate's own pages: the path is put after the site's address.
  if (action === "open") { openBrowser(`${BASE}${/^\/[\w\/-]*$/.test(args[0] ?? "") ? args[0] : "/dashboard"}`); return { ok: true }; }
  if (action === "workspace") {
    const root = args[0], repo = repoOf(root);
    const [choices, mine] = await Promise.all([api("/projects/choices"), api("/projects")]);
    if (choices.error) return choices;
    const linked = (mine.projects ?? []).filter((p) => p.repo?.toLowerCase() === repo.toLowerCase())
      .map((p) => ({ path: p.path ?? "", type: p.type, spaceId: p.spaceId ?? p.space?.id ?? null }));
    return { repo, folders: foldersOf(root), linked, spaces: (choices.projects ?? []).map((p) => ({ id: p.id, name: p.name, workspace: p.org ?? "Personal", codebases: p.codebases })) };
  }
  if (action === "connect") {
    const [root, path, type, spaceId] = args;
    if (!TYPES.includes(type) || path.includes("..")) return { error: "bad_request" };
    const repo = repoOf(root);
    const r = await api("/projects", { method: "POST", body: JSON.stringify({ repo, path, type, frequency: "weekly", spaceId: spaceId === "none" ? null : spaceId }) });
    if (r.error) return r;
    if (r.token) {
      let tokens = {}; try { tokens = JSON.parse(readFileSync(TOKENS(), "utf8")); } catch {}
      writeFileSync(TOKENS(), JSON.stringify({ ...tokens, [path ? `${repo}#${path}` : repo]: r.token }, null, 2) + "\n", { mode: 0o600 });
    }
    return { ok: true };
  }
  if (action === "latest") {
    const res = await fetch("https://raw.githubusercontent.com/ITK-ALLIANCE-GROUP/docugate-herdr/main/mods/docugate/VERSION", { signal: AbortSignal.timeout(10000) }).catch(() => null);
    const v = res?.ok ? (await res.text()).trim() : "";
    return /^\d+\.\d+\.\d+$/.test(v) ? { version: v } : { error: "unknown" };
  }
  if (action === "update") {
    // npx is a .cmd on Windows, which needs a shell; the arguments are fixed, nothing from outside goes in.
    const cmd = "npx -y github:ITK-ALLIANCE-GROUP/docugate-herdr --update";
    const r = process.platform === "win32" ? spawnSync(cmd, { shell: true, encoding: "utf8", timeout: 240000 })
      // Herdr opened from the app menu may lack nvm's PATH: use the npx (and node) next to this node.
      : spawnSync(existsSync(join(dirname(process.execPath), "npx")) ? join(dirname(process.execPath), "npx") : "npx", cmd.split(" ").slice(1), { encoding: "utf8", timeout: 240000,
          env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}` } });
    return r.status === 0 ? { ok: true } : { error: "update_failed", detail: String(r.stderr || r.stdout || "").slice(-300) };
  }
  if (action === "logout") { rmSync(CREDS, { force: true }); return { ok: true }; }
  if (action === "me") {
    const r = await api("/auth/session");
    const u = r.user;
    if (!u) return r.error ? r : { error: "signed_out" };
    if (args[0] && /^https:\/\/avatars\.githubusercontent\.com\//.test(u.avatarUrl ?? "")) {
      // Only GitHub's own picture host: the file lands in the app's data folder, where the panel can show it.
      try {
        const res = await fetch(`${u.avatarUrl}${u.avatarUrl.includes("?") ? "&" : "?"}s=64`, { signal: AbortSignal.timeout(10000) });
        if (res.ok) { mkdirSync(args[0], { recursive: true }); writeFileSync(join(args[0], "avatar.png"), Buffer.from(await res.arrayBuffer())); }
      } catch {}
    }
    return { user: { name: u.name, login: u.githubLogin, email: u.email, plan: u.plan } };
  }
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
