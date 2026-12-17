import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView } from "gpui-base";
import { spaces, focused, exec, hc, agents, terminals, panes, readTextFile, writeTextFile, watchFolder, theme, checking, run, notify, nextCommand, appHome, window, openOverlay } from "herdr";
import { parseGoals, parseChecks, renderChecks, parseIdeas, envFiles, dueAt, DAY, parseMap, parseCard, actionNames, parseRuns } from "./goals.js";
import { PRIORITISE, WRITE_DOCS, CHECK_IDEA, CHECK_KINDS, checkPrompt, setUpFiles, starterFile, ADD_IDEA, AUDIT_IDEAS, FIND_LEAKS, SAVE_ACTION } from "./prompt.js";

// Herdr opened from the app menu may lack nvm's PATH: use the Node the installer ran with.
let nodeP; const node = () => nodeP ??= readTextFile(`${appHome()}/data/docugate/node-path`).then((p) => p?.trim() || "node").catch(() => "node");

// Checks the Code quality tab can schedule. The schedule is personal: it lives in this mod's storage, per project.
const CHECKS = CHECK_KINDS;
const PERIODS = ["off", "daily", "weekly", "monthly"];
const today = () => new Date().toDateString();
// What picks an agent's last chat back up in its folder, by the app it reports (OSC 7501).
const RESUME = { "claude-code": "claude --continue", codex: "codex resume --last" };
const enabled = (key) => localStorage.getItem(key) !== "off";

// Herdr starts the agent through the shell. Windows PowerShell 5.1 (and pwsh in Legacy mode) drops a bare "
// from a program's argument, so a prompt holding quotes (checks.md items) arrived cut. Escape " the way the
// C runtime reads it back. pwsh 7.3+ in Standard or Windows mode quotes correctly, so leave it alone.
// Same fix as docugate-chrome/main.js.
let legacyQuoting;
const shellDropsQuotes = () => window()?.platform !== "windows" ? Promise.resolve(false)
  : (legacyQuoting ??= exec("pwsh", ["-NoProfile", "-Command", "$PSNativeCommandArgumentPassing"], { timeout: 5000 })
    .then((r) => r.code !== 0 || /legacy/i.test(r.stdout ?? ""), () => true));
const escapeQuotes = (s) => s.replace(/(\\*)"/g, (_, bs) => `${bs}${bs}\\"`).replace(/(\\+)$/, "$1$1");
/** Claude in plan mode in a new tab, its first message whole. */
// open_url refuses mailto:, so the system's opener gets it, as Files' Reveal does.
const feedback = (section) => { const platform = window()?.platform, url = `mailto:support@itkgrp.com?subject=${encodeURIComponent(`DocuGate ${section}`)}`;
  return exec(platform === "windows" ? "explorer" : platform === "macos" ? "open" : "xdg-open", [url]).catch(() => null); };
// Token savers: skills with a published measurement. The prompt is pasted into Claude Code to install one.
const SAVERS = [{ id: "ponytail", name: "Ponytail", does: "Makes the agent write the least code that fully solves the task.",
  saving: "−45% output tokens", source: "Its benchmark: 39 tasks × 5 runs, Opus 5.5, vs no skill (2026-10-07)",
  url: "https://github.com/DietrichGebert/ponytail/blob/09c434ab73ca43761c5d8b0c5d341926c2fba710/benchmarks/results/2026-10-07-agentic.md",
  prompt: "Install the ponytail plugin for Claude Code, only from DietrichGebert/ponytail on GitHub. Run `claude plugin marketplace add DietrichGebert/ponytail`, then `claude plugin install ponytail@ponytail`. If those commands fail, tell me to type `/plugin marketplace add DietrichGebert/ponytail` and `/plugin install ponytail@ponytail` myself. Then tell me to restart Claude Code." }];
// Tools: Claude Code plugins installed with one click (`claude plugin`), each with how to use it once it is in.
const TOOLS = [
  { id: "caveman", name: "Caveman", repo: "JuliusBrussee/caveman", plugin: "caveman@caveman",
    does: "Your agent answers short, like a caveman. Code stays exact. Fewer tokens to read and pay for.",
    use: [["/caveman", "turn it on in a chat"], ["/ultracave", "even shorter"], ["normal mode", "say it to turn it off"]] },
  { id: "humanizer", name: "Humanizer", repo: "blader/humanizer", plugin: "humanizer@humanizer",
    does: "Rewrites text so it stops sounding like AI: posts, docs, emails, READMEs.",
    use: [["Humanize this: <text>", "rewrite pasted text"], ["Humanize the prose in docs/post.md", "fix a file"], ["/humanizer", "the same, as a command"]] },
];
const short = (n) => Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);

async function openClaude(name, folder, task) {
  run("tab.new", { name, folder, argv: ["claude", "--permission-mode", "plan"], task: (await shellDropsQuotes()) ? escapeQuotes(task) : task });
}

// The focused pane's folder (else its space's), and the machine it is on.
function location() {
  const f = focused();
  const space = f && spaces().find((s) => s.id === f.space);
  return { cwd: f?.cwd ?? space?.folder ?? null, on: space?.machine ?? null };
}

export default class DocuGate extends View {
  init(_props, cx) {
    this.key = null;   // cwd + machine we last loaded for
    this.root = null;  // the repo root holding goals.md
    this.goals = null; // parsed goals.md, or null when there is none
    this.features = null; // parsed features.md, the same way
    this.watch = null;
    this.checksText = null; // checks.md as read, or null when the project has none
    this.adding = InputState.new({ placeholder: "Add something to check, then Enter" });
    this.adding.on("submit", (_e, cx) => { this.addItem(this.adding.value()).then(() => cx.notify()); });
    this.alarmName = InputState.new({ placeholder: "Name, e.g. STRIPE_LIVE_KEY, then Enter" });
    this.alarmName.on("submit", (_e, cx) => { this.addAlarm(this.alarmName.value(), cx); });
    this.follow(cx);
    if (checking()) return;
    this.refreshAlarms(cx);
    // Cheap: only compares the focused folder; exec runs when it changes.
    this.started = Date.now();
    cx.timer.every(1000, (cx) => {
      this.follow(cx);
      this.reopenAgents();
      this.sideAgents();
      // Memory's timeline: on opening it, then every 30s while it is open.
      if (localStorage.getItem("tab") === "memory" && (this.activityRoot !== this.root || Date.now() - (this.activityAt ?? 0) > 30_000)) this.loadActivity(cx);
      if (localStorage.getItem("tab") === "memory" && localStorage.getItem("memory-tab") === "map" && this.graph?.root !== this.root && !this.graphBusy) this.mindmap("status", cx);
      // Token savers: on opening it, then every 5 min while it is open (cached logs make it cheap).
      if (localStorage.getItem("tab") === "savers" && Date.now() - (this.saversAt ?? 0) > 300_000) this.loadSavers(cx);
      // Tools: which are installed, on opening it, then every minute while it is open.
      if (localStorage.getItem("tab") === "tools" && Date.now() - (this.toolsAt ?? 0) > 60_000) this.loadTools(cx);
      // While signing in, pick up the link the helper left, for "Copy the link".
      if (this.loggingIn && !this.loginLink) readTextFile(`${appHome()}/data/docugate/login-link.txt`).then((l) => { if (l && this.loggingIn) { this.loginLink = l.trim(); cx.notify(); } }).catch(() => {});
    });
    // The schedule: timers only run while Herdr is open, so on open anything overdue shows at once.
    cx.timer.every(60_000, (cx) => { this.remind(); this.refreshAlarms(cx); this.checkUpdate(cx); });
    this.checkUpdate(cx);
    // A click on a reminder sends "docugate.run-<check>": open the agent and count it as run.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        const check = CHECKS.find((k) => c === `run-${k.id}`);
        if (check) this.runCheck(check);
        cx.notify();
      }
    });
  }

  // A reboot loses the core's terminals: each comes back as a shell in its folder, same address, and
  // its program never runs again. Remember every agent; once at start, one back as a plain shell (no
  // status, not an agent) gets its last chat resumed. A pane closed on purpose ends its terminal and
  // an agent quit in its shell drops off the list, so neither comes back.
  reopenAgents() {
    const live = agents(), all = terminals();
    if (!this.reopened) {
      // Wait for the core to list its terminals and report statuses after a plain app restart.
      if (!all.length || Date.now() - this.started < 5000) return;
      this.reopened = true;
      const saved = JSON.parse(localStorage.getItem("agents-open") ?? "{}");
      if (enabled("reopen-agents")) for (const [address, app] of Object.entries(saved)) {
        const t = all.find((x) => x.address === address && x.state === "live");
        if (t && !t.status && !live.some((a) => a.address === address)) hc(["send", address, RESUME[app]]);
      }
    }
    // Local, top-level agents only: hc send here can't reach another machine, and a sub-agent's parent restarts it.
    const now = Object.fromEntries(live.filter((a) => RESUME[a.app] && !a.address.includes("/")
      && !all.find((t) => t.address === a.address)?.parent).map((a) => [a.address, a.app]));
    const text = JSON.stringify(now);
    if (text !== this.agentsText) localStorage.setItem("agents-open", this.agentsText = text);
  }

  // Sub-agents beside the chat: a new live sub-agent of an agent on screen opens in one column right
  // of it (attached with hc attach), stacked; the parent keeps the wider side. Its pane closes when it ends.
  sideAgents() {
    if (!enabled("side-agents")) return;
    const all = terminals(), ps = panes();
    this.sided ??= new Set(all.filter((t) => t.parent).map((t) => t.address)); // not the ones already running at start
    for (const k of all) {
      if (!k.parent || k.state !== "live" || k.address.includes("/") || this.sided.has(k.address)) continue;
      this.sided.add(k.address);
      if (ps.some((p) => p.terminal === k.address)) continue; // already kept in a pane
      let up = k.parent, host = null; // its nearest ancestor with a pane
      while (up && !(host = ps.find((p) => p.terminal === up && !this.side(all, p)))) up = all.find((t) => t.address === up)?.parent;
      if (!host) continue;
      const column = ps.filter((p) => p.tab === host.tab && this.side(all, p));
      const argv = ["hc", "attach", k.address];
      if (column.length) run("pane.split", { direction: "down", pane: column[column.length - 1].pane, argv });
      else {
        run("pane.split", { direction: "right", pane: host.pane, argv });
        // shortcut: a fixed 220px, since panes() has no widths; size it by the window when Herdr reports one.
        run("pane.resize", { direction: "right", pane: host.pane, px: 220 });
      }
    }
  }

  // A pane this mod opened for a sub-agent: its terminal runs hc attach.
  side(all, p) {
    const argv = all.find((t) => t.address === p.terminal)?.argv ?? [];
    return /(^|[\\/])hc(\.exe)?$/.test(argv[0] ?? "") && argv[1] === "attach";
  }

  store(key, value) {
    const k = `${key}:${this.root ?? ""}`;
    if (value === undefined) return localStorage.getItem(k);
    localStorage.setItem(k, String(value));
  }

  every(check) { return this.store(`every-${check.id}`) ?? check.every; }
  lastRun(check) { return Number(this.store(`last-${check.id}`)) || 0; }
  hour() { return Number(localStorage.getItem("hour") ?? 17); }

  // What a check looks for: its list in checks.md, else the starting list.
  items(check) { return parseChecks(this.checksText ?? "")[check.label] ?? check.items; }

  async saveItems(check, items) {
    const lists = Object.fromEntries(CHECKS.map((c) => [c.label, this.items(c)]));
    const extra = parseChecks(this.checksText ?? ""); // checks someone added by hand stay
    const text = renderChecks({ ...extra, ...lists, [check.label]: items });
    try { await writeTextFile(`${this.root}/checks.md`, text, this.checksText); this.checksText = text; }
    catch { this.note = "checks.md changed on disk; try again."; }
  }

  async addItem(value) {
    const check = CHECKS.find((c) => c.id === this.openCheck), item = value.trim();
    if (!check || !item || !this.root || location().on) return;
    this.adding.set_value("");
    await this.saveItems(check, [...this.items(check), item]);
  }

  // Leak alarm keys go through alarms.mjs: it holds the sign-in and the keys, and prints only names and last 4.
  async alarms(...args) {
    try {
      // Sign-in waits for the browser, up to 5 minutes; everything else is quick.
      const r = await exec(await node(), [`${appHome()}/mods/docugate/alarms.mjs`, ...args], { timeout: args[0] === "login" ? 320000 : 20000 });
      return JSON.parse(r.stdout.trim().split(/\r?\n/).pop() || "{}");
    } catch { return { error: "helper_failed" }; }
  }

  // Installed packs don't update themselves: once a day, compare ours with the one on GitHub and offer the update.
  checkUpdate(cx) {
    const last = Number(localStorage.getItem("update-checked") ?? 0);
    if (Date.now() - last < 86_400_000 && this.updateChecked) return;
    this.updateChecked = true; localStorage.setItem("update-checked", String(Date.now()));
    Promise.all([readTextFile(`${appHome()}/mods/docugate/VERSION`).catch(() => null), this.alarms("latest")]).then(([mine, r]) => {
      const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
      this.version = mine?.trim() ?? null; this.latest = r.version ?? null;
      this.update = r.version && mine && newer(r.version, mine.trim()) ? r.version : null;
      // Update automatically is on unless switched off in Settings.
      if (this.update && localStorage.getItem("auto-update") !== "off") this.runUpdate(cx);
      cx.notify();
    });
  }

  runUpdate(cx) {
    if (this.updating) return;
    this.updating = true; this.updateNote = null; cx.notify();
    this.alarms("update").then((r) => {
      this.updating = false;
      this.updateNote = r.ok ? `Updated to ${this.update}. Restart Herdr if anything looks unchanged.` : "The update failed. Try again from Settings.";
      if (r.ok) { this.version = this.update; this.update = null; }
      cx.notify();
    });
  }

  refreshAlarms(cx) {
    return this.alarms("status").then(async (r) => {
      this.signedIn = r.signedIn; this.alarmList = this.signedIn ? await this.alarms("list") : null;
      // Who is signed in, for the profile button; the picture is fetched once per start.
      if (this.signedIn && !this.me) { const m = await this.alarms("me", `${appHome()}/data/docugate`); this.me = m.user ?? null; if (m.error === "signed_out") this.signedIn = false; }
      if (!this.signedIn) this.me = null;
      if (this.signedIn && localStorage.getItem("tab") === "settings" && !this.ws && !this.wsBusy) this.loadWorkspace(cx);
      cx.notify();
    });
  }

  // Starter files, at once. Never overwrites: a file that exists by now is left as it is.
  createFiles(files, cx) {
    const root = this.root, project = root.split(/[\\/]/).pop();
    Promise.all(files.map(async (f) => {
      const there = await readTextFile(`${root}/${f}`).catch(() => null);
      if (there == null) await writeTextFile(`${root}/${f}`, starterFile(f, project), null);
    })).then(() => this.load(root, null)).then(() => { this.setupNote = null; cx.notify(); },
      () => { this.setupNote = "Could not write the files here."; cx.notify(); });
  }

  // Settings: which space (in which workspace) each folder of this repo feeds, and what kind of codebase it is.
  loadWorkspace(cx) {
    if (!this.root || location().on) return;
    this.wsBusy = true;
    this.alarms("workspace", this.root).then((r) => { this.ws = r; this.wsBusy = false; this.wsPick = null; cx.notify(); });
  }

  connectFolder(path, type, spaceId, cx) {
    this.wsNote = null; this.wsSaving = path; cx.notify();
    this.alarms("connect", this.root, path, type, spaceId ?? "none").then((r) => {
      this.wsSaving = null;
      this.wsNote = r.ok ? `Saved ${path || "the whole repo"}.` : `Could not save (${r.error}).`;
      this.loadWorkspace(cx);
    });
  }

  startLogin(cx) {
    if (this.loggingIn) return;
    this.loggingIn = true; this.loginNote = null; cx.notify();
    this.loginLink = null; this.loginCopied = false;
    this.alarms("login", `${appHome()}/data/docugate`).then((r) => {
      this.loggingIn = false; this.loginLink = null;
      this.loginNote = r.ok ? null : r.error === "timed_out" ? "The sign-in timed out. Try again." : "Could not sign in. Try again.";
      return this.refreshAlarms(cx);
    });
  }

  addAlarm(value, cx) {
    const name = value.trim().toUpperCase(), file = this.openEnv;
    if (!name || !file || !this.root || location().on || this.alarmBusy) return;
    this.alarmBusy = true; this.alarmNote = null; cx.notify();
    this.alarms("add", this.root, file, name).then((r) => {
      const why = { name_taken: `${name} is already in ${file}.`, invalid_name: "Use capitals, digits and _ (like STRIPE_LIVE_KEY).", public_name: "That name would end up in a public build, or our own CLI reads it. Pick another.",
        signed_out: "Sign in to DocuGate first.", alarm_limit: "You have 20 alarm keys, the most there can be.", write_failed: "Could not write the file, so the key was deleted again.", no_file: `${file} is gone.` };
      this.alarmNote = r.ok ? `Added ${name} to ${file}. Commit nothing: it stays as secret as the keys beside it.` : why[r.error] ?? `Could not add it (${r.error}).`;
      if (r.ok) this.alarmName.set_value("");
      this.alarmBusy = false;
      return this.refreshAlarms(cx);
    });
  }

  runCheck(check) {
    if (!this.root) return;
    this.store(`last-${check.id}`, Date.now());
    openClaude(check.label, this.root, checkPrompt(check, this.items(check)));
  }

  // One notification a day per overdue check; clicking it opens the agent. It never starts one by itself.
  remind() {
    if (!this.root || location().on) return;
    for (const check of CHECKS) {
      const due = dueAt(this.every(check), this.lastRun(check), this.hour());
      if (due == null || Date.now() < due || this.store(`told-${check.id}`) === today()) continue;
      this.store(`told-${check.id}`, today());
      notify({ title: `${check.label} is due`, body: "Click to open it in plan mode: it reports first and changes nothing.", level: "info",
        action: { name: `docugate.run-${check.id}` } });
    }
  }

  follow(cx) {
    const { cwd, on } = location();
    const key = `${on ?? ""}|${cwd ?? ""}`;
    if (key === this.key) return;
    this.key = key;
    this.watch?.cancel();
    this.watch = null;
    cx.spawn(async (cx) => {
      let root = cwd;
      if (cwd) {
        try {
          const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
          if (r.stdout.trim()) root = r.stdout.trim();
        } catch {} // not a repo, or git missing: look in the folder itself
      }
      if (this.key !== key) return;
      this.root = root;
      this.ws = null; this.wsPick = null; this.wsType = null; // another project: its own spaces and folders
      await this.load(root, on);
      if (localStorage.getItem("tab") === "settings") this.loadWorkspace(cx);
      cx.notify();
      // shortcut: remote spaces load on focus only (watchFolder is local), poll them if people need it.
      if (!root || on || checking()) return;
      const norm = (p) => p.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();
      while (this.key === key) {
        const w = (this.watch = watchFolder(root));
        let paths;
        try { paths = await w; } catch { return; }
        if (this.key !== key) return;
        if (paths.some((p) => /(goals|features|checks|ideas)\.md$/i.test(p) || norm(p) === norm(root))) {
          await this.load(root, on);
          cx.notify();
        }
      }
    });
  }

  async load(root, on) {
    const read = async (name) => {
      if (!root) return null;
      try {
        const text = await readTextFile(`${root}/${name}`, { on });
        return text == null ? null : parseGoals(text);
      } catch { return null; }
    };
    const raw = async (name) => { if (!root) return null; try { return await readTextFile(`${root}/${name}`, { on }); } catch { return null; } };
    let ideas;
    [this.goals, this.features, this.checksText, ideas] = await Promise.all([read("goals.md"), read("features.md"), raw("checks.md"), raw("ideas.md")]);
    this.ideas = ideas == null ? null : parseIdeas(ideas);
    // Agent kit: the project map and the saved actions (cards named by actions/INDEX.md), with this computer's runs.
    const [map, index, log] = await Promise.all([raw(".docugate/map.md"), raw("actions/INDEX.md"), raw(".docugate/local/actions-log.jsonl")]);
    this.map = map == null ? null : parseMap(map);
    this.actions = index == null ? null
      : (await Promise.all(actionNames(index).map(async (name) => ({ name, ...parseCard(await raw(`actions/${name}.md`) ?? "") }))));
    this.runs = parseRuns(log ?? "");
    this.env = await this.scanEnv(root, on);
  }

  // .env files by git state. Reads names only, never a file's contents. --directory keeps git out of node_modules.
  async scanEnv(root, on) {
    if (!root) return null;
    const git = async (...args) => { try { const r = await exec("git", args, { cwd: root, on, timeout: 5000 }); return r.code === 0 ? r.stdout : null; } catch { return null; } };
    const spec = ":(glob)**/.env*";
    const [tracked, open, ignored] = await Promise.all([
      git("ls-files", "-c", "--", spec), git("ls-files", "-o", "--exclude-standard", "--", spec),
      git("ls-files", "-o", "-i", "--exclude-standard", "--directory", "--", spec)]);
    if (tracked == null) return null; // not a git repo
    const found = envFiles({ tracked, open: open ?? "", ignored: ignored ?? "" });
    const history = [];
    for (const f of found.filter((f) => f.state !== "tracked"))
      if ((await git("log", "--all", "--format=%h", "-1", "--", f.path))?.trim()) history.push(f.path);
    return envFiles({ tracked, open: open ?? "", ignored: ignored ?? "", history });
  }

  async close() { this.watch?.cancel(); }

  // A section that throws must not take the panel with it: Herdr's own error banner covers the header and
  // its back button. Show the header, so Back still works, and the error below it.
  render() {
    try { return this.view(); } catch (e) {
      const t = theme();
      return v_flex().id("root").size_full().bg(t.surface).rounded(10).border_1().border_color(t.border).px(12).py(8).gap(12)
        .child(h_flex().items_center().gap(6).h(28)
          .child(div().id("home").size(24).flex().items_center().justify_center().rounded(6).hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { localStorage.setItem("tab", "home"); cx.notify(); })
            .child(svg("mods/docugate/back.svg").size(14).text_color(t.muted)))
          .child(div().flex_1().text_size(14).font_semibold().text_color(t.foreground).child("Docu tabs")))
        .child(div().text_size(12).text_color(t.muted).child("This section could not be shown. Go back and open it again; if it keeps failing, send us the line below."))
        .child(div().p(8).rounded(8).bg(t.background).text_size(11).text_color(t.error ?? t.accent).child(String(e?.message ?? e)));
    }
  }

  view() {
    const t = theme();
    const icon = (name, color, size = 14) => svg(`mods/docugate/${name}.svg`).size(size).flex_none().text_color(color);
    const iconButton = (key, el, onClick) => div().id(key).size(24).flex().items_center().justify_center().rounded(6)
      .hover((s) => s.bg(t.hover)).on_click(onClick).child(el);
    // The same card as the terminal and Files panes beside it.
    const card = (el) => el.size_full().bg(t.surface).rounded(10).border_1().border_color(t.border);
    const local = !!this.root && !location().on;
    const ask = (name, task) => openClaude(name, this.root, task);
    const button = (key, label, onClick, tip) => div().id(key).h(26).px(10).flex().items_center().rounded(6)
      .border_1().border_color(t.border).text_size(12).text_color(t.foreground)
      .hover((st) => st.bg(t.hover)).on_click(onClick)
      .tooltip(tip ?? "Opens Claude in plan mode: it reports first and changes nothing until you approve").child(label);
    const buttons = (list) => !local ? null : h_flex().gap(6).flex_wrap().children(list.map(([key, label, task]) => button(key, label, () => ask(label, task))));

    // A home list of sections; each opens full-panel with a back arrow. New sections are new rows, not narrower tabs.
    const SECTIONS = [["goals", "Goals"], ["features", "Features"], ["quality", "Code quality"], ["ideas", "Ideas"], ["leaks", "Leak alarms"],
      ["harness", "Harness"], ["memory", "Memory"], ["tools", "Tools"], ["savers", "Token savers"]];
    // The agent kit: the team's vetted, pinned picks (stack.md), one group each. Not built yet; the rows say so.
    const KIT = {
      harness: ["How your agents work: harnesses, skills, design skills", "Skills and harnesses like superpowers, GStack, Taste skill and Anthropic's skills"],
      memory: ["Context shared with your team, not just your sessions", "Shared goals, features and docs today; session memory tools listed beside them"],
      tools: ["Caveman, Humanizer: one click to install", "Skills for Claude Code, installed with one click"],
      savers: ["Skills proven to cut tokens, and what they saved you", "Skills with a published measurement, and what each saved you"],
    };
    const tab = SECTIONS.some(([k]) => k === localStorage.getItem("tab")) || localStorage.getItem("tab") === "settings" ? localStorage.getItem("tab") : "home";
    const setTab = (name, cx) => { localStorage.setItem("tab", name); cx.notify(); };
    const overdue = CHECKS.filter((c) => { const d = dueAt(this.every(c), this.lastRun(c), this.hour()); return d != null && Date.now() >= d; });
    const title = tab === "settings" ? "Settings" : SECTIONS.find(([k]) => k === tab)?.[1];

    const head = h_flex().items_center().gap(6).h(28)
      .child(tab === "home"
        ? div().pr(2).child(icon("mark", t.foreground, 18))
        : iconButton("home", icon("back", t.muted), (_e, cx) => { if (tab === "quality" && this.qualitySettings) this.qualitySettings = false; else setTab("home", cx); cx.notify(); }).tooltip("Back"))
      .child(div().flex_1().text_size(14).font_semibold().text_color(t.foreground).child(tab === "quality" && this.qualitySettings ? "When checks run" : title ?? "Docu tabs"))
      .when(tab === "home", (el) => el.child(iconButton("open-settings", icon("cog", t.muted, 14), (_e, cx) => { this.loadWorkspace(cx); setTab("settings", cx); }).tooltip("Settings")))
      .when(tab === "quality", (el) => el.child(iconButton("settings", icon("cog", this.qualitySettings ? t.foreground : t.muted, 14),
        (_e, cx) => { this.qualitySettings = !this.qualitySettings; cx.notify(); }).tooltip("When checks run")))
      .child(iconButton("collapse", icon("sidebar", t.muted, 14), () => run("layout.hide", { id: "panel" })).tooltip("Close the side panel (Alt+G)"));
    const page = (...children) => card(v_flex().id("root")).px(12).py(8).gap(12).overflow_y_scrollbar().child(head).children(children.filter(Boolean));

    // No DocuGate account on this computer: the sign-in card, nothing else. Unknown (still checking) shows the panel.
    if (this.signedIn === false && tab !== "settings") return page(this.signIn(t));

    // First run: no goals.md and no features.md here. One screen sets up whichever files are picked.
    // Only in a real project (a git repo), and not once skipped there.
    // Opt-in: shown only after Set up is clicked, never on its own.
    if (local && this.setupOpen && !this.goals && !this.features) {
      const FILES = ["goals.md", "features.md", "DESIGN.md"];
      const about = { "goals.md": "What the team and its agents work toward", "features.md": "What each feature does and what is left", "DESIGN.md": "One look: colours, type, one icon and UI library" };
      const picked = this.picked ?? (this.picked = new Set(FILES));
      return page(v_flex().gap(10).pt(16).px(4)
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Set up this project"))
        .child(div().text_size(12).text_color(t.muted).child(`${this.root.split(/[\\/]/).pop()}: pick the files. They are made at once, with a starting shape you fill in.`))
        .children(FILES.map((f) => h_flex().id(`pick-${f}`).gap(10).p(8).items_start().rounded(8).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { picked.has(f) ? picked.delete(f) : picked.add(f); cx.notify(); })
          .child(div().pt(1).child(icon(picked.has(f) ? "done" : "open", picked.has(f) ? t.accent : t.dim)))
          .child(v_flex().gap(2).child(div().text_size(13).text_color(t.foreground).child(f)).child(div().text_size(12).text_color(t.muted).child(about[f])))))
        .child(h_flex().id("set-up").mt(6).h(32).px(14).items_center().justify_center().rounded(8)
          .bg(picked.size ? t.solid : t.raised).text_color(picked.size ? t.solid_foreground : t.dim).text_size(13).font_semibold()
          .on_click((_e, cx) => { if (picked.size) this.createFiles(FILES.filter((f) => picked.has(f)), cx); })
          .child(picked.size ? `Create ${picked.size === 1 ? [...picked][0] : `${picked.size} files`}` : "Pick a file"))
        .child(h_flex().gap(14).pt(2).justify_center()
          .child(div().id("fill-claude").text_size(12).text_color(t.muted).hover((st) => st.text_color(t.foreground))
            .on_click(() => { if (picked.size) ask("Set up project", setUpFiles(FILES.filter((f) => picked.has(f)))); })
            .tooltip("Claude reads the code and drafts them in plan mode. Slower, fuller.").child("Write them with Claude"))
          .child(div().id("skip-setup").text_size(12).text_color(t.muted).hover((st) => st.text_color(t.foreground))
            .on_click((_e, cx) => { this.setupOpen = false; cx.notify(); }).child("Not now")))
        .when(!!this.setupNote, (el) => el.child(div().text_size(12).text_color(t.accent).child(this.setupNote))));
    }

    if (tab === "home") {
      const left = (file) => (file?.goals ?? []).flatMap((g) => g.criteria).filter((c) => !c.done).length;
      const nowGoal = this.goals?.goals.find((g) => g.criteria.some((c) => !c.done));
      const exposed = (this.env ?? []).filter((f) => f.state !== "ignored" || f.history).length;
      const firedKeys = (this.alarmList?.alarms ?? []).filter((a) => a.fired).length;
      const warn = (key) => (key === "quality" && overdue.length > 0) || (key === "leaks" && (exposed > 0 || firedKeys > 0));
      const leakSummary = (env) => env == null ? "Not a git repo" : !env.length ? "No .env files found"
        : exposed ? `${exposed} .env file${exposed > 1 ? "s" : ""} exposed` : `${env.length} .env file${env.length > 1 ? "s" : ""}, all ignored by git`;
      const about = {
        goals: !this.goals ? "Not set up" : nowGoal ? `Now: ${nowGoal.title}` : "All done",
        features: !this.features ? "Not set up" : `${this.features.goals.length} features, ${left(this.features)} items left`,
        quality: overdue.length ? `${overdue.map((c) => c.label).join(", ")} due` : "Nothing due",
        harness: !this.actions ? "Saved actions: not set up" : `${this.actions.length} saved action${this.actions.length === 1 ? "" : "s"} agents run instead of redoing work`,
        memory: "What your agents did here, step by step",
        tools: KIT.tools[0], savers: KIT.savers[0],
        leaks: firedKeys ? `${firedKeys} alarm key${firedKeys > 1 ? "s" : ""} fired: rotate now` : leakSummary(this.env),
        ideas: !this.ideas ? "Not set up" : this.ideas.ranked.length ? `${this.ideas.ranked.length} ranked · top: ${this.ideas.ranked[0].idea}` : "No ideas yet",
      };
      const row = ([key, label]) => h_flex().id(`go-${key}`).h(52).px(10).gap(10).items_center().rounded(8)
        .hover((st) => st.bg(t.hover)).on_click((_e, cx) => setTab(key, cx))
        .child(div().size(30).rounded(8).bg(t.background).flex().items_center().justify_center().flex_none()
          .child(icon(`s-${key}`, KIT[key] ? t.muted : t.foreground, 15)))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(13).font_semibold().text_color(t.foreground).child(label))
          .child(div().truncate().text_size(12).text_color(warn(key) ? t.accent : t.muted).child(about[key])))
        .when(warn(key), (el) => el.child(div().size(6).rounded(3).bg(t.accent)))
        .child(icon("chevron", t.dim, 12));
      const group = (title) => div().pt(10).pb(4).px(10).text_size(11).font_semibold().text_color(t.dim).child(title);
      return page(v_flex().gap(2)
        .when(!!this.update, (el) => el.child(h_flex().gap(10).p(10).mb(4).items_center().rounded(8).bg(t.background).border_1().border_color(t.accent)
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(div().text_size(13).font_semibold().text_color(t.foreground).child(`DocuGate ${this.update} is out`))
            .child(div().text_size(12).text_color(t.muted).child("Updates replace only DocuGate's own files.")))
          .child(div().id("update").h(28).px(12).flex().items_center().rounded(6).bg(t.solid).text_color(t.solid_foreground).text_size(12).font_semibold()
            .hover((st) => st.opacity(0.9)).on_click((_e, cx) => this.runUpdate(cx)).child(this.updating ? "Updating..." : "Update"))))
        .child(group("This project")).children(SECTIONS.filter(([k]) => !KIT[k]).map(row))
        .child(group("Agent kit")).children(SECTIONS.filter(([k]) => KIT[k]).map(row)));
    }

    if (tab === "settings") return page(this.settings(t, image));
    if (tab === "memory") return page(this.memoryView(t));
    if (tab === "harness") return page(buttons([["save-action", "Save an action", SAVE_ACTION]]), this.harnessView(t));
    if (tab === "savers") return page(this.saversView(t));
    if (tab === "tools") return page(this.toolsView(t));
    if (KIT[tab]) return page(v_flex().gap(10).p(12).rounded(8).bg(t.background)
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child("Coming soon"))
      .child(div().text_size(12).text_color(t.muted).child(KIT[tab][1]))
      .child(div().text_size(12).text_color(t.muted).child("Your team picks them once in stack.md; everyone gets the same, each pinned and checked before it runs.")));

    if (tab === "quality") return page(this.quality(t, icon, buttons, overdue));
    if (tab === "leaks") return page(buttons([["find-leaks", "Find leaked keys", FIND_LEAKS]]), this.leaksView(t, icon));
    if (tab === "ideas") return page(buttons([["add-idea", "Add an idea", ADD_IDEA], ["audit-ideas", "Audit ideas", AUDIT_IDEAS]]), this.ideasView(t, icon));

    const features = tab === "features";
    const goals = (features ? this.features : this.goals)?.goals ?? [];
    const actions = features
      ? buttons([["idea", "Check an idea", CHECK_IDEA], ["docs", "Write the docs", WRITE_DOCS]])
      : goals.length > 1 ? buttons([["prioritise", "Prioritise", PRIORITISE]]) : null;

    if (goals.length === 0) {
      return page(v_flex().gap(6).pt(32).px(8).items_center()
        .child(image("mods/docugate/empty.svg").w(168).h(128))
        .child(div().pt(14).text_size(15).font_semibold().text_color(t.foreground)
          .child(!this.root ? "No project focused" : features ? "Describe your features" : "Give your agents a goal"))
        .child(div().text_size(12).text_color(t.muted).text_center()
          .child(!this.root ? `Click a terminal in a project to see its ${tab}.`
            : features ? "What each feature is for, what it does and what is left to build, in one features.md."
            : "Every person and agent here works toward the same goals.md."))
        .when(local, (el) => el.child(h_flex().id("set-up").mt(14).h(32).px(14).gap(6).items_center().rounded(8)
          .bg(t.solid).text_color(t.solid_foreground).text_size(13).font_semibold()
          .hover((st) => st.opacity(0.9))
          // Makes the starter file at once, no agent: you fill it in.
          .on_click((_e, cx) => { if (!this.goals && !this.features) { this.setupOpen = true; cx.notify(); } else this.createFiles([features ? "features.md" : "goals.md"], cx); })
          .child(`Set up ${tab}`))));
    }

    const count = (g) => [g.criteria.filter((c) => c.done).length, g.criteria.length];
    const state = (g) => { const [d, n] = count(g); return n > 0 && d === n ? "done" : d > 0 ? "part" : "open"; };
    const tone = (s) => (s === "done" ? t.done : s === "part" ? t.accent : t.dim);
    const text = (c) => c.text.replace(/\s*Evidence:.*$/i, ""); // evidence stays in the file
    const toggle = (key) => (_e, cx) => { this.open = { ...this.open, [key]: !this.open?.[key] }; cx.notify(); };
    const criteriaList = (g, key) => v_flex().gap(6).pl(22).children(g.criteria.map((c, j) =>
      h_flex().id(`${key}-c${j}`).gap(8).items_start()
        .child(div().pt(1).child(icon(c.done ? "done" : "open", c.done ? t.done : t.dim, 12)))
        .child(div().flex_1().min_w(0).text_size(12).text_color(c.done ? t.muted : t.foreground).child(text(c)))));
    const all = goals.flatMap((g) => g.criteria);
    const summary = div().text_size(12).text_color(t.muted)
      .child(`${all.filter((c) => c.done).length} of ${all.length} done across ${goals.length} ${features ? "features" : "goals"}`);

    // Features: every feature in file order; open one for its objective, status and checklist.
    if (features) {
      return page(actions, summary, v_flex().gap(2).children(goals.map((g, i) => {
        const s = state(g), [d, n] = count(g), key = `f${i}`, open = !!this.open?.[key];
        return v_flex().gap(8).pb(open ? 8 : 0)
          .child(h_flex().id(key).h(32).px(6).gap(8).items_center().rounded(6)
            .hover((st) => st.bg(t.hover)).on_click(toggle(key))
            .child(icon(s, tone(s)))
            .child(div().flex_1().min_w(0).truncate().text_size(13)
              .text_color(s === "done" ? t.muted : t.foreground).child(g.title))
            .when(n > 0, (el) => el.child(div().text_size(12).text_color(t.muted).child(`${d}/${n}`))))
          .when(open, (el) => el.child(v_flex().gap(8).pl(22)
            .when(!!g.objective, (el) => el.child(div().text_size(12).text_color(t.muted).child(g.objective)))
            .when(!!g.status, (el) => el.child(div().text_size(11).text_color(g.status === "shipped" ? t.done : t.accent).child(g.status)))
            .when(n > 0, (el) => el.child(criteriaList(g, key).pl(0)))));
      })));
    }

    // Goals: the first unfinished goal as "Now", the rest below; finished ones fold away.
    const nowIndex = goals.findIndex((g) => state(g) !== "done");
    const now = goals[nowIndex];
    const open = goals.map((g, i) => [g, i]).filter(([g, i]) => i !== nowIndex && state(g) !== "done");
    const done = goals.map((g, i) => [g, i]).filter(([g]) => state(g) === "done");
    const row = ([g, i]) => {
      const s = state(g), [d, n] = count(g), key = `g${i}`, isOpen = !!this.open?.[key];
      return v_flex().gap(8).pb(isOpen ? 8 : 0)
        .child(h_flex().id(key).h(32).px(6).gap(8).items_center().rounded(6)
          .hover((st) => st.bg(t.hover)).on_click(toggle(key))
          .child(icon(s, tone(s)))
          .child(div().flex_1().min_w(0).truncate().text_size(13)
            .text_color(s === "done" ? t.muted : t.foreground).child(g.title))
          .child(div().text_size(12).text_color(t.muted).child(`${d}/${n}`)))
        .when(isOpen, (el) => el.child(criteriaList(g, key)));
    };

    const nowCard = now && (() => {
      const [d, n] = count(now), next = now.criteria.find((c) => !c.done), key = `g${nowIndex}`;
      return v_flex().id("now").gap(10).p(12).rounded(8).bg(t.background)
        .hover((s) => s.bg(t.raised)).on_click(toggle(key))
        .child(div().text_size(11).text_color(t.accent).child("Now"))
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child(now.title))
        .child(h_flex().items_center().gap(8)
          .child(div().flex_1().h(4).rounded(2).bg(t.raised)
            .child(div().h(4).rounded(2).bg(t.accent).w(n ? `${(100 * d) / n}%` : 0)))
          .child(div().text_size(12).text_color(t.muted).child(`${d}/${n}`)))
        .when(!this.open?.[key] && !!next, (el) => el.child(h_flex().gap(8).items_start()
          .child(div().pt(1).child(icon("open", t.dim, 12)))
          .child(div().flex_1().min_w(0).text_size(12).text_color(t.foreground).truncate().child(text(next)))))
        .when(!!this.open?.[key], (el) => el.child(criteriaList(now, key).pl(0)));
    })();
    const showDone = !!this.open?.done;

    return page(actions, nowCard,
      open.length ? v_flex().gap(2).children(open.map(row)) : null,
      done.length ? h_flex().id("done-toggle").h(28).px(6).gap(8).items_center().rounded(6).hover((st) => st.bg(t.hover))
        .on_click(toggle("done"))
        .child(icon("done", t.done, 12))
        .child(div().flex_1().text_size(12).text_color(t.muted).child(`${done.length} done`))
        .child(div().text_size(12).text_color(t.muted).child(showDone ? "Hide" : "Show")) : null,
      showDone ? v_flex().gap(2).children(done.map(row)) : null);
  }

  // Code quality: each check, what it looks for, when it last ran, and Run. The schedule is behind the cog.
  quality(t, icon, buttons, overdue) {
    const ago = (ms) => { if (!ms) return "Never run"; const d = Math.floor((Date.now() - ms) / DAY); return d === 0 ? "Ran today" : d === 1 ? "Ran yesterday" : `Ran ${d} days ago`; };
    const next = (c) => {
      const due = dueAt(this.every(c), this.lastRun(c), this.hour());
      if (due == null) return "run it when you need it";
      if (due <= Date.now()) return "due now";
      const at = `${String(this.hour()).padStart(2, "0")}:00`;
      const days = Math.round((new Date(due).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / DAY);
      return days === 0 ? `due today at ${at}` : days === 1 ? `due tomorrow at ${at}` : `due in ${days} days`;
    };
    const local = !!this.root && !location().on;
    if (this.qualitySettings) return this.schedule(t);
    return v_flex().gap(8)
      .when(!!this.note, (el) => el.child(div().text_size(12).text_color(t.error ?? t.accent).child(this.note)))
      .children(CHECKS.map((c) => {
        const late = overdue.includes(c), open = this.openCheck === c.id, items = this.items(c), shut = this.folded?.[c.id] ?? true;
        return v_flex().gap(10).p(12).rounded(8).bg(t.background)
          .child(h_flex().id(`chk-${c.id}`).gap(8).items_center().cursor_pointer()
            .on_click((_e, cx) => { this.folded = { ...this.folded, [c.id]: !shut }; if (!shut && open) this.openCheck = null; cx.notify(); })
            .child(icon(shut ? "chevron" : "chevron-down", t.muted, 14))
            .child(v_flex().flex_1().min_w(0).gap(2)
              .child(h_flex().gap(6).items_center()
                .child(div().text_size(13).font_semibold().text_color(t.foreground).child(c.label))
                .when(late, (el) => el.child(div().size(6).rounded(3).bg(t.accent))))
              .child(div().text_size(12).text_color(late ? t.accent : t.muted).child(`${ago(this.lastRun(c))} · ${next(c)}`)))
            .when(local, (el) => el.child(div().id(`run-${c.id}`).h(26).px(10).flex().items_center().rounded(6)
              .bg(late ? t.solid : t.raised).text_color(late ? t.solid_foreground : t.foreground).text_size(12)
              .hover((s) => s.opacity(0.9)).on_click((_e, cx) => { cx.stop_propagation(); this.runCheck(c); cx.notify(); })
              .tooltip("Opens Claude in plan mode: it reports first and changes nothing until you approve").child("Run"))))
          .when(!shut, (el) => el.child(div().text_size(12).text_color(t.muted).child(`${c.about}. It looks for:`)))
          .when(!shut, (el) => el.child(v_flex().gap(6).children(items.map((item, j) => h_flex().id(`${c.id}-i${j}`).gap(8).items_start()
              .child(div().pt(1).child(icon("open", t.dim, 12)))
              .child(div().flex_1().min_w(0).text_size(12).text_color(t.foreground).child(item))
              .when(open && local && items.length > 1, (el) => el.child(div().id(`${c.id}-x${j}`).px(4).text_size(12).text_color(t.dim).hover((s) => s.text_color(t.foreground))
                .on_click((_e, cx) => { this.saveItems(c, items.filter((_, k) => k !== j)).then(() => cx.notify()); }).tooltip("Stop checking this").child("×")))))))
          .when(local && !shut, (el) => el.child(div().id(`edit-${c.id}`).text_size(12).text_color(t.muted).hover((st) => st.text_color(t.foreground))
            .on_click((_e, cx) => { this.openCheck = open ? null : c.id; this.note = null; cx.notify(); }).child(open ? "Done" : "Edit list")))
          .when(open, (el) => el
            .when(local, (el) => el.child(div().id(`add-${c.id}`).h(32).px(10).flex().items_center().rounded(8).border_1().border_color(t.border)
              .cursor_text().child(Input.new(this.adding).h_full().text_size(12).text_color(t.foreground))))
            .child(div().text_size(11).text_color(t.dim).child("Saved in checks.md, so your team and its agents check the same things.")));
      }));
  }

  settings(t, image) {
    const me = this.me, ws = this.ws;
    const label = (text) => div().text_size(11).font_semibold().text_color(t.dim).pt(6).child(text);
    const chip = (key, text, on, onClick) => div().id(key).h(24).px(8).flex().items_center().rounded(6).text_size(12)
      .bg(on ? t.solid : t.raised).text_color(on ? t.solid_foreground : t.foreground).hover((st) => st.opacity(0.9)).on_click(onClick).child(text);
    const button = (key, text, onClick) => div().id(key).h(28).px(10).flex().items_center().rounded(6).bg(t.raised).text_size(12)
      .text_color(t.foreground).hover((st) => st.opacity(0.9)).on_click(onClick).child(text);
    const account = v_flex().gap(10).p(12).rounded(10).bg(t.background)
      .child(h_flex().gap(10).items_center()
        .child(me?.login ? image("data/docugate/avatar.png").size(36).rounded(18) : div().size(36).rounded(18).bg(t.accent))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(13).font_semibold().text_color(t.foreground).truncate().child(me?.name || me?.login || "Signed in"))
          .child(div().text_size(12).text_color(t.muted).truncate().child([me?.email, me?.plan && `${me.plan} plan`].filter(Boolean).join(" · ")))))
      .child(h_flex().gap(6)
        .child(button("p-dash", "Open the dashboard", () => { this.alarms("open", "/dashboard"); }))
        .child(button("p-out", "Sign out", (_e, cx) => { this.alarms("logout").then(() => { localStorage.setItem("tab", "home"); return this.refreshAlarms(cx); }); })));
    const auto = localStorage.getItem("auto-update") !== "off";
    const updates = v_flex().gap(8).p(12).rounded(10).bg(t.background)
      .child(h_flex().gap(8).items_center()
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(13).text_color(t.foreground).child(`DocuGate ${this.version ?? ""}`.trim()))
          .child(div().text_size(12).text_color(this.update ? t.accent : t.muted).child(this.updating ? "Updating..." : this.update ? `${this.update} is out` : this.latest ? "Up to date" : "Checked once a day")))
        .child(button("upd-now", this.update ? "Update" : "Check now", (_e, cx) => {
          if (this.update) return this.runUpdate(cx);
          localStorage.setItem("update-checked", "0"); this.updateChecked = false; this.checkUpdate(cx);
        })))
      .child(h_flex().id("auto-upd").gap(8).items_center().cursor_pointer()
        .on_click((_e, cx) => { localStorage.setItem("auto-update", auto ? "off" : "on"); cx.notify(); })
        .child(svg(`mods/docugate/${auto ? "done" : "open"}.svg`).size(14).text_color(auto ? t.accent : t.dim))
        .child(div().text_size(12).text_color(t.foreground).child("Update automatically")))
      .when(!!this.updateNote, (el) => el.child(div().text_size(12).text_color(t.muted).child(this.updateNote)));
    const flag = (key, text, about) => h_flex().id(key).gap(8).items_start().cursor_pointer()
      .on_click((_e, cx) => { localStorage.setItem(key, enabled(key) ? "off" : "on"); cx.notify(); })
      .child(svg(`mods/docugate/${enabled(key) ? "done" : "open"}.svg`).size(14).mt(1).text_color(enabled(key) ? t.accent : t.dim))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12).text_color(t.foreground).child(text))
        .child(div().text_size(12).text_color(t.muted).child(about)));
    const agentFlags = v_flex().gap(10).p(12).rounded(10).bg(t.background)
      .child(flag("reopen-agents", "Reopen agents after a restart", "When the PC shuts down, Claude and Codex chats pick up where they were. Agents you closed stay closed."))
      .child(flag("side-agents", "Open sub-agents beside the chat", "Each new sub-agent opens in a column on the right; the main chat stays the big pane."));
    const signedOut = v_flex().gap(8).p(12).rounded(10).bg(t.background)
      .child(div().text_size(13).text_color(t.foreground).child("Not signed in"))
      .child(h_flex().child(button("p-in", this.loggingIn ? "Finish in your browser..." : "Sign in", (_e, cx) => this.startLogin(cx))));
    const out = v_flex().gap(10).child(label("ACCOUNT")).child(this.signedIn === false ? signedOut : account).child(label("UPDATES")).child(updates).child(label("AGENTS")).child(agentFlags);
    if (this.signedIn === false) return out;
    if (!this.root || location().on) return out.child(div().text_size(12).text_color(t.muted).child("Focus a terminal in a project on this computer to set up its spaces."));
    if (!ws) return out.child(div().text_size(12).text_color(t.muted).child(this.wsBusy ? "Loading your workspaces..." : "Could not load your workspaces."));
    if (ws.error) return out.child(div().text_size(12).text_color(t.accent).child(`Could not load your workspaces (${ws.error}).`));
    const linkedRoot = ws.linked.find((l) => l.spaceId) ?? null;
    const chosen = this.wsPick ?? linkedRoot?.spaceId ?? null;
    const spaceName = (id) => ws.spaces.find((x) => x.id === id)?.name ?? "a space you can't see";
    const byWs = [...new Set(ws.spaces.map((x) => x.workspace))];
    return out
      .child(label("THIS REPOSITORY"))
      .child(div().text_size(13).text_color(t.foreground).child(ws.repo))
      .child(label("SPACE"))
      .child(div().text_size(12).text_color(t.muted).child("The DocuGate space this repo's docs, goals and keys belong to. Spaces sit in a workspace: yours, or an organization's."))
      .children(byWs.map((w) => v_flex().gap(2)
        .child(div().text_size(12).font_semibold().text_color(t.muted).pt(4).child(w))
        .children(ws.spaces.filter((x) => x.workspace === w).map((x) => h_flex().id(`sp-${x.id}`).gap(8).px(8).py(6).items_center().rounded(8)
          .when(chosen === x.id, (el) => el.bg(t.hover)).hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => { this.wsPick = x.id; cx.notify(); })
          .child(div().pt(1).child(svg(`mods/docugate/${chosen === x.id ? "done" : "open"}.svg`).size(12).text_color(chosen === x.id ? t.accent : t.dim)))
          .child(v_flex().flex_1().min_w(0)
            .child(div().text_size(13).text_color(t.foreground).truncate().child(x.name))
            .child(div().text_size(11).text_color(t.muted).truncate().child(x.codebases.length ? x.codebases.map((c) => `${c.type} ${c.repo.split("/").pop()}${c.path ? `/${c.path}` : ""}`).join(", ") : "No codebase yet")))))))
      .when(!ws.spaces.length, (el) => el.child(div().text_size(12).text_color(t.muted).child("No spaces yet. Make one on the dashboard.")))
      .child(label("FOLDERS"))
      .child(div().text_size(12).text_color(t.muted).child("Each folder that is a codebase of its own: say what it is, and link it to the space above."))
      .children(ws.folders.map((f, i) => {
        const link = ws.linked.find((l) => l.path === f.path);
        const type = this.wsType?.[f.path] ?? link?.type ?? f.guess;
        const changed = !link || link.type !== type || (chosen && link.spaceId !== chosen);
        return v_flex().gap(6).p(10).rounded(8).bg(t.background)
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).text_size(13).text_color(t.foreground).truncate().child(f.path || "The whole repo"))
            .child(div().text_size(11).text_color(link?.spaceId ? t.muted : t.dim).child(link ? (link.spaceId ? `Linked: ${spaceName(link.spaceId)}` : "Linked, no space") : "Not linked")))
          .child(h_flex().gap(4).flex_wrap()
            .children(["frontend", "backend", "serverless", "monorepo"].map((k) => chip(`ty-${i}-${k}`, k[0].toUpperCase() + k.slice(1), type === k,
              (_e, cx) => { this.wsType = { ...this.wsType, [f.path]: k }; cx.notify(); }))))
          .when(changed, (el) => el.child(h_flex().child(button(`save-${i}`, this.wsSaving === f.path ? "Saving..." : link ? "Save" : chosen ? `Link to ${spaceName(chosen)}` : "Link (no space yet)",
            (_e, cx) => this.connectFolder(f.path, type, chosen, cx)))));
      }))
      .when(!!this.wsNote, (el) => el.child(div().text_size(12).text_color(t.muted).child(this.wsNote)))
      .child(div().text_size(11).text_color(t.dim).child("Linking saves a project token for that folder in ~/.docugate/projects.json, the same as docugate connect."));
  }

  // Docu tabs needs a DocuGate account. Sign-in opens the browser (GitHub) and comes back by itself.
  signIn(t) {
    const icon = (name, color, size) => svg(`mods/docugate/${name}.svg`).size(size).flex_none().text_color(color);
    const point = (text) => h_flex().gap(8).items_start()
      .child(div().pt(2).child(icon("done", t.accent, 12)))
      .child(div().flex_1().text_size(12).text_color(t.muted).child(text));
    return v_flex().gap(16).pt(28).px(8).items_center()
      .child(div().size(52).rounded(14).bg(t.background).border_1().border_color(t.border).flex().items_center().justify_center()
        .child(icon("mark", t.foreground, 28)))
      .child(v_flex().gap(6).items_center()
        .child(div().text_size(17).font_semibold().text_color(t.foreground).child("Sign in to DocuGate"))
        .child(div().text_size(12).text_color(t.muted).text_center().child("Docu tabs works with your DocuGate account. Free to start.")))
      .child(v_flex().gap(8).w_full().p(12).rounded(10).bg(t.background)
        .child(point("Goals, features and code checks beside your agents"))
        .child(point("Leak alarm keys that tell you when your keys leak"))
        .child(point("The same goals on the dashboard and on your phone")))
      .child(div().id("sign-in").w_full().h(36).flex().items_center().justify_center().rounded(8)
        .bg(this.loggingIn ? t.raised : t.solid).text_color(this.loggingIn ? t.muted : t.solid_foreground).text_size(13).font_semibold()
        .hover((st) => st.opacity(0.92)).on_click((_e, cx) => this.startLogin(cx))
        .child(this.loggingIn ? "Finish signing in in your browser..." : "Sign in"))
      .when(this.loggingIn && !!this.loginLink, (el) => el.child(v_flex().w_full().gap(6).items_center()
        .child(div().text_size(12).text_color(t.muted).text_center().child("Browser didn't open? Copy the link and paste it into your browser."))
        .child(div().id("copy-link").h(28).px(12).flex().items_center().rounded(6).bg(t.raised).text_size(12).text_color(t.foreground)
          .hover((st) => st.opacity(0.9)).on_click((_e, cx) => { cx.write_to_clipboard(this.loginLink); this.loginCopied = true; cx.notify(); })
          .child(this.loginCopied ? "Copied" : "Copy the link"))
        .child(div().w_full().p(8).rounded(6).bg(t.background).border_1().border_color(t.border).text_size(11).text_color(t.muted)
          .child(TextView.markdown("login-link", "`" + this.loginLink + "`").selectable(true)))))
      .when(!!this.loginNote, (el) => el.child(div().text_size(12).text_color(t.accent).child(this.loginNote)))
      .child(div().text_size(11).text_color(t.dim).text_center().child("Opens your browser: GitHub or Google. Your terminals work without signing in."));
  }

  // Leak alarms: alarm keys per .env file (the point), and which .env files are exposed already. Never shows a key.
  leaksView(t, icon) {
    const local = !!this.root && !location().on;
    const say = { tracked: "In git: everyone with the repo has these keys. Rotate them.",
      open: "Not in .gitignore: one git add away from being committed.", ignored: "Ignored by git." };
    const env = this.env;
    const list = this.alarmList?.alarms ?? [];
    const project = (this.root ?? "").split(/[\\/]/).pop();
    const inFile = (f) => list.filter((a) => a.project === project && a.file === f);
    const fired = list.filter((a) => a.fired && a.project === project);
    const small = (key, label, onClick) => div().id(key).h(24).px(8).flex().items_center().rounded(6).bg(t.raised).text_size(12)
      .text_color(t.foreground).hover((s) => s.opacity(0.9)).on_click(onClick).child(label);
    if (!this.signedIn) return this.signIn(t);
    return v_flex().gap(14)
      .when(fired.length > 0, (el) => el.child(div().p(10).rounded(8).bg(t.background).border_1().border_color(t.accent).text_size(12).text_color(t.accent)
        .child(`${fired.length} alarm key${fired.length > 1 ? "s have" : " has"} fired. Someone has the keys in ${[...new Set(fired.map((a) => a.file))].join(", ")}: rotate every real key there now.`)))
      .when(this.alarmList?.mail === false, (el) => el.child(div().text_size(12).text_color(t.accent).child("Alert emails are off on the server: a fired alarm shows here and on the dashboard only.")))
      .when(!!this.alarmList?.error, (el) => el.child(div().text_size(12).text_color(t.accent).child(`Could not load your alarm keys (${this.alarmList.error}).`)))
      .when(!!this.alarmNote, (el) => el.child(div().text_size(12).text_color(t.muted).child(this.alarmNote)))
      .child(v_flex().gap(4)
        .child(div().text_size(12).font_semibold().text_color(t.muted).child(".env files"))
        .when(env == null, (el) => el.child(div().text_size(12).text_color(t.muted).child("This folder is not a git repo, so nothing was checked.")))
        .when(env != null && !env.length, (el) => el.child(div().text_size(12).text_color(t.muted).child("No .env files found (templates like .env.example are left out).")))
        .children((env ?? []).map((f, i) => {
          const bad = f.state !== "ignored" || f.history, open = this.openEnv === f.path, keys = inFile(f.path);
          return v_flex().gap(6).px(6).py(6).rounded(8).when(open, (el) => el.bg(t.background))
            .child(h_flex().id(`env${i}`).gap(10).items_start().cursor_pointer()
              .on_click((_e, cx) => { this.openEnv = open ? null : f.path; this.alarmNote = null; cx.notify(); })
              .child(div().pt(1).child(icon(open ? "chevron-down" : "chevron", t.muted, 12)))
              .child(v_flex().flex_1().min_w(0).gap(2)
                .child(div().text_size(13).text_color(t.foreground).truncate().child(f.path))
                .child(div().text_size(12).text_color(bad ? t.accent : t.muted).child(say[f.state]))
                .when(f.history, (el) => el.child(div().text_size(12).text_color(t.accent).child("It was committed before, so old commits still hold its keys. Rotate them."))))
              .child(div().text_size(12).text_color(keys.some((a) => a.fired) ? t.accent : t.muted)
                .child(keys.length ? `${keys.length} alarm${keys.length > 1 ? "s" : ""}${keys.some((a) => a.fired) ? " · fired" : ""}` : "no alarm")))
            .when(open, (el) => el.child(v_flex().gap(6).pl(22)
              .children(keys.map((a) => h_flex().id(`al-${a.id}`).gap(8).items_center()
                .child(div().size(6).rounded(3).bg(a.fired ? t.accent : t.muted))
                .child(v_flex().flex_1().min_w(0)
                  .child(div().text_size(12).text_color(t.foreground).truncate().child(`${a.name} · ends ${a.hint}`))
                  .child(div().text_size(11).text_color(a.fired ? t.accent : t.muted).child(a.fired ? `Fired ${new Date(a.fires[0].at).toLocaleString()}${a.fires[0].ip ? ` from ${a.fires[0].ip}` : ""}` : "Watching")))
                .when(local, (el) => el.child(small(`test-${a.id}`, "Test", (_e, cx) => this.alarms("test", this.root, f.path, a.name).then(() => {
                  this.alarmNote = `Tried ${a.name} as a thief would. It should show as fired, and you should get an email.`; return this.refreshAlarms(cx); }))
                  .tooltip("Uses the fake key once against DocuGate, so you can see the alarm and the email work"))))
              .when(local, (el) => el.child(div().id(`alarm-name-${i}`).h(30).px(10).flex().items_center().rounded(8).border_1().border_color(t.border)
                .cursor_text().child(Input.new(this.alarmName).h_full().text_size(12).text_color(t.foreground))))
              .when(local && this.alarmBusy, (el) => el.child(div().text_size(11).text_color(t.muted).child("Making the key...")))
              .child(div().text_size(11).text_color(t.dim).child("Name it like the real keys beside it. DocuGate makes the key and adds the line to this file; you never see it. Make it fire only by testing it.")))));
        })))
      .child(div().text_size(11).text_color(t.dim).child("An alarm fires when someone tries the fake key against DocuGate. A leak where nobody tries it stays invisible, so keep rotating keys when people leave."));
  }

  // Memory's timeline: activity.mjs reads Claude Code's session logs for this project (this computer only).
  loadActivity(cx) {
    if (this.activityBusy || !this.root || location().on) return;
    this.activityBusy = true;
    const root = this.root;
    node().then((n) => exec(n, [`${appHome()}/mods/docugate/activity.mjs`, root], { timeout: 20000 }))
      .then((r) => { this.activity = JSON.parse(r.stdout.trim().split(/\r?\n/).pop() || "{}"); this.activityRoot = root; })
      .catch(() => { this.activity = { error: true }; })
      .finally(() => { this.activityBusy = false; this.activityAt = Date.now(); cx.notify(); });
  }

  // Tools: which plugins Claude Code has, from `claude plugin list` (null: Claude Code not found).
  loadTools(cx) {
    this.toolsAt = Date.now();
    exec("claude", ["plugin", "list"], { timeout: 20000 })
      .then((r) => { this.toolList = r.code === 0 ? r.stdout : null; }, () => { this.toolList = null; })
      .finally(() => { this.toolsRead = true; cx?.notify(); });
  }

  // One click: add the plugin's marketplace (already there is fine), then install it.
  async installTool(tool, cx) {
    this.toolBusy = { ...this.toolBusy, [tool.id]: "Installing…" }; cx.notify();
    let why = "";
    try {
      await exec("claude", ["plugin", "marketplace", "add", tool.repo], { timeout: 120000 });
      const r = await exec("claude", ["plugin", "install", tool.plugin], { timeout: 180000 });
      if (r.code !== 0) why = (r.stderr || r.stdout || "").trim().split(/\r?\n/).pop();
    } catch (e) { why = String(e?.message ?? e); }
    this.toolBusy = { ...this.toolBusy, [tool.id]: why ? `Failed: ${why}` : "Installed. Restart Claude Code to use it." };
    this.loadTools(cx);
  }

  toolsView(t) {
    const btn = (key, label, onClick, solid) => div().id(key).h(28).px(12).flex().items_center().rounded(6).text_size(12).font_semibold()
      .when(solid, (el) => el.bg(t.solid).text_color(t.solid_foreground)).when(!solid, (el) => el.border_1().border_color(t.border).text_color(t.foreground))
      .hover((st) => st.opacity(0.9)).on_click(onClick).child(label);
    return v_flex().gap(10)
      .when(this.toolsRead && this.toolList == null, (el) => el.child(div().p(10).rounded(8).bg(t.background).text_size(12).text_color(t.muted)
        .child("Claude Code wasn't found on this computer, so one-click install can't run. Use Copy install command and paste it in a terminal.")))
      .children(TOOLS.map((s) => {
        const installed = !!this.toolList?.includes(s.plugin), busy = this.toolBusy?.[s.id];
        const cmd = `claude plugin marketplace add ${s.repo} && claude plugin install ${s.plugin}`;
        return v_flex().gap(10).p(12).rounded(10).bg(t.background)
          .child(v_flex().gap(2)
            .child(h_flex().gap(8).items_center()
              .child(div().flex_1().text_size(14).font_semibold().text_color(t.foreground).child(s.name))
              .when(installed, (el) => el.child(div().text_size(11).text_color(t.done).child("Installed"))))
            .child(div().text_size(12).text_color(t.muted).child(s.does)))
          .child(v_flex().gap(4)
            .child(div().text_size(11).font_semibold().text_color(t.dim).child("HOW TO USE IT"))
            .children(s.use.map(([say, what]) => h_flex().gap(8).items_center()
              .child(div().px(6).py(1).rounded(4).bg(t.hover).text_size(12).text_color(t.foreground).child(say))
              .child(div().text_size(12).text_color(t.muted).child(what)))))
          .child(h_flex().gap(6).flex_wrap()
            .when(!installed, (el) => el.child(btn(`${s.id}-install`, busy === "Installing…" ? busy : "Install", (_e, cx) => { if (busy !== "Installing…") this.installTool(s, cx); }, true)))
            .child(btn(`${s.id}-copy`, this.copiedTool === s.id ? "Copied" : "Copy install command",
              (_e, cx) => { cx.write_to_clipboard(cmd); this.copiedTool = s.id; cx.notify(); }))
            .child(btn(`${s.id}-src`, "Source", (_e, cx) => cx.open_url(`https://github.com/${s.repo}`))))
          .when(!!busy && busy !== "Installing…", (el) => el.child(div().text_size(12).text_color(busy.startsWith("Failed") ? t.error ?? t.accent : t.done).child(busy)));
      }));
  }

  // Token savers: savers.mjs compares this user's output tokens per reply before and after each install (all projects, this computer).
  loadSavers(cx) {
    if (this.saversBusy) return;
    this.saversBusy = true;
    node().then((n) => exec(n, [`${appHome()}/mods/docugate/savers.mjs`, `${appHome()}/data/docugate/savers-cache.json`], { timeout: 180000 }))
      .then((r) => { this.savers = JSON.parse(r.stdout.trim().split(/\r?\n/).pop() || "{}"); })
      .catch(() => { this.savers = { error: true }; })
      .finally(() => { this.saversBusy = false; this.saversAt = Date.now(); cx.notify(); });
  }

  saversView(t) {
    const toggle = (key) => (_e, cx) => { this.open = { ...this.open, [key]: !this.open?.[key] }; cx.notify(); };
    const small = (key, label, onClick) => div().id(key).h(26).px(10).flex().items_center().rounded(6).border_1().border_color(t.border)
      .text_size(12).text_color(t.foreground).hover((st) => st.bg(t.hover)).on_click(onClick).child(label);
    const date = (at) => new Date(at).toLocaleDateString([], { day: "numeric", month: "short" });
    // Empty state: a small graphic, one line, a More info disclosure and Feedback.
    const empty = (key, line, info) => v_flex().gap(8).pt(4).items_center()
      .child(image("mods/docugate/empty.svg").w(84).h(64))
      .child(div().text_size(12).text_color(t.foreground).text_center().child(line))
      .child(h_flex().gap(6)
        .child(h_flex().id(`${key}-info`).h(26).px(8).gap(4).items_center().rounded(6).text_size(12).text_color(t.muted)
          .hover((st) => st.text_color(t.foreground)).on_click(toggle(`${key}-info`))
          .child(svg(`mods/docugate/${this.open?.[`${key}-info`] ? "chevron-down" : "chevron"}.svg`).size(12).flex_none().text_color(t.muted)).child("More info"))
        .child(small(`${key}-feedback`, "Feedback", () => feedback(`Token savers: ${line}`))))
      .when(!!this.open?.[`${key}-info`], (el) => el.child(div().w_full().text_size(11).text_color(t.muted).child(info)));
    const chart = (daily) => {
      const max = Math.max(1, ...daily.map((d) => Math.abs(d.saved))), neg = daily.some((d) => d.saved < 0), H = neg ? 32 : 56;
      const bar = (d, up) => { const h = Math.round((Math.max(0, up ? d.saved : -d.saved) / max) * H); return div().w_full().h(h).bg(up ? t.accent : t.error ?? t.muted); };
      return v_flex().gap(4)
        .child(h_flex().gap(1).items_end().children(daily.map((d) => v_flex().id(`day-${d.day}`).flex_1()
          .tooltip(`${date(d.day)}: ${d.saved < 0 ? `${short(-d.saved)} more` : `${short(d.saved)} saved`}`)
          .child(v_flex().h(H).justify_end().child(bar(d, true))).child(div().h(1).bg(t.border))
          .when(neg, (el) => el.child(v_flex().h(H).child(bar(d, false)))))))
        .child(h_flex().text_size(11).text_color(t.dim).child(div().flex_1().child(date(daily[0].day))).child(date(daily[daily.length - 1].day)));
    };
    const mine = (s) => {
      const m = this.savers?.skills?.[s.id];
      if (!this.savers) return div().text_size(12).text_color(t.dim).child("Reading your Claude Code logs…");
      if (this.savers.error) return empty(s.id, "Could not read your Claude Code logs.", "Token savers reads ~/.claude/projects on this computer. Check that the folder exists and Node is on the PATH.");
      if (!m || m.status === "not-installed") return null;
      const how = `Measured from your Claude Code logs on this computer, every project: output tokens per reply on each day after the install (${date(m.installedAt)}), against your replies before it. The install day counts on neither side. A number shows once each side has 200 replies over 5 days. Your tasks differ from day to day, so it is a comparison, not a controlled test.`;
      if (m.status === "no-baseline") return empty(s.id, "Not enough sessions from before you installed it.",
        `${how} Before the install your logs hold ${m.before.replies} replies over ${m.before.days} day${m.before.days === 1 ? "" : "s"}; Claude Code deletes old logs after 30 days by default.`);
      if (m.status === "waiting") return empty(s.id, "Measuring. Keep using it for a few more days.", `${how} Since the install: ${m.after.replies} replies over ${m.after.days} days.`);
      return v_flex().gap(8)
        .child(h_flex().gap(6).items_end()
          .child(div().text_size(20).font_semibold().text_color(m.total < 0 ? t.error ?? t.foreground : t.foreground).child(short(Math.abs(m.total))))
          .child(div().pb(3).text_size(12).text_color(t.muted).child(m.total < 0 ? "more output tokens than before" : "output tokens saved")))
        .child(div().text_size(11).text_color(t.muted).child(`Per reply: ${m.perReply.before} before, ${m.perReply.after} since`))
        .child(chart(m.daily))
        .child(h_flex().id(`${s.id}-info`).gap(4).items_center().text_size(12).text_color(t.muted).hover((st) => st.text_color(t.foreground)).on_click(toggle(`${s.id}-info`))
          .child(svg(`mods/docugate/${this.open?.[`${s.id}-info`] ? "chevron-down" : "chevron"}.svg`).size(12).flex_none().text_color(t.muted)).child("How it's measured"))
        .when(!!this.open?.[`${s.id}-info`], (el) => el.child(div().text_size(11).text_color(t.muted).child(how)));
    };
    return v_flex().gap(10).children(SAVERS.map((s) => {
      const installed = this.savers?.skills?.[s.id]?.installedAt, saved = mine(s);
      return v_flex().gap(10).p(12).rounded(10).bg(t.background)
        .child(v_flex().gap(2)
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().text_size(14).font_semibold().text_color(t.foreground).child(s.name))
            .when(!!installed, (el) => el.child(div().text_size(11).text_color(t.done).child("Installed"))))
          .child(div().text_size(12).text_color(t.muted).child(s.does)))
        .child(v_flex().gap(2)
          .child(div().text_size(16).font_semibold().text_color(t.foreground).child(s.saving))
          .child(div().id(`${s.id}-source`).text_size(11).text_color(t.muted).underline().cursor_pointer().hover((st) => st.text_color(t.foreground))
            .on_click((_e, cx) => cx.open_url(s.url)).child(s.source)))
        .child(h_flex().child(small(`${s.id}-copy`, this.copiedSaver === s.id ? "Copied, paste it into Claude Code" : "Copy install prompt",
          (_e, cx) => { cx.write_to_clipboard(s.prompt); this.copiedSaver = s.id; cx.notify(); })))
        .when(!!saved, (el) => el.child(div().h(1).bg(t.border)).child(saved));
    }));
  }

  // Mind map: graphify, as it is. Its state, and build/install through mindmap.mjs (the build is code only: no AI, no tokens).
  mindmap(cmd, cx) {
    const root = this.root;
    if (!root || location().on || this.graphBusy) return;
    this.graphBusy = cmd; cx.notify();
    node().then((n) => exec(n, [`${appHome()}/mods/docugate/mindmap.mjs`, cmd, root], { timeout: 15 * 60_000 }))
      .then((r) => JSON.parse(r.stdout.trim().split(/\r?\n/).pop() || "{}"), () => ({ error: "mindmap helper failed" }))
      .then((g) => {
        if (cmd === "install") return this.graphBusy = null, this.mindmap("status", cx);
        this.graph = { ...g, root }; this.graphBusy = null; cx.notify();
      });
  }

  // Memory: three tabs. Actions: how the agent works. Mind map: graphify's map of the repo. Activity: what it did.
  memoryView(t) {
    const toggle = (key) => (_e, cx) => { this.open = { ...this.open, [key]: !this.open?.[key] }; cx.notify(); };
    const sub = ["actions", "map", "activity"].includes(localStorage.getItem("memory-tab")) ? localStorage.getItem("memory-tab") : "actions";
    const tabs = h_flex().gap(4).p(2).rounded(8).bg(t.background)
      .children([["actions", "Actions"], ["map", "Mind map"], ["activity", "Activity"]].map(([k, label]) =>
        div().id(`mem-${k}`).flex_1().h(26).flex().items_center().justify_center().rounded(6).text_size(12).cursor_pointer()
          .bg(sub === k ? t.raised : t.background).text_color(sub === k ? t.foreground : t.muted)
          .hover((st) => st.text_color(t.foreground)).on_click((_e, cx) => { localStorage.setItem("memory-tab", k); cx.notify(); }).child(label)));
    const note = (text) => div().text_size(12).text_color(t.dim).child(text);
    const local = !!this.root && !location().on;
    const mine = this.activityRoot === this.root ? this.activity : null;
    let body;
    if (!local) body = note("Focus a terminal in a project on this computer.");
    else if (sub === "map") body = this.mapTab(t);
    else if (!mine) body = note("Reading...");
    else if (mine.error) body = note("Could not read Claude Code's logs.");
    else if (sub === "activity") body = mine.tasks?.length ? v_flex().gap(2).children(mine.tasks.map((task, i) => this.taskView(t, task, i === 0, toggle))) : note("No Claude Code sessions here yet.");
    else body = this.actionsTab(t, mine);
    return v_flex().gap(12).child(tabs).child(body);
  }

  // Actions: every tool call of the last sessions, by the means it used, biggest first. Click one to see
  // its recent calls: what each did (its own description, the command, the page) and when.
  actionsTab(t, mine) {
    const tools = mine.tools ?? [];
    if (!tools.length) return div().text_size(12).text_color(t.dim).child("No sessions here yet.");
    const max = tools[0].count;
    const hhmm = (at) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
    return v_flex().gap(6)
      .child(div().text_size(11).text_color(t.dim).child(`Last ${mine.sessions} sessions`))
      .children(tools.map((g) => {
        const key = `tool-${g.group}`, open = !!this.open?.[key];
        return v_flex().gap(6).pb(open ? 6 : 0)
          .child(v_flex().id(key).gap(4).px(6).py(6).rounded(6).cursor_pointer().hover((st) => st.bg(t.hover))
            .on_click((_e, cx) => { this.open = { ...this.open, [key]: !open }; cx.notify(); })
            .child(h_flex().gap(8).items_center()
              .child(svg(`mods/docugate/${open ? "chevron-down" : "chevron"}.svg`).size(12).flex_none().text_color(t.muted))
              .child(div().flex_1().text_size(13).font_semibold().text_color(t.foreground).child(g.group))
              .child(div().text_size(12).text_color(t.muted).child(String(g.count))))
            .child(div().ml(20).h(4).rounded(2).bg(t.background).child(div().h(4).rounded(2).bg(t.accent).w(Math.max(4, Math.round(200 * g.count / max)))))
            .child(div().ml(20).text_size(12).text_color(t.muted).child(g.items.map(([name, n]) => `${name} ${n}`).join(" · "))))
          .when(open, (el) => el.child(v_flex().gap(2).ml(12).pl(10).border_l(2).border_color(t.border)
            .children((g.recent ?? []).map((c) => h_flex().gap(6).items_center().min_h(20)
              .child(div().flex_none().px(6).py(1).rounded(4).bg(t.raised).text_size(11).text_color(t.foreground).child(c.name))
              .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(c.what ? t.muted : t.dim).child(c.what || "—"))
              .child(div().flex_none().text_size(11).text_color(t.dim).child(hhmm(c.at)))))));
      }));
  }

  // Mind map: install graphify, build its map of this repo (code only, free), open graphify's own graph.html.
  mapTab(t) {
    const g = this.graph?.root === this.root ? this.graph : null;
    const busy = this.graphBusy;
    const action = (key, label, onClick) => div().id(key).h(30).px(12).flex().items_center().rounded(8).text_size(12).font_semibold()
      .bg(t.solid).text_color(t.solid_foreground).hover((st) => st.opacity(0.9)).on_click(onClick).child(label);
    const ghost = (key, label, onClick) => div().id(key).h(30).px(12).flex().items_center().rounded(8).text_size(12)
      .border_1().border_color(t.border).text_color(t.foreground).hover((st) => st.bg(t.hover)).on_click(onClick).child(label);
    const line = (text, color = t.muted) => div().text_size(12).text_color(color).child(text);
    // A Herdr window, drawn like this panel: graphify's groups, parts and links.
    const open = () => openOverlay({ mod: "docugate-mindmap", props: { root: this.root }, kind: "window", key: "docugate-mindmap", width: 0.8, height: 0.8 });
    if (!g) return line(busy ? "Checking..." : "Loading...");
    if (busy === "install") return line("Installing graphify...");
    if (busy === "build") return v_flex().gap(4).child(line("Building the map...", t.foreground)).child(line("Reads the code only, no AI and no tokens. Then your agents use it instead of searching. A big repo takes a minute or two."));
    if (!g.installed) return v_flex().gap(10)
      .child(line("The mind map is graphify: it maps every file, function and link in the repo."))
      .child(h_flex().child(action("graph-install", "Install graphify", (_e, cx) => this.mindmap("install", cx))));
    if (!g.built) return v_flex().gap(10)
      .child(line("No map of this repo yet."))
      .child(h_flex().child(action("graph-build", "Build the map", (_e, cx) => this.mindmap("build", cx))))
      .when(!!g.error, (el) => el.child(line(g.error, t.error ?? t.accent)));
    const stale = g.head && g.commit && g.head !== g.commit;
    return v_flex().gap(12)
      .child(h_flex().gap(16)
        .children([["files and symbols", g.nodes], ["links", g.edges], ["groups", g.communities]].filter(([, n]) => n != null).map(([label, n]) =>
          v_flex().child(div().text_size(16).font_semibold().text_color(t.foreground).child(n.toLocaleString())).child(div().text_size(11).text_color(t.dim).child(label)))))
      .child(line(stale ? `Built at ${g.commit}; the code has moved on since.` : `Up to date with ${g.commit ?? "the code"}.`, stale ? t.accent : t.dim))
      .child(h_flex().gap(6)
        .child(action("graph-open", "Open the mind map", () => open()))
        .child(ghost("graph-build", "Rebuild", (_e, cx) => this.mindmap("build", cx))))
      .when(!!g.error, (el) => el.child(line(g.error, t.error ?? t.accent)));
  }

  // One task: its title and a short line, and when open only the steps that changed something;
  // everything read or looked at folds into one "Looked around" line.
  taskView(t, task, first, toggle) {
    const key = `task-${task.id}`, open = this.open?.[key] ?? first;
    const hhmm = (at) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
    const day = (at) => { if (!at) return ""; const d = new Date(at), ago = Math.round((new Date(new Date().toDateString()) - new Date(d.toDateString())) / DAY);
      return `${ago === 0 ? "Today" : ago === 1 ? "Yesterday" : d.toLocaleDateString([], { month: "short", day: "numeric" })} ${hhmm(at)}`; };
    const steps = task.steps, edits = new Set(steps.filter((s) => s.kind === "edit").map((s) => s.file)).size;
    const tests = steps.filter((s) => s.kind === "test"), lastTest = tests[tests.length - 1];
    const meta = [day(task.start), edits && `${edits} file${edits > 1 ? "s" : ""}`, lastTest && (lastTest.ok ? "tests ✓" : "tests ✗")].filter(Boolean).join(" · ");
    // Reads, look-arounds and plain commands in a row become one counted line.
    const rows = [];
    for (const s of steps) {
      const quiet = s.kind === "read" || s.kind === "look" || s.kind === "run", last = rows[rows.length - 1];
      if (quiet && last?.kind === "quiet") last.n += s.kind === "read" ? s.files || 1 : 1;
      else rows.push(quiet ? { kind: "quiet", n: s.kind === "read" ? s.files || 1 : 1 } : s);
    }
    const all = this.open?.[`${key}-all`], shown = all ? rows : rows.slice(-15);
    const bad = t.error ?? t.accent;
    const dim = (text) => div().flex_none().text_size(11).text_color(t.dim).child(text);
    const row = (s) => {
      const r = h_flex().gap(6).items_center().min_h(20);
      const text = (str, color = t.foreground) => div().flex_1().min_w(0).truncate().text_size(12).text_color(color).child(str);
      if (s.kind === "quiet") return r.child(text(`Looked around · ${s.n}`, t.dim));
      if (s.kind === "ask") return r.child(div().flex_none().text_size(12).text_color(t.accent).child("You")).child(text(s.text, t.muted));
      if (s.kind === "edit") return r.child(text(s.file)).child(dim(`+${s.plus} −${s.minus}`));
      if (s.kind === "test") return r.child(text("Tests")).child(div().flex_none().text_size(11).text_color(s.ok ? t.done : bad).child(s.note || (s.ok ? "passed" : "failed")));
      if (s.kind === "agent") return r.child(text(`Sub-agent: ${s.text}`));
      return r.child(text(s.text)).child(dim("shipped"));
    };
    return v_flex().gap(4)
      .child(h_flex().id(key).px(6).py(6).gap(8).items_center().rounded(6).cursor_pointer().hover((st) => st.bg(t.hover)).on_click(toggle(key))
        .child(svg(`mods/docugate/${open ? "chevron-down" : "chevron"}.svg`).size(12).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(task.title))
        .child(dim(meta).text_color(lastTest && !lastTest.ok ? bad : t.dim)))
      .when(open, (el) => el.child(v_flex().gap(2).ml(12).pl(10).pb(6).border_l(2).border_color(t.border)
        .when(rows.length > shown.length, (el) => el.child(div().id(`${key}-more`).text_size(11).text_color(t.muted).cursor_pointer()
          .hover((st) => st.text_color(t.foreground)).on_click(toggle(`${key}-all`)).child(`Show ${rows.length - shown.length} earlier`)))
        .children(shown.map(row))));
  }

  // Harness: saved actions an agent runs instead of redoing a task. Each is pinned; a changed script will not run until re-pinned.
  harnessView(t) {
    if (!this.actions) return div().text_size(12).text_color(t.muted).child("No saved actions yet. Save a script your team runs often; agents check the list before a task and run it instead of redoing the work.");
    const local = !!this.root && !location().on;
    const toggle = (key) => (_e, cx) => { this.open = { ...this.open, [key]: !this.open?.[key] }; cx.notify(); };
    const ago = (at) => { const d = Math.floor((Date.now() - Date.parse(at)) / DAY); return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };
    return v_flex().gap(2)
      .child(div().pb(6).text_size(12).text_color(t.muted).child("Agents read this list at the start of every session and run a match instead of redoing the work. Replace a script here and every agent uses the new one from its next session."))
      .children(this.actions.map((a) => {
        const key = `act-${a.name}`, open = !!this.open?.[key], last = this.runs?.[a.name];
        return v_flex().gap(6).pb(open ? 8 : 0)
          .child(h_flex().id(key).min_h(40).px(6).py(6).gap(10).items_center().rounded(6).hover((st) => st.bg(t.hover)).on_click(toggle(key))
            .child(v_flex().flex_1().min_w(0).gap(2)
              .child(div().text_size(13).text_color(t.foreground).child(a.name))
              .child(div().text_size(11).text_color(last && !last.ok ? t.accent : t.muted).when(!open, (el) => el.truncate())
                .child(last ? `Last run ${ago(last.at)}: ${last.ok ? "ok" : "failed"}${last.failed ? ` · ${last.failed} of ${last.runs} failed` : ""}` : "Not run on this computer yet"))))
          .when(open, (el) => el.child(v_flex().gap(4).pl(6)
            .child(div().text_size(12).text_color(t.foreground).child(a.does ?? ""))
            .when(!!a["use-when"], (el) => el.child(div().text_size(11).text_color(t.muted).child(`Use when: ${a["use-when"]}`)))
            .child(div().text_size(11).text_color(t.muted).child(`${a.kind ?? "?"} · ${a.script ?? "no script"}${a.owner ? ` · ${a.owner}` : ""}`))
            .child(div().text_size(11).text_color(t.dim).child(`Saves: ${a.saves || "not measured yet"}`))
            .when(local && a.kind !== "browser-js", (el) => el.child(h_flex().pt(2).child(div().id(`run-${a.name}`).h(26).px(10).flex().items_center().rounded(6)
              .border_1().border_color(t.border).text_size(12).text_color(t.foreground).hover((st) => st.bg(t.hover))
              .on_click(() => run("tab.new", { name: a.name, folder: this.root, argv: ["docugate", "actions", "run", a.name] }))
              .tooltip("Runs the pinned script in a new tab; refuses it if the script changed since it was pinned").child("Run"))))));
      }));
  }

  // Ideas: ideas.md's ranked table, best first; open one for why and its next step. Dropped ones fold away.
  ideasView(t, icon) {
    if (!this.ideas) return div().text_size(12).text_color(t.muted).child("No ideas.md here yet. Add an idea and the agent creates it, with the scoring rules at the top.");
    const toggle = (key) => (_e, cx) => { this.open = { ...this.open, [key]: !this.open?.[key] }; cx.notify(); };
    const built = (r) => /^built/i.test(r.next);
    return v_flex().gap(2)
      .children(this.ideas.ranked.map((r) => {
        const key = `idea${r.rank}`, open = !!this.open?.[key];
        return v_flex().gap(6).pb(open ? 8 : 0)
          .child(h_flex().id(key).min_h(40).px(6).py(6).gap(10).items_center().rounded(6).hover((st) => st.bg(t.hover)).on_click(toggle(key))
            .child(div().w(18).text_size(12).text_color(t.dim).child(String(r.rank)))
            .child(v_flex().flex_1().min_w(0).gap(2)
              .child(div().text_size(13).text_color(built(r) ? t.muted : t.foreground).when(!open, (el) => el.truncate()).child(r.idea))
              .child(div().text_size(11).text_color(t.muted).child(`Fit ${r.fit ?? "?"} of 5 · Effort ${r.effort ?? "?"}${built(r) ? " · built" : ""}`))))
          .when(open, (el) => el.child(v_flex().gap(6).pl(34)
            .child(div().text_size(12).text_color(t.muted).child(r.why))
            .when(!!r.next, (el) => el.child(div().text_size(12).text_color(t.foreground).child(`Next: ${r.next}`)))));
      }))
      .when(this.ideas.dropped.length > 0, (el) => el.child(h_flex().id("dropped").h(28).px(6).gap(8).items_center().rounded(6).hover((st) => st.bg(t.hover))
        .on_click(toggle("dropped"))
        .child(div().flex_1().text_size(12).text_color(t.muted).child(`${this.ideas.dropped.length} dropped`))
        .child(div().text_size(12).text_color(t.muted).child(this.open?.dropped ? "Hide" : "Show"))))
      .when(!!this.open?.dropped, (el) => el.children(this.ideas.dropped.map((d, i) => v_flex().gap(2).px(6).py(6)
        .child(div().text_size(12).text_color(t.muted).child(d.idea))
        .child(div().text_size(11).text_color(t.dim).child(d.why)))));
  }

  // Behind the cog: how often each check is due, and when the reminder comes.
  schedule(t) {
    const chip = (key, label, on, onClick) => div().id(key).h(22).px(7).flex().items_center().rounded(5).text_size(11)
      .text_color(on ? t.foreground : t.muted).when(on, (s) => s.bg(t.selected)).hover((s) => s.text_color(t.foreground)).on_click(onClick).child(label);
    const hour = this.hour();
    const setHour = (h, cx) => { localStorage.setItem("hour", String((h + 24) % 24)); cx.notify(); };
    return v_flex().gap(14)
      .child(v_flex().gap(4).children(CHECKS.map((c) => h_flex().gap(8).items_center().py(6)
        .child(div().flex_1().text_size(13).text_color(t.foreground).child(c.label))
        .child(h_flex().gap(2).children(PERIODS.map((p) => chip(`${c.id}-${p}`, p === "off" ? "Off" : p[0].toUpperCase() + p.slice(1), this.every(c) === p,
          (_e, cx) => { this.store(`every-${c.id}`, p); cx.notify(); })))))))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(13).text_color(t.foreground).child("Remind me at"))
        .child(div().id("hour-down").size(22).flex().items_center().justify_center().rounded(5).hover((s) => s.bg(t.hover)).on_click((_e, cx) => setHour(hour - 1, cx)).child("−"))
        .child(div().w(44).text_center().text_size(13).text_color(t.foreground).child(`${String(hour).padStart(2, "0")}:00`))
        .child(div().id("hour-up").size(22).flex().items_center().justify_center().rounded(5).hover((s) => s.bg(t.hover)).on_click((_e, cx) => setHour(hour + 1, cx)).child("+")))
      .child(div().text_size(11).text_color(t.dim).child("Off means it only runs when you press Run. Reminders show while this window is open, once a day for each check that is due; clicking one opens it. Nothing starts by itself. This schedule is yours: it is not shared."));
  }
}
