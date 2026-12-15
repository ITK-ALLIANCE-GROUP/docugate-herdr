// Add machine, the DocuGate way: give this PC a name and a password, and the DocuGate phone app
// on the same Wi-Fi finds it by that name. Saving starts the phone server (server/server.mjs)
// as the Herdr terminal "docugate-phone"; docugate-chrome starts it again whenever Herdr opens.
// Opened from the sidebar's Add machine (`mod.open docugate-phone`). It never sends you to Herdr's ssh dialog:
// Add machine here means this PC, found by the phone app.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { hc, exec, home, appHome, readTextFile, writeTextFile, theme, props, closeOverlay, run } from "herdr";

// Herdr opened from the app menu may lack nvm's PATH: use the Node the installer ran with.
let nodeP; const node = () => nodeP ??= readTextFile(`${appHome()}/data/docugate/node-path`).then((p) => p?.trim() || "node").catch(() => "node");

import * as fs from "fs/promises";
import { qrSvg } from "./qr.js";

const CONFIG = () => `${home()}/.docugate/remote.json`;
const SERVER = () => `${appHome()}/mods/docugate-phone/server/server.mjs`;

/** Starts the phone server unless it already runs. Same as in docugate-chrome. */
async function startPhone() {
  const r = await hc(["get", "docugate-phone", "--json"]).catch(() => null);
  if (/"state"\s*:\s*"live"/.test(r?.stdout ?? "")) return;
  await hc(["rm", "docugate-phone"]).catch(() => null);
  await hc(["run", "--bg", "--name", "docugate-phone", "--no-notify", "--label", "docugate=phone", await node(), SERVER()]);
}

export default class PhoneAdd extends View {
  init(_props, cx) {
    this.name = InputState.new({ placeholder: "A name you'll recognise, like Studio PC" });
    this.password = InputState.new({ placeholder: "At least 6 characters" });
    this.password.set_masked(true);
    for (const input of [this.name, this.password]) {
      input.on("change", (_e, cx) => { this.error = ""; cx.notify(); });
      input.on("submit", (_e, cx) => this.save(cx));
    }
    this.state = "idle"; // idle | saving | saved
    this.error = "";
    this.current = null; // the name it is visible as now
    this.view = "form"; // "list" once this PC is set up, "form" to set or change its name and password
    this.handle = cx.focus_handle();
    cx.spawn(async (cx) => {
      const text = await readTextFile(CONFIG()).catch(() => null);
      let saved = {};
      try { saved = JSON.parse(text ?? "{}"); } catch {}
      const host = (await exec("hostname").catch(() => null))?.stdout?.trim() ?? "";
      this.name.set_value(saved.name ?? host);
      if (saved.hash) {
        const r = await hc(["get", "docugate-phone", "--json"]).catch(() => null);
        if (/"state"\s*:\s*"live"/.test(r?.stdout ?? "")) this.current = saved.name ?? host;
      }
      if (this.current) { this.view = "list"; this.diagnose(cx); }
      this.password.focus();
      cx.notify();
    });
  }

  save(cx) {
    const name = this.name.value().trim();
    const password = this.password.value();
    if (!name) { this.error = "Give this PC a name."; cx.notify(); return; }
    if (password.length < 6) { this.error = "The password needs at least 6 characters."; cx.notify(); return; }
    this.state = "saving";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        // The password goes through a file the server deletes at once, never on a command line.
        const file = `${home()}/.docugate-password-${Date.now()}`;
        await writeTextFile(file, password, null);
        const r = await exec(await node(), [SERVER(), "--password-file", file, "--name", name], { timeout: 20000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || "It could not save.").trim());
        // A running server keeps the old password in memory: start it again.
        await hc(["kill", "docugate-phone"]).catch(() => null);
        await startPhone();
        this.current = name;
        this.state = "saved";
        this.view = "list";
        this.password.set_value("");
        this.diagnose(cx);
      } catch (e) {
        this.state = "idle";
        this.error = /ENOENT|not found|not recognized/i.test(String(e?.message ?? e))
          ? "Node.js is needed on this PC. Install it from nodejs.org, then try again."
          : String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  // What a phone on this Wi-Fi meets: the server answering, this PC's addresses, a Linux firewall in the way.
  diagnose(cx) {
    cx.spawn(async (cx) => {
      const r = await exec(await node(), [SERVER(), "--check"], { timeout: 15000 }).catch(() => null);
      try { this.health = JSON.parse(r?.stdout ?? ""); } catch { this.health = null; }
      await this.makeQr();
      cx.notify();
    });
  }

  /** A QR code with this PC's addresses, for the app's "Scan the QR code" (no address to type). */
  async makeQr() {
    const a = this.health?.addresses ?? [];
    const ips = (a.some((x) => x.answers) ? a.filter((x) => x.answers) : a).map((x) => x.ip).slice(0, 4);
    if (!ips.length) { this.qr = null; return; }
    // A dot folder, so writing here doesn't reload the mod; a new name per code, so the image isn't cached stale.
    const dir = "mods/docugate-phone/.cache", name = `${dir}/qr-${ips.join("_").replace(/\./g, "-")}.svg`;
    try {
      await fs.mkdir(`${appHome()}/${dir}`, { recursive: true });
      await fs.writeFile(`${appHome()}/${name}`, qrSvg(`docugate-remote:${ips.join(",")}`));
      this.qr = name;
    } catch { this.qr = null; }
  }

  close() { closeOverlay(props().overlay); }

  field(t, id, label, input) {
    return v_flex().gap(6)
      .child(div().text_size(11.5).font_medium().text_color(t.dim).child(label))
      .child(Input.new(input).id(id).h(34).px(10).items_center().rounded(8).border_1().border_color(t.input)
        .bg(t.background).text_size(13).text_color(t.foreground));
  }

  row(t, id, name, sub, right) {
    return h_flex().id(id).h(44).px(10).gap(10).items_center().rounded(8)
      .child(svg("mods/docugate-chrome/monitor.svg").size(15).text_color(t.muted))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(13).text_color(t.foreground).child(name))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(sub)))
      .child(right ?? div());
  }

  helpPhone(t) {
    const h = this.health;
    const ips = h.addresses.map((a) => a.ip);
    const line = (text) => div().text_size(12).line_height("18px").text_color(t.muted).child(text);
    const box = v_flex().gap(6).p(12).rounded(8).bg(t.background).border_1().border_color(t.border)
      .child(div().text_size(12.5).font_medium().child("Phone can't find this PC?"));
    if (!h.running) return box.child(line("The phone server is not running.")).child(h_flex().child(this.button(t, "dp-start", "Start it", (_e, cx) => {
      cx.spawn(async (cx) => { await startPhone().catch(() => null); this.diagnose(cx); });
    })));
    if (!ips.length) return box.child(line("This PC is not on a network. Join the same Wi-Fi as your phone."));
    box.child(line(`In the app, tap Type the address and enter ${ips.map((ip) => `${ip}`).join(" or ")}.`));
    if (h.firewall) box.child(line(`${h.firewall.maybe ? "If a firewall is on, it" : "The firewall (" + h.firewall.name + ")"} blocks the phone. Allow it opens a terminal that runs this and asks for your password:`))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).p(6).rounded(6).bg(t.raised).text_size(11.5).font_family("monospace").child(h.firewall.fix))
        .child(this.button(t, "dp-copy", this.copied ? "Copied" : "Copy", (_e, cx) => { cx.write_to_clipboard(h.firewall.fix); this.copied = true; cx.notify(); }))
        // A terminal, not pkexec: many desktops (Omarchy included) run no polkit agent to ask for the password.
        .child(this.button(t, "dp-allow", "Allow it", () => { this.close(); run("tab.new", { name: "Allow DocuGate phone", argv: ["sh", "-c", `${h.firewall.fix}; echo; echo "Press Enter to close."; read _`] }); }, true)));
    return box.child(line("Some Wi-Fi (guest or office networks) keeps devices apart: then use a home network or your phone's hotspot."));
  }

  button(t, id, label, onClick, solid) {
    return div().id(id).h(30).px(12).flex().items_center().rounded(7).text_size(12.5).font_medium().cursor_pointer()
      .when(solid, (el) => el.bg(t.solid).text_color(t.solid_foreground))
      .when(!solid, (el) => el.border_1().border_color(t.input).bg(t.raised).text_color(t.foreground).hover((s) => s.bg(t.hover)))
      .on_click(onClick).child(label);
  }

  render() {
    const t = theme();
    const saving = this.state === "saving";
    const head = h_flex().items_center()
      .child(div().flex_1().text_size(15).font_semibold().child(this.view === "list" ? "Machines" : "Add this PC to the DocuGate app"))
      .child(div().id("dp-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc"));
    const frame = v_flex().id("docugate-phone").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .w_full().p(18).gap(14).bg(t.popover).text_color(t.foreground).child(head);

    if (this.view === "list") {
      return frame
        .child(v_flex().gap(2)
          .child(this.row(t, "dp-this", this.current, this.state === "saved" ? "Saved. Your phone can see it in the DocuGate app" : "This PC · your phone can see it in the DocuGate app",
            this.button(t, "dp-change", "Change", (_e, cx) => { this.view = "form"; this.state = "idle"; this.password.focus(); cx.notify(); }))))
        .when(Boolean(this.qr), (el) => el.child(h_flex().gap(14).items_center().p(12).rounded(8).bg(t.background).border_1().border_color(t.border)
          .child(image(this.qr).size(132).flex_none())
          .child(v_flex().gap(4).flex_1()
            .child(div().text_size(12.5).font_medium().child("Connect with your phone's camera"))
            .child(div().text_size(12).line_height("18px").text_color(t.muted)
              .child("In the DocuGate app, tap Connect your PC, then Scan the QR code. Then type this PC's password.")))))
        .when(Boolean(this.health), (el) => el.child(this.helpPhone(t)))
        .child(h_flex().justify_end()
          .child(this.button(t, "dp-done", "Done", () => this.close(), true)));
    }

    return frame
      .child(div().text_size(12.8).line_height("19px").text_color(t.muted)
        .child("Your phone finds this PC by its name on the same Wi-Fi. You type the password once on the phone."))
      .child(this.field(t, "dp-name", "Name", this.name))
      .child(this.field(t, "dp-password", this.current ? "New password" : "Password", this.password))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12.5).text_color(t.foreground).child(this.error)))
      .child(h_flex().items_center().gap(12)
        .child(div().id("dp-other").flex_1().text_size(12).text_color(t.dim).cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .when(Boolean(this.current), (el) => el.on_click((_e, cx) => { this.view = "list"; this.error = ""; cx.notify(); }).child("Back to machines")))
        .child(div().id("dp-save").h(34).px(16).flex().items_center().rounded(8).bg(t.solid).text_color(t.solid_foreground)
          .text_size(12.5).font_medium().cursor_pointer().when(saving, (el) => el.opacity(0.5))
          .on_click((_e, cx) => { if (!saving) this.save(cx); })
          .child(saving ? "Saving…" : "Save")));
  }
}
