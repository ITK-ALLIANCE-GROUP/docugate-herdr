// Mind map window: graphify's map of the repo (graphify-out/graph.json), drawn the way the DocuGate panel
// draws everything. Two tabs:
// - Map: groups (graphify's communities) → their most-linked parts → what a part links to.
// - Graph: the whole thing as a sphere: drag to turn, scroll to zoom, click a dot (or search) to see its links.
// Opened by Docu tabs → Memory → Mind map. Props: { root, overlay }.
import { View, div, svg, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, appHome, theme, props, closeOverlay, checking, readTextFile } from "herdr";

// Herdr opened from the app menu may lack nvm's PATH: use the Node the installer ran with.
let nodeP; const node = () => nodeP ??= readTextFile(`${appHome()}/data/docugate/node-path`).then((p) => p?.trim() || "node").catch(() => "node");

// The sphere's drawing square, in px.
const SIDE = 520;
// A press on a control must not start dragging the window.
const still = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
// A theme colour with transparency (theme colours are #rrggbb).
const fade = (c, a) => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? c + Math.round(a * 255).toString(16).padStart(2, "0") : c);

// Turn a point on the sphere: yaw about the vertical axis, then pitch about the horizontal one.
export function turn([x, y, z], yaw, pitch) {
  const x1 = x * Math.cos(yaw) + z * Math.sin(yaw), z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
  return [x1, y * Math.cos(pitch) - z1 * Math.sin(pitch), y * Math.sin(pitch) + z1 * Math.cos(pitch)];
}
// The yaw and pitch that bring a point to the front, facing you.
export function face([x, y, z]) {
  const yaw = Math.atan2(-x, z);
  return [yaw, Math.atan2(y, Math.hypot(x, z))];
}

export default class MindMap extends View {
  init(_props, cx) {
    this.tab = "map";
    this.groups = null; this.group = null; this.part = null; this.parts = new Map();
    this.sphere = null; this.yaw = 0.6; this.pitch = -0.25; this.zoom = 1;
    this.search = InputState.new({ placeholder: "Find a file or function, then Enter" });
    this.search.on("submit", (_e, cx) => {
      const q = this.search.value().trim().toLowerCase(), nodes = this.sphere?.nodes ?? [];
      const hit = q && (nodes.find((n) => n.label.toLowerCase() === q) ?? nodes.find((n) => n.label.toLowerCase().includes(q) || n.file?.toLowerCase().includes(q)));
      this.found = q && !hit ? `Nothing called "${q}" among the ${nodes.length} most-linked parts.` : null;
      if (hit) this.select(hit.id, cx); else cx.notify();
    });
    if (checking()) return;
    this.ask(["groups"]).then((r) => { this.groups = r.groups ?? []; this.error = r.error; this.group = this.groups[0]?.id ?? null; cx.notify(); });
  }

  ask(args) {
    const [cmd, ...rest] = args;
    return node().then((n) => exec(n, [`${appHome()}/mods/docugate/mindmap.mjs`, cmd, props()?.root, ...rest], { timeout: 60_000 }))
      .then((r) => JSON.parse(r.stdout.trim().split(/\r?\n/).pop() || "{}"), () => ({ error: "Could not read the map." }));
  }

  pick(id, cx) {
    this.part = id; cx.notify();
    if (!this.parts.has(id)) this.ask(["part", id]).then((r) => { this.parts.set(id, r.part); cx.notify(); });
  }

  // On the sphere: select a part, turn it to the front, and load its links.
  select(id, cx) {
    const n = this.sphere?.nodes.find((x) => x.id === id);
    if (n) [this.yaw, this.pitch] = face([n.x, n.y, n.z]);
    this.pick(id, cx);
  }

  openGraph(cx) {
    this.tab = "graph"; cx.notify();
    if (!this.sphere) this.ask(["sphere"]).then((r) => { this.sphere = r.nodes ? r : { error: r.error ?? "Could not read the map.", nodes: [], edges: [] }; cx.notify(); });
  }

  render() {
    const t = theme(), root = props()?.root ?? "", name = root.split(/[\\/]/).pop();
    const close = () => closeOverlay(props()?.overlay);
    const tabs = h_flex().gap(4).p(2).rounded(8).bg(t.background)
      .children([["map", "Map"], ["graph", "Graph"]].map(([k, label]) => still(div().id(`tab-${k}`).w(80).h(26).flex().items_center().justify_center().rounded(6)
        .text_size(12).cursor_pointer().bg(this.tab === k ? t.raised : t.background).text_color(this.tab === k ? t.foreground : t.muted)
        .hover((st) => st.text_color(t.foreground)).on_click((_e, cx) => k === "graph" ? this.openGraph(cx) : (this.tab = k, cx.notify()))).child(label)));
    return v_flex().size_full().bg(t.surface).rounded(12).border_1().border_color(t.border).p(14).gap(12)
      .child(h_flex().gap(10).items_center()
        .child(svg("mods/docugate/s-memory.svg").size(16).text_color(t.foreground))
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(14).font_semibold().text_color(t.foreground).child(`Mind map · ${name}`))
          .child(div().text_size(11).text_color(t.dim).child(this.tab === "graph" ? "Drag to turn · scroll to zoom · click a dot" : "graphify's map of the code. Drag the header to move.")))
        .child(tabs)
        .child(still(div().id("close").size(26).flex().items_center().justify_center().rounded(6).text_size(14).text_color(t.muted)
          .hover((st) => st.bg(t.hover)).on_click(close)).child("✕")))
      .child(this.tab === "graph" ? this.graphView(t) : this.mapView(t));
  }

  row(t, key, on, label, sub, right, onClick) {
    return still(h_flex().id(key).px(8).py(6).gap(8).items_center().rounded(6).cursor_pointer()
      .bg(on ? t.raised : t.surface).hover((st) => st.bg(on ? t.raised : t.hover)).on_click(onClick))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(13).text_color(t.foreground).when(on, (el) => el.font_semibold()).child(label))
        .when(!!sub, (el) => el.child(div().truncate().text_size(11).text_color(t.muted).child(sub))))
      .when(right != null, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(String(right))));
  }

  note(t, text) { return div().px(8).text_size(12).text_color(t.dim).child(text); }

  // A part's card: what it is and its links both ways; a click on a link goes there.
  card(t, onLink) {
    const part = this.part && this.parts.get(this.part);
    if (!this.part) return [this.note(t, "Pick a part to see what it uses and what uses it.")];
    if (!part) return [this.note(t, "Reading...")];
    const links = (list, word) => list.map((l, i) => this.row(t, `${word}-${i}`, false, l.label, `${l.relation} · ${l.file ?? "outside the repo"}`, null, (_e, cx) => onLink(l.id, cx)));
    return [v_flex().px(8).pb(6).gap(2)
        .child(div().text_size(13).font_semibold().text_color(t.foreground).child(part.label))
        .child(div().text_size(11).text_color(t.muted).child(`${part.file ?? ""}${part.at ? ` ${part.at}` : ""}${part.group ? ` · ${part.group}` : ""}`)),
      this.note(t, `Uses · ${part.out.length}`), ...links(part.out, "out"),
      this.note(t, `Used by · ${part.in.length}`), ...links(part.in, "in")];
  }

  column(t, title, children, width) {
    return v_flex().when(!width, (el) => el.flex_1()).when(!!width, (el) => el.w(width).flex_none()).min_w(0).h_full().gap(6)
      .child(div().px(6).text_size(11).font_semibold().text_color(t.dim).child(title))
      .child(v_flex().id(`col-${title}`).flex_1().min_h(0).gap(2).overflow_y_scrollbar().children(children));
  }

  mapView(t) {
    const groups = this.groups ?? [], group = groups.find((g) => g.id === this.group);
    if (this.groups === null) return this.note(t, "Reading the map...");
    if (this.error || !groups.length) return this.note(t, this.error ?? "The map is empty. Rebuild it from Memory → Mind map.");
    return h_flex().flex_1().min_h(0).gap(12).items_start()
      .child(this.column(t, "GROUPS", groups.map((g) => this.row(t, `g-${g.id}`, g.id === this.group, g.name, null, g.size,
        (_e, cx) => { this.group = g.id; this.part = null; cx.notify(); }))))
      .child(this.column(t, group ? group.name.toUpperCase() : "PARTS", (group?.parts ?? []).map((p) => this.row(t, `p-${p.id}`, p.id === this.part, p.label, p.file, p.links,
        (_e, cx) => this.pick(p.id, cx)))))
      .child(this.column(t, "LINKS", this.card(t, (id, cx) => this.pick(id, cx))));
  }

  // The sphere: every dot a part, coloured by its group; lines are links. The back half is dimmed.
  graphView(t) {
    const s = this.sphere;
    if (!s) return this.note(t, "Laying out the graph...");
    if (s.error) return this.note(t, s.error);
    // Drawn in a fixed square, centred in the stage, so it needs no measuring; zoom spills past it.
    const W = SIDE, H = SIDE, R = SIDE * 0.44 * this.zoom, cx0 = W / 2, cy0 = H / 2;
    const at = s.nodes.map((n) => { const [x, y, z] = turn([n.x, n.y, n.z], this.yaw, this.pitch); return [cx0 + x * R, cy0 - y * R, z]; });
    const palette = [...new Set([t.accent, t.done, t.address, t.status, t.parent, t.error, t.muted].filter(Boolean))];
    const sel = this.part ? s.nodes.findIndex((n) => n.id === this.part) : -1;
    const near = new Set(sel < 0 ? [] : s.edges.filter(([a, b]) => a === sel || b === sel).map(([a, b]) => (a === sel ? b : a)));
    const win = globalThis.window, layers = [];
    const lines = (list, width, color) => {
      if (!list.length) return;
      const p = PathBuilder.stroke(width);
      for (const [a, b] of list) p.move_to(at[a][0], at[a][1]).line_to(at[b][0], at[b][1]);
      layers.push(win.paint_path(p.build(), color).absolute().top(0).left(0).size_full());
    };
    const front = (i) => at[i][2] > -0.15;
    lines(s.edges.filter(([a, b]) => !front(a) && !front(b)), 1, fade(t.border, 0.35));
    lines(s.edges.filter(([a, b]) => front(a) || front(b)), 1, fade(t.border, sel < 0 ? 0.9 : 0.45));
    lines(sel < 0 ? [] : s.edges.filter(([a, b]) => a === sel || b === sel), 2, t.accent);
    // Dots: small round boxes (one filled path of hundreds of shapes takes the host too long), coloured by
    // group, bigger for more links; the back half smaller and faded, drawn first so the front sits on top.
    const order = s.nodes.map((_, i) => i).sort((a, b) => at[a][2] - at[b][2]);
    for (const i of order) {
      const n = s.nodes[i], back = !front(i), c = palette[n.g % palette.length];
      const r = Math.round(((back ? 1.5 : 2.5) + Math.min(4, Math.sqrt(n.links) / 3) * (back ? 0.5 : 1)) * Math.max(0.7, Math.min(1.6, this.zoom)));
      layers.push(div().absolute().left(at[i][0] - r).top(at[i][1] - r).size(r * 2).rounded(r)
        .bg(i === sel ? t.foreground : back ? fade(c, 0.3) : c));
    }
    // Names: the busiest parts in front, and the selected one with its neighbours.
    const named = new Set(s.nodes.map((n, i) => [n.links, i]).filter(([, i]) => front(i) && at[i][2] > 0.35).sort((a, b) => b[0] - a[0]).slice(0, 18).map(([, i]) => i));
    if (sel >= 0) { named.add(sel); near.forEach((i) => named.add(i)); }
    const labels = [...named].map((i) =>
      div().absolute().left(at[i][0] + 6).top(at[i][1] - 8).px(4).rounded(4).bg(fade(t.surface, 0.8)).text_size(i === sel ? 12 : 11)
        .text_color(i === sel ? t.accent : near.has(i) ? t.foreground : t.muted).when(i === sel, (el) => el.font_semibold()).child(s.nodes[i].label));
    // Drag turns it, a click without a drag picks the nearest dot, the wheel zooms.
    const square = div().id("sphere").relative().size(SIDE).flex_none().cursor_pointer()
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.drag = { x: e.position.x, y: e.position.y, moved: false }; })
      .on_mouse_move((e, cx) => {
        if (!this.drag || e.pressed_button !== "left") return;
        const dx = e.position.x - this.drag.x, dy = e.position.y - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) < 2) return;
        this.yaw += dx * 0.008; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dy * 0.008));
        this.drag = { x: e.position.x, y: e.position.y, moved: true }; cx.notify();
      })
      .on_mouse_up("left", (e, cx) => {
        const d = this.drag; this.drag = null;
        if (!d || d.moved || !e.local_position) return;
        let best = -1, dist = 14 * 14;
        at.forEach(([x, y, z], i) => { if (z < -0.15) return; const dd = (x - e.local_position.x) ** 2 + (y - e.local_position.y) ** 2; if (dd < dist) { dist = dd; best = i; } });
        if (best >= 0) this.pick(s.nodes[best].id, cx); else { this.part = null; cx.notify(); }
      })
      .on_scroll_wheel((e, cx) => { this.zoom = Math.max(0.5, Math.min(4, this.zoom * (1 - e.delta.y * 0.002))); cx.notify(); })
      .children(layers).children(labels);
    const stage = still(div().id("stage").relative().flex_1().min_w(0).h_full().rounded(10).bg(t.background).overflow_hidden().flex().items_center().justify_center())
      .child(square)
      .child(div().absolute().left(10).bottom(8).text_size(11).text_color(t.dim)
        .child(`${s.nodes.length} most-linked parts of ${s.total.toLocaleString()} · ${s.edges.length.toLocaleString()} links · ${s.groups.length} groups`));
    return h_flex().flex_1().min_h(0).gap(12)
      .child(stage)
      .child(v_flex().w(300).flex_none().h_full().gap(8)
        .child(still(div().id("find").h(30).px(10).flex().items_center().rounded(8).border_1().border_color(t.border).cursor_text())
          .child(Input.new(this.search).h_full().text_size(12).text_color(t.foreground)))
        .when(!!this.found, (el) => el.child(this.note(t, this.found)))
        .child(this.column(t, "SELECTED", this.card(t, (id, cx) => this.select(id, cx)))));
  }
}
