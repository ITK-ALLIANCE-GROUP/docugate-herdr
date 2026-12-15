// DocuGate Remote: lets the DocuGate phone app on the same Wi-Fi find this PC by name and talk to its agents.
// Usually started by Herdr's "DocuGate app" dialog (mods/docugate-phone). By hand: node server.mjs
//   --set-password                    choose a new password in this terminal
//   --password-file <f> [--name <n>]  take the password from f (then delete f), save, and exit: what the dialog uses
//   --check                           print JSON: is the server answering, on which addresses, and what blocks a phone
//   --node                            print the full path of this node, so Herdr can start the server without PATH
// Lets a phone on the same network list your Herdr agents, read their screens and send them messages.
// Off the Wi-Fi, calls come through DocuGate's relay (startRelay below). shortcut: the relay can read them until MOBILE.md step 2 adds end-to-end encryption.
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT) || 7420;
const HC = process.env.HC || (process.platform === "win32"
  ? path.join(process.env.LOCALAPPDATA ?? "", "Programs", "herdr-core", "hc.exe")
  // Herdr opened from the app menu may lack ~/.local/bin on PATH, where Linux and macOS installs put hc.
  : fs.existsSync(path.join(os.homedir(), ".local", "bin", "hc")) ? path.join(os.homedir(), ".local", "bin", "hc") : "hc");
const here = path.dirname(fileURLToPath(import.meta.url));
// The password is yours: chosen the first time this runs, kept only as a scrypt hash.
const configFile = path.join(os.homedir(), ".docugate", "remote.json");
let config = {};
try { config = JSON.parse(fs.readFileSync(configFile, "utf8")); } catch {}
const arg = (flag) => { const i = process.argv.indexOf(flag); return i > 0 ? process.argv[i + 1] : undefined; };
const SELF = process.env.HC_TERMINAL_ID; // this server's own terminal, kept out of the phone's list

const scrypt = (pw, salt) => crypto.scryptSync(pw, Buffer.from(salt, "hex"), 32);

function askHidden(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    let typed = "";
    const onData = (buf) => {
      for (const ch of buf.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          process.stdin.setRawMode?.(false); process.stdin.pause(); process.stdin.off("data", onData);
          process.stdout.write("\n");
          return resolve(typed);
        }
        if (ch === "\u0003") process.exit(1);
        if (ch === "\u007f" || ch === "\b") typed = typed.slice(0, -1); else typed += ch;
      }
    };
    process.stdin.setRawMode?.(true); process.stdin.resume(); process.stdin.on("data", onData);
  });
}

// This PC's Wi-Fi/LAN addresses: Docker, VM and VPN-bridge interfaces are left out, a phone can't reach them.
const lanIps = () => Object.entries(os.networkInterfaces())
  .filter(([n]) => !/^(docker|br-|veth|virbr|vboxnet|vmnet|lxcbr|lxdbr|cni|flannel|podman)/.test(n))
  .flatMap(([, l]) => l).filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);

if (process.argv.includes("--node")) { console.log(process.execPath); process.exit(0); }

/** What a phone on this Wi-Fi would meet: the server answering locally and on each address, and a firewall on Linux. */
export async function check() {
  const port = Number(process.env.PORT) || 7420;
  const hello = async (host) => {
    try { const r = await fetch(`http://${host}:${port}/api/hello`, { signal: AbortSignal.timeout(2000) }); return (await r.json())?.app === "docugate-remote"; }
    catch { return false; }
  };
  const ips = lanIps();
  const out = { port, running: await hello("127.0.0.1"), addresses: [], firewall: null, platform: process.platform };
  for (const ip of ips) out.addresses.push({ ip, answers: await hello(ip), wide: !ip.startsWith("192.168.") });
  if (process.platform === "linux") {
    // null: not installed; "" : installed but needs root to read.
    const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 3000 }, (e, so) => res(e?.code === "ENOENT" ? null : e ? "" : String(so))));
    const ufw = await run("ufw", ["status"]);
    const firewalld = await run("firewall-cmd", ["--state"]);
    // Without root, ufw status prints nothing, but its rule file is readable by everyone.
    // shortcut: matches a plain "ufw allow <port>/tcp" rule only, not ranges or per-address rules.
    const ufwRules = await fs.promises.readFile("/etc/ufw/user.rules", "utf8").catch(() => "");
    const ufwAllows = new RegExp(`--dport ${port}\\b.*-j ACCEPT`).test(ufwRules);
    if (firewalld?.trim() === "running") {
      if ((await run("firewall-cmd", [`--query-port=${port}/tcp`]))?.trim() !== "yes")
        out.firewall = { name: "firewalld", fix: `sudo firewall-cmd --add-port=${port}/tcp --permanent && sudo firewall-cmd --reload` };
    } else if (!ufwAllows && (ufw === "" || /\bactive/i.test(ufw ?? "") && !/inactive/i.test(ufw))) out.firewall = { name: "ufw", fix: `sudo ufw allow ${port}/tcp`, maybe: ufw === "" };
  }
  return out;
}
if (process.argv.includes("--check")) { console.log(JSON.stringify(await check())); process.exit(0); }

const passwordFile = arg("--password-file");
if (passwordFile) {
  const pw = fs.readFileSync(passwordFile, "utf8");
  fs.rmSync(passwordFile, { force: true });
  if (pw.length < 6) { console.error("The password needs at least 6 characters."); process.exit(1); }
  const name = arg("--name")?.trim().slice(0, 40);
  const salt = crypto.randomBytes(16).toString("hex");
  config = { ...config, ...(name ? { name } : {}), salt, hash: scrypt(pw, salt).toString("hex") };
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
  console.log("Saved.");
  process.exit(0);
}
const NAME = process.env.DOCUGATE_NAME || config.name || os.hostname();

if (!config.hash || process.argv.includes("--set-password")) {
  let pw = process.env.DOCUGATE_REMOTE_PASSWORD;
  if (!pw) {
    if (!process.stdin.isTTY) { console.error("Run this in a terminal once to choose a password, or set DOCUGATE_REMOTE_PASSWORD."); process.exit(1); }
    for (;;) {
      pw = await askHidden("Choose a password for your phone (at least 6 characters): ");
      if (pw.length < 6) { console.log("Too short."); continue; }
      if ((await askHidden("Type it again: ")) === pw) break;
      console.log("They did not match. Try again.");
    }
  }
  const salt = crypto.randomBytes(16).toString("hex");
  config = { ...config, salt, hash: scrypt(pw, salt).toString("hex") };
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
  console.log("Password saved.");
}
const rightPassword = (pw) => typeof pw === "string" && pw.length <= 256 &&
  crypto.timingSafeEqual(scrypt(pw, config.salt), Buffer.from(config.hash, "hex"));
// Paired phones survive a restart: only sha256 hashes of their tokens are kept, for 30 days.
const store = path.join(os.homedir(), ".docugate", "remote-sessions.json");
const DAY = 86400000;
const hash = (t) => crypto.createHash("sha256").update(t).digest("hex");
let sessions = {};
try { sessions = JSON.parse(fs.readFileSync(store, "utf8")); } catch {}
for (const [h, exp] of Object.entries(sessions)) if (exp < Date.now()) delete sessions[h];
const save = () => { fs.mkdirSync(path.dirname(store), { recursive: true }); fs.writeFileSync(store, JSON.stringify(sessions)); };
let failures = []; // times of wrong passwords; 10 in 15 minutes pauses pairing

// Without these, hc tags what we send as coming from the terminal this server runs in (<hc from="t19">…</hc>).
// The phone speaks as the person, so the text must arrive plain.
const hcEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "HC_TERMINAL_ID" && k !== "HC_SCOPE"));
function hc(args) {
  return new Promise((resolve, reject) =>
    execFile(HC, args, { env: hcEnv, maxBuffer: 16 << 20, timeout: 15000, windowsHide: true }, (err, stdout, stderr) =>
      err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout)));
}

// What each live terminal is called (its title, e.g. "Image attachment fix") and doing now.
// hc ls has neither, so each gets an hc get; cached for 2s, since the list, alerts and reads all ask.
let listCache = { at: 0, list: null };
async function terminals() {
  if (listCache.list && Date.now() - listCache.at < 2000) return listCache.list;
  const { terminals } = JSON.parse(await hc(["ls"]));
  const live = terminals.filter((t) => t.state === "live" && t.address !== SELF);
  const list = await Promise.all(live.map(async (t) => {
    try {
      const d = JSON.parse(await hc(["get", t.address, "--json"]));
      return { ...t, title: d.title ?? undefined, doing: d.status?.msg ?? undefined, space: d.labels?.["herdr.space"] ?? undefined };
    } catch { return t; }
  }));
  listCache = { at: Date.now(), list };
  return list;
}

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

function body(req, max = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > max) { reject(new Error("too large")); req.destroy(); } });
    req.on("end", () => { try { resolve(JSON.parse(data || "{}")); } catch { reject(new Error("bad json")); } });
  });
}

function authed(req) {
  // Browser: cookie. Phone app: "Authorization: Bearer <token>".
  const token = /(?:^|;\s*)dg_remote=([a-f0-9]{64})/.exec(req.headers.cookie ?? "")?.[1]
    ?? /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization ?? "")?.[1];
  return Boolean(token && sessions[hash(token)] > Date.now());
}
// Keys the phone may press: enough to answer an agent's menu, nothing else.
const KEYS = new Set(["enter", "esc", "tab", "shift+tab", "up", "down", "left", "right", "backspace", "ctrl+c", "ctrl+d", "1", "2", "3", "4", "5", "y", "n"]);

// Only a terminal hc lists right now can be read or sent to.
async function known(address) {
  return typeof address === "string" && (await terminals()).some((t) => t.address === address);
}

// Slash commands for the phone's "/" list: Claude Code's own, then skills and commands from
// ~/.claude, the terminal's project and installed plugins. Names and descriptions only.
const BUILTIN = [
  ["/clear", "Start a new conversation"], ["/compact", "Summarise the conversation to free up context"],
  ["/context", "Show how much context is used"], ["/cost", "Show what this session has cost"],
  ["/model", "Choose the model"], ["/review", "Review the changes"], ["/init", "Write a CLAUDE.md for this project"],
  ["/memory", "Edit memory files"], ["/resume", "Resume an earlier conversation"], ["/status", "Show the session status"],
  ["/help", "List the commands"],
].map(([name, description]) => ({ name, description }));
const commandCache = new Map(); // cwd -> { at, list }

function describe(file) {
  try {
    const head = fs.readFileSync(file, "utf8").slice(0, 4000);
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(head)?.[1] ?? "";
    let d = /^description:\s*(.*)$/m.exec(fm)?.[1]?.trim() ?? "";
    if (/^[>|]-?$/.test(d)) d = /^description:\s*[>|]-?\r?\n((?:\s+.*\r?\n?)+)/m.exec(fm)?.[1]?.replace(/\s+/g, " ").trim() ?? "";
    d = d.replace(/^["']|["']$/g, "");
    return d.length > 140 ? d.slice(0, 137) + "…" : d;
  } catch { return ""; }
}
const dirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };

/** Skills (<dir>/skills/<name>/SKILL.md) and commands (<dir>/commands/<name>.md) under a .claude-style folder. */
function fromFolder(dir, prefix = "") {
  const out = [];
  for (const e of dirs(path.join(dir, "skills"))) {
    const f = path.join(dir, "skills", e.name, "SKILL.md");
    if (e.isDirectory() && fs.existsSync(f)) out.push({ name: `/${prefix}${e.name}`, description: describe(f) });
  }
  for (const e of dirs(path.join(dir, "commands"))) {
    if (e.isFile() && e.name.endsWith(".md")) out.push({ name: `/${prefix}${e.name.slice(0, -3)}`, description: describe(path.join(dir, "commands", e.name)) });
  }
  return out;
}

function slashCommands(cwd) {
  const hit = commandCache.get(cwd);
  if (hit && Date.now() - hit.at < 60000) return hit.list;
  const home = path.join(os.homedir(), ".claude");
  const list = [...BUILTIN, ...(cwd ? fromFolder(path.join(cwd, ".claude")) : []), ...fromFolder(home)];
  // Plugins: ~/.claude/plugins/cache/<marketplace>/<plugin>/<version>; the newest version of each.
  for (const market of dirs(path.join(home, "plugins", "cache"))) {
    for (const plugin of dirs(path.join(home, "plugins", "cache", market.name))) {
      const versions = dirs(path.join(home, "plugins", "cache", market.name, plugin.name)).filter((v) => v.isDirectory())
        .map((v) => v.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      if (versions.length) list.push(...fromFolder(path.join(home, "plugins", "cache", market.name, plugin.name, versions.at(-1)), `${plugin.name}:`));
    }
  }
  const seen = new Set();
  const unique = list.filter((c) => !seen.has(c.name) && seen.add(c.name));
  commandCache.set(cwd, { at: Date.now(), list: unique });
  return unique;
}

// New tabs from the phone. Only Herdr can open a tab, so requests wait in this file and the
// docugate-chrome mod opens them (tab.new) and empties it. Each has an id, so none opens twice.
const requestsFile = path.join(os.homedir(), ".docugate", "phone-requests.json");
const AGENTS = new Set(["claude", "codex", "shell"]);
function queueTab(request) {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(requestsFile, "utf8")); } catch {}
  list = (Array.isArray(list) ? list : []).filter((r) => r.at > Date.now() - 60000);
  list.push({ ...request, id: crypto.randomUUID(), at: Date.now() });
  fs.mkdirSync(path.dirname(requestsFile), { recursive: true });
  const tmp = requestsFile + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(list));
  fs.renameSync(tmp, requestsFile);
}

// Anywhere access (docuterm/MOBILE.md): this PC connects OUT to DocuGate's relay, signed in with `docugate login`.
// A phone paired here on Wi-Fi learns the room and sends the same calls through it; each still needs its pairing token.
const RELAY = process.env.DOCUGATE_RELAY || "wss://trydocugate.site/api/relay";
if (!/^[a-f0-9]{32}$/.test(config.room ?? "")) {
  config = { ...config, room: crypto.randomBytes(16).toString("hex") };
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
}
const docugateToken = () => { try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), ".docugate", "credentials.json"), "utf8")).token; } catch { return null; } };
// The room goes to phones only once the relay has let this PC in (signed in, and allowed).
let relayOn = false, relayEver = false;
const relayInfo = () => (relayEver ? { url: RELAY, room: config.room } : null);

/** A call from the relay, answered by this same server so the rules are one set. Pairing is Wi-Fi only. */
async function viaRelay(m) {
  let u;
  try { u = new URL(typeof m.path === "string" && m.path.length <= 2000 ? m.path : "/x", "http://127.0.0.1"); } catch { u = new URL("http://127.0.0.1/x"); }
  // Check the path as the server will see it: "/api/x/../pair" is "/api/pair".
  if (!u.pathname.startsWith("/api/") || u.pathname.startsWith("/api/pair")) return { status: 404, data: { error: "Not found" } };
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}${u.pathname}${u.search}`, {
      method: m.body ? "POST" : "GET",
      headers: { "content-type": "application/json", authorization: `Bearer ${String(m.token ?? "")}` },
      body: m.body ? JSON.stringify(m.body) : undefined,
    });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  } catch (e) { return { status: 502, data: { error: String(e.message ?? e) } }; }
}

/** Never throws: the Wi-Fi server must keep running whatever happens to the relay. */
function startRelay(wait = 2000) {
  const token = docugateToken();
  if (!token || typeof WebSocket !== "function") return setTimeout(startRelay, 60000); // `docugate login` may run later
  let ws, done = false, alive = true;
  const again = () => {
    if (done) return;
    done = true; relayOn = false; clearInterval(beat);
    try { ws?.close(); } catch {}
    setTimeout(() => startRelay(Math.min(wait * 2, 60000)), wait);
  };
  // A socket idle for hours behind a router can die without a close: no pong in 30s, connect again.
  const beat = setInterval(() => { if (!alive) return again(); alive = false; try { ws.send("ping"); } catch { again(); } }, 30000);
  try { ws = new WebSocket(`${RELAY}/pc?room=${config.room}`, { headers: { authorization: `Bearer ${token}` } }); }
  catch { return again(); }
  ws.onopen = () => { wait = 2000; if (!relayEver) console.log("Anywhere access is on: paired phones reach this PC off the Wi-Fi too."); relayOn = relayEver = true; };
  ws.onmessage = async (e) => {
    alive = true;
    if (e.data === "pong") return;
    let m; try { m = JSON.parse(String(e.data)); } catch { return; }
    if (typeof m?.from !== "string") return;
    const answer = await viaRelay(m);
    try { ws.send(JSON.stringify({ to: m.from, id: m.id, ...answer })); } catch {}
  };
  ws.onerror = () => {};
  ws.onclose = again;
}

const files = { "/": "index.html", "/manifest.json": "manifest.json", "/icon.svg": "icon.svg" };
const types = { ".html": "text/html; charset=utf-8", ".json": "application/manifest+json", ".svg": "image/svg+xml" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (req.method === "GET" && files[url.pathname]) {
      const f = files[url.pathname];
      res.writeHead(200, { "content-type": types[path.extname(f)], "cache-control": "no-store" });
      return res.end(fs.readFileSync(path.join(here, f)));
    }
    // Lets the app find this PC on the Wi-Fi. Says only its name.
    if (req.method === "GET" && url.pathname === "/api/hello") return json(res, 200, { app: "docugate-remote", name: NAME });
    if (req.method === "POST" && url.pathname === "/api/pair") {
      failures = failures.filter((t) => t > Date.now() - 15 * 60000);
      if (failures.length >= 10) return json(res, 429, { error: "Too many wrong passwords. Try again in 15 minutes." });
      const { password } = await body(req);
      if (!rightPassword(password)) {
        failures.push(Date.now());
        return json(res, 401, { error: "Wrong password" });
      }
      const token = crypto.randomBytes(32).toString("hex");
      sessions[hash(token)] = Date.now() + 30 * DAY;
      save();
      res.setHeader("set-cookie", `dg_remote=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${30 * 86400}`);
      return json(res, 200, { ok: true, token, machine: os.hostname(), relay: relayInfo() });
    }
    if (!url.pathname.startsWith("/api/")) return json(res, 404, { error: "Not found" });
    if (!authed(req)) return json(res, 401, { error: "Pair first" });

    if (req.method === "GET" && url.pathname === "/api/terminals") return json(res, 200, { terminals: await terminals(), relay: relayInfo() });
    if (req.method === "GET" && url.pathname === "/api/read") {
      const t = url.searchParams.get("t");
      if (!(await known(t))) return json(res, 404, { error: "No such terminal" });
      const lines = (await hc(["read", t])).replace(/\r/g, "").split("\n");
      return json(res, 200, { text: lines.slice(-400).join("\n") });
    }
    if (req.method === "GET" && url.pathname === "/api/commands") {
      const t = (await terminals()).find((x) => x.address === url.searchParams.get("t"));
      if (!t) return json(res, 404, { error: "No such terminal" });
      return json(res, 200, { commands: t.agent === "claude-code" ? slashCommands(t.cwd) : [] });
    }
    // A photo from the phone, put beside the agent's terminal; answers where it landed.
    if (req.method === "POST" && url.pathname === "/api/put") {
      const { t, name, base64 } = await body(req, 16 * 1024 * 1024);
      if (!(await known(t))) return json(res, 404, { error: "No such terminal" });
      if (typeof base64 !== "string" || !base64) return json(res, 400, { error: "No file" });
      const safe = String(name || "photo.jpg").replace(/[^\w.-]+/g, "_").slice(-80) || "photo.jpg";
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "docugate-phone-"));
      const file = path.join(dir, safe);
      try {
        fs.writeFileSync(file, Buffer.from(base64, "base64"));
        const out = JSON.parse(await hc(["put", t, file, "--json"]));
        return json(res, 200, { path: out.path });
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
    if (req.method === "POST" && url.pathname === "/api/new") {
      const { space, agent, task } = await body(req);
      if (!AGENTS.has(agent)) return json(res, 400, { error: "Pick Claude Code, Codex or a terminal" });
      if (!(await terminals()).some((t) => t.space && t.space === space)) return json(res, 404, { error: "No such space" });
      if (task !== undefined && (typeof task !== "string" || task.length > 8000)) return json(res, 400, { error: "That message is too long" });
      queueTab({ space, agent, task: task?.trim() || undefined });
      listCache.at = 0;
      return json(res, 200, { ok: true });
    }
    if (req.method === "GET" && url.pathname === "/api/usage") {
      // The Claude plan's limits, as the claude-usage mod's status line hook last saved them.
      try {
        const d = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cache", "claude-usage", "limits.json"), "utf8"));
        const win = (w) => (w && typeof w.used_percentage === "number" ? { used: w.used_percentage, resets: w.resets_at ?? null } : null);
        return json(res, 200, { session: win(d.five_hour), week: win(d.seven_day), updated: d.updated_at ?? null });
      } catch { return json(res, 200, { session: null, week: null, updated: null }); }
    }
    if (req.method === "POST" && url.pathname === "/api/close") {
      const { t } = await body(req);
      if (!(await terminals()).some((x) => x.address === t)) return json(res, 404, { error: "That terminal is gone" });
      queueTab({ kind: "close", terminal: t }); // Herdr closes its pane too, which hc kill alone would leave
      listCache.at = 0;
      return json(res, 200, { ok: true });
    }
    if (req.method === "POST" && url.pathname === "/api/send") {
      const { t, text, force } = await body(req);
      if (!(await known(t))) return json(res, 404, { error: "No such terminal" });
      if (typeof text !== "string" || !text.trim() || text.length > 8000) return json(res, 400, { error: "Empty or too long" });
      // force: the agent shows a question and the person is typing their own answer into it.
      await hc(["send", ...(force === true ? ["--force"] : []), t, text]);
      return json(res, 200, { ok: true });
    }
    if (req.method === "POST" && url.pathname === "/api/keys") {
      const { t, keys } = await body(req);
      if (!(await known(t))) return json(res, 404, { error: "No such terminal" });
      if (!Array.isArray(keys) || !keys.length || keys.length > 8 || !keys.every((k) => KEYS.has(k))) return json(res, 400, { error: "Key not allowed" });
      await hc(["keys", t, ...keys]);
      return json(res, 200, { ok: true });
    }
    if (req.method === "POST" && url.pathname === "/api/interrupt") {
      const { t } = await body(req);
      if (!(await known(t))) return json(res, 404, { error: "No such terminal" });
      await hc(["interrupt", t]);
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: "Not found" });
  } catch (e) {
    json(res, 500, { error: String(e.message ?? e) });
  }
}).listen(PORT, "0.0.0.0", () => {
  const ips = lanIps();
  console.log(`DocuGate Remote is running as "${NAME}". In the app, tap Connect your PC and pick it.`);
  console.log(`  (in a browser on the same Wi-Fi: ${ips.map((ip) => `http://${ip}:${PORT}`).join("  ")})`);
  console.log("Anyone on this Wi-Fi with your password can talk to your agents. Ctrl+C stops it.");
  console.log(`Paired phones stay paired for 30 days. To unpair them all, delete ${store}`);
  if (!docugateToken()) console.log("Away from this Wi-Fi too: run `docugate login` on this PC.");
  startRelay();
});
