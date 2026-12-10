import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, focused, exec, readTextFile, watchFolder, theme, checking, layout, run } from "herdr";
import { parseGoals } from "./goals.js";
import { PRIORITISE, SET_UP, SET_UP_FEATURES, SECURITY_AUDIT, PRELAUNCH, WRITE_DOCS } from "./prompt.js";

// This panel's block id in the shown layout, so the › button can hide it (Alt+G brings it back).
function blockId(node) {
  if (!node || typeof node !== "object") return null;
  if (node.content?.mod === "docugate" && node.id) return node.id;
  for (const v of Object.values(node)) { const r = blockId(v); if (r) return r; }
  return null;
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
    this.follow(cx);
    if (checking()) return;
    // Cheap: only compares the focused folder; exec runs when it changes.
    cx.timer.every(1000, (cx) => this.follow(cx));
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
      await this.load(root, on);
      cx.notify();
      // shortcut: remote spaces load on focus only (watchFolder is local), poll them if people need it.
      if (!root || on || checking()) return;
      const norm = (p) => p.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();
      while (this.key === key) {
        const w = (this.watch = watchFolder(root));
        let paths;
        try { paths = await w; } catch { return; }
        if (this.key !== key) return;
        if (paths.some((p) => /(goals|features)\.md$/i.test(p) || norm(p) === norm(root))) {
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
    [this.goals, this.features] = await Promise.all([read("goals.md"), read("features.md")]);
  }

  async close() { this.watch?.cancel(); }

  render() {
    const t = theme();
    const id = blockId(layout());
    const collapsed = localStorage.getItem("collapsed") === "1";
    // Collapsing shrinks the block to a strip instead of hiding it, so the ‹ to reopen stays on screen.
    const setCollapsed = (on, cx) => {
      localStorage.setItem("collapsed", on ? "1" : "0");
      if (id) run("layout.resize", { id, px: on ? 36 : 320 });
      cx.notify();
    };
    const icon = (name, color, size = 14) => svg(`mods/docugate/${name}.svg`).size(size).flex_none().text_color(color);
    const iconButton = (key, el, onClick) => div().id(key).size(24).flex().items_center().justify_center().rounded(6)
      .hover((s) => s.bg(t.hover)).on_click(onClick).child(el);

    const tab = localStorage.getItem("tab") === "features" ? "features" : "goals";
    const setTab = (name, cx) => { localStorage.setItem("tab", name); cx.notify(); };
    const features = tab === "features";
    const goals = (features ? this.features : this.goals)?.goals ?? [];
    const criteria = goals.flatMap((g) => g.criteria);
    const doneAll = criteria.filter((c) => c.done).length;

    if (collapsed) {
      return v_flex().size_full().bg(t.surface).pt(10).gap(10).items_center()
        .child(iconButton("expand", icon("back", t.muted), (_e, cx) => setCollapsed(false, cx)))
        .child(icon("mark", t.foreground, 16))
        .when(criteria.length > 0, (el) => el.child(div().text_size(10).text_color(t.muted).child(`${doneAll}/${criteria.length}`)));
    }

    const head = h_flex().items_center().gap(8).h(28)
      .child(icon("mark", t.foreground, 18))
      .children(["goals", "features"].map((name) => div().id(`tab-${name}`).h(24).px(8).flex().items_center().rounded(6)
        .text_size(13).font_semibold().text_color(tab === name ? t.foreground : t.muted)
        .when(tab === name, (st) => st.bg(t.selected)).hover((st) => st.text_color(t.foreground))
        .on_click((_e, cx) => setTab(name, cx)).child(name === "goals" ? "Goals" : "Features")))
      .child(div().flex_1())
      .when(criteria.length > 0, (el) => el.child(div().text_size(12).text_color(t.muted).child(`${doneAll}/${criteria.length}`)))
      .when(!features && goals.length > 1 && !!this.root && !location().on, (el) => el.child(iconButton("prioritise", icon("sort", t.muted, 13),
        () => run("tab.new", { name: "Prioritise goals", folder: this.root, argv: ["claude", "--permission-mode", "plan"], task: PRIORITISE }))
        .tooltip("Prioritise: Claude puts the goals in order").accessibility_label("Prioritise goals")))
      .child(iconButton("collapse", icon("chevron", t.muted), (_e, cx) => setCollapsed(true, cx)));

    // H2: three buttons that open Claude in plan mode with a prepared prompt, in a new tab of this project.
    const ask = (name, task) => run("tab.new", { name, folder: this.root, argv: ["claude", "--permission-mode", "plan"], task });
    const actions = !this.root || location().on ? null : h_flex().gap(6).flex_wrap().children([
      ["audit", "Security audit", SECURITY_AUDIT], ["prelaunch", "Pre-launch check", PRELAUNCH], ["docs", "Write the docs", WRITE_DOCS],
    ].map(([key, label, task]) => div().id(`act-${key}`).h(26).px(10).flex().items_center().rounded(6)
      .border_1().border_color(t.border).text_size(12).text_color(t.foreground)
      .hover((st) => st.bg(t.hover)).on_click(() => ask(label, task))
      .tooltip(`Opens Claude in plan mode: it reports first and changes nothing until you approve`).child(label)));

    if (goals.length === 0) {
      const canSetUp = !!this.root && !location().on;
      return v_flex().size_full().bg(t.surface).px(12).py(8).gap(16).child(head)
        .child(v_flex().gap(6).pt(32).px(8).items_center()
          .child(image("mods/docugate/empty.svg").w(168).h(128))
          .child(div().pt(14).text_size(15).font_semibold().text_color(t.foreground)
            .child(!this.root ? "No project focused" : features ? "Describe your features" : "Give your agents a goal"))
          .child(div().text_size(12).text_color(t.muted).text_center()
            .child(!this.root ? `Click a terminal in a project to see its ${tab}.`
              : features ? "What each feature is for, what it does and what is left to build, in one features.md."
              : "Every person and agent here works toward the same goals.md."))
          .when(canSetUp, (el) => el.child(h_flex().id("set-up").mt(14).h(32).px(14).gap(6).items_center().rounded(8)
            .bg(t.solid).text_color(t.solid_foreground).text_size(13).font_semibold()
            .hover((st) => st.opacity(0.9))
            .on_click(() => run("tab.new", { name: `Set up ${tab}`, folder: this.root, argv: ["claude", "--permission-mode", "plan"], task: features ? SET_UP_FEATURES : SET_UP }))
            .child(`Set up ${tab}`)))
          .when(canSetUp, (el) => el.child(div().pt(4).text_size(11).text_color(t.dim).child(`or run docugate ${tab} init`))));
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

    // Features: every feature in file order; open one for its objective, status and checklist.
    if (features) {
      return v_flex().id("root").size_full().bg(t.surface).px(12).py(8).gap(12).overflow_y_scrollbar()
        .child(head)
        .when(!!actions, (el) => el.child(actions))
        .child(v_flex().gap(2).children(goals.map((g, i) => {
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

    const nowIndex = goals.findIndex((g) => state(g) !== "done");
    const now = goals[nowIndex];
    const rest = goals.map((g, i) => [g, i]).filter(([, i]) => i !== nowIndex);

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

    return v_flex().id("root").size_full().bg(t.surface).px(12).py(8).gap(12).overflow_y_scrollbar()
      .child(head)
      .when(!!actions, (el) => el.child(actions))
      .when(!!nowCard, (el) => el.child(nowCard))
      .child(v_flex().gap(2).children(rest.map(([g, i]) => {
        const s = state(g), [d, n] = count(g), key = `g${i}`, open = !!this.open?.[key];
        return v_flex().gap(8).pb(open ? 8 : 0)
          .child(h_flex().id(key).h(32).px(6).gap(8).items_center().rounded(6)
            .hover((st) => st.bg(t.hover)).on_click(toggle(key))
            .child(icon(s, tone(s)))
            .child(div().flex_1().min_w(0).truncate().text_size(13)
              .text_color(s === "done" ? t.muted : t.foreground).child(g.title))
            .child(div().text_size(12).text_color(t.muted).child(`${d}/${n}`)))
          .when(open, (el) => el.child(criteriaList(g, key)));
      })));
  }
}
