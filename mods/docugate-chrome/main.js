import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout, setWindowTitle, checking, hc, home, appHome, readTextFile, writeTextFile, knownAgents, exec } from "herdr";

// Herdr opened from the app menu may lack nvm's PATH: use the Node the installer ran with.
let nodeP; const node = () => nodeP ??= readTextFile(`${appHome()}/data/docugate/node-path`).then((p) => p?.trim() || "node").catch(() => "node");

// The owl is drawn light for dark bars; on a light theme it needs its navy copy to show.
const isLight = (hex) => { const n = parseInt((hex ?? "#000").slice(1, 7), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140; };

// Whenever Herdr opens, this PC shows up in the DocuGate phone app again, once it has a password
// (set in Add machine, mods/docugate-phone). Same start as there.
async function startPhone() {
  const config = await readTextFile(`${home()}/.docugate/remote.json`).catch(() => null);
  if (!/"hash"/.test(config ?? "")) return;
  const r = await hc(["get", "docugate-phone", "--json"]).catch(() => null);
  if (/"state"\s*:\s*"live"/.test(r?.stdout ?? "")) return;
  await hc(["rm", "docugate-phone"]).catch(() => null);
  await hc(["run", "--bg", "--name", "docugate-phone", "--no-notify", "--label", "docugate=phone", await node(), `${appHome()}/mods/docugate-phone/server/server.mjs`]).catch(() => null);
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// New tabs asked for from the phone (the phone server queues them in this file): opened in the
// background with tab.new, then the file is emptied. Ids already opened are skipped.
const opened = new Set();

// Herdr starts the agent through the shell. On Windows, Windows PowerShell 5.1 (and pwsh in Legacy
// mode) drops a bare " from a native program's argument, so "agent kit" arrived as agent kit and
// claude read only the first words. Escape " the way the C runtime reads it back (\" and doubled
// backslashes). pwsh 7.3+ in Standard or Windows mode quotes correctly itself, so leave it alone.
let legacyQuoting;
async function shellDropsQuotes() {
  if (window()?.platform !== "windows") return false;
  legacyQuoting ??= exec("pwsh", ["-NoProfile", "-Command", "$PSNativeCommandArgumentPassing"], { timeout: 5000 })
    .then((r) => r.code !== 0 || /legacy/i.test(r.stdout ?? ""), () => true);
  return legacyQuoting;
}
const escapeQuotes = (s) => s.replace(/(\\*)"/g, (_, bs) => `${bs}${bs}\\"`).replace(/(\\+)$/, "$1$1");

async function openPhoneTabs() {
  const file = `${home()}/.docugate/phone-requests.json`;
  const text = await readTextFile(file).catch(() => null);
  if (!text || text.trim() === "[]") return;
  let list = [];
  try { list = JSON.parse(text); } catch {}
  // Empty it only if nothing was added meanwhile; otherwise the next look gets everything.
  if (await writeTextFile(file, "[]", text).then(() => false, () => true)) return;
  const agents = await knownAgents().catch(() => []);
  for (const r of Array.isArray(list) ? list : []) {
    if (!r?.id || opened.has(r.id)) continue;
    opened.add(r.id);
    if (r.kind === "close") { run("terminal.kill", { terminal: r.terminal }); continue; }
    const argv = r.agent === "shell" ? undefined : agents.find((a) => a.key === r.agent)?.run;
    if (r.agent !== "shell" && !argv) continue; // that agent isn't installed here
    const task = r.task && (await shellDropsQuotes()) ? escapeQuotes(r.task) : r.task;
    run("tab.new", { space: r.space, ...(argv ? { argv } : {}), ...(task ? { task } : {}), focus: false });
  }
}

export default class WorkspaceChrome extends View {
  init(_props, cx) {
    if (checking()) return;
    setWindowTitle("DocuGate");
    // Only the sidebar header starts it, not the footer too.
    if (!props()?.footer) {
      cx.spawn(async () => { await startPhone(); });
      cx.timer.every(1500, (cx) => cx.spawn(async () => { await openPhoneTabs(); }));
    }
  }
  button(id, label, action) {
    const t = theme();
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      const row = (id, icon, label, dim, action) => h_flex().id(id).h(28).px(8).gap(9).items_center().rounded(8)
        .when(collapsed, el => el.relative().w(32).px(0).justify_center().tooltip(label))
        .text_color(dim ? t.dim : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .on_click(action).child(svg(`mods/docugate-chrome/${icon}.svg`).size(14))
        .when(!collapsed, el => el.child(label));
      const { app, mode } = updates();
      const dot = div().size(6).rounded_full().bg(t.accent);
      return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).pt(4).pb(8).text_size(13)
        .when(collapsed, el => el.px(0).items_center())
        .child(row("settings", "settings", "Settings", false, () => run("app.settings"))
          .when(Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading))), el => el.child(collapsed ? dot.absolute().top(5).right(6) : dot)))
        .child(row("machine", "plus", "Add machine", true, () => run("mod.open", { name: "docugate-phone" })));
    }
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(10).gap(4).items_center().text_size(13.5)
      .when(window()?.platform === "macos" && !window()?.fullscreen && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().gap(8).items_center().child(image(`mods/docugate/${isLight(t.chrome) ? "avatar-light" : "avatar"}.svg`).size(20)).child(div().font_semibold().text_color(t.foreground).child("DocuGate"))))
      .when(!collapsed, el => el.child(this.button("search", svg("mods/docugate-chrome/search.svg").size(15), () => run("mod.open", { name: "picker" }))))
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", svg("mods/docugate-chrome/sidebar.svg").size(15), toggleSidebar)));
  }
}
