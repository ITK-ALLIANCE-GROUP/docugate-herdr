// A lazy file browser for the focused pane's folder: edits text files, previews images.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, writeTextFile, watchFolder, theme, settings, window, props, appHome, checking, nextCommand, terminalRows } from "herdr";
import { selectedPath, cellsText } from "./selpath.js";
import * as fs from "fs/promises";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
/** The file named by the text selected in the focused terminal (a path Claude printed), relative to root. */
function selectionPath(root) {
  const f = focused(), sel = f?.selection;
  if (!f?.terminal || !sel) return null;
  const [a, b] = sel.start.row < sel.end.row || (sel.start.row === sel.end.row && sel.start.col <= sel.end.col) ? [sel.start, sel.end] : [sel.end, sel.start];
  if (b.row - a.row > 2) return null; // a path, not a paragraph
  // shortcut: wide characters (CJK, emoji) before the path shift columns; good enough for paths in English output.
  const r = terminalRows(f.terminal, a.row, b.row - a.row + 1);
  return r ? selectedPath(cellsText(r.rows, a, b), root) : null;
}
const under = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;
// Git prints "C:/Users/x" while the pane may say "c:\Users\x": one spelling for the change marks.
const markKey = (p) => window()?.platform === "windows" ? p.replace(/\\/g, "/").toLowerCase() : p;

// DocuGate: a copy of Herdr's shipped Files mod (Apache-2.0) with a right-click menu on each file and folder.
/** Shows the file selected in the system's file manager (folders open themselves). Local files only. */
function reveal(full, dir) {
  const platform = window()?.platform;
  if (platform === "windows") {
    const p = full.replace(/\//g, "\\");
    // Two arguments: as one, a path with spaces is quoted whole ("/select,C:\\a b") and explorer opens Documents.
    return exec("explorer", dir ? [p] : ["/select,", p]).catch(() => null);
  }
  if (platform === "macos") return exec("open", dir ? [full] : ["-R", full]).catch(() => null);
  return exec("xdg-open", [dir ? full : full.replace(/\/[^/]*$/, "") || "/"]).catch(() => null);
}
/** Opens a folder or file in VS Code through its vscode:// link, so no shell or PATH lookup is needed. */
function openInCode(full) {
  const p = full.replace(/\\/g, "/");
  const url = `vscode://file${p.startsWith("/") ? "" : "/"}${encodeURI(p)}`;
  const platform = window()?.platform;
  return exec(platform === "windows" ? "explorer" : platform === "macos" ? "open" : "xdg-open", [url]).catch(() => null);
}
/** Opens a new email to support in the system's mail app, as Reveal opens folders. */
function feedback(state) {
  const url = `mailto:support@itkgrp.com?subject=${encodeURIComponent(`DocuGate Files: ${state}`)}`;
  const platform = window()?.platform;
  return exec(platform === "windows" ? "explorer" : platform === "macos" ? "open" : "xdg-open", [url]).catch(() => null);
}
// Images are copied here because image() only loads from Herdr's folder; a dot folder doesn't hot-reload the mod.
const CACHE = "mods/docugate-files/.cache";
const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg"]);
// Herdr has no close hook, so each copy stamps the image it shows every 500 ms (closed copies' timers stop);
// a sweep deletes images nobody has stamped for 5 s. Copies share one VM, so the stamps are shared.
const shown = globalThis[Symbol.for("docugate.files.shown.v2")] ??= new Map();
async function sweep() {
  const cache = `${appHome()}/${CACHE}`;
  for (const name of await fs.readdir(cache).catch(() => [])) {
    const path = `${CACHE}/${name}`;
    if (Date.now() - (shown.get(path) ?? 0) > 5000) { shown.delete(path); await fs.unlink(`${cache}/${name}`).catch(() => {}); }
  }
}
const MAX_TEXT = 500_000, MAX_IMAGE = 20 * 1024 * 1024;
const extOf = (p) => (p.match(/\.([^./\\]+)$/)?.[1] ?? "").toLowerCase();
const LANG ={ ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.refresh(cx);
    cx.timer.every(500, cx => { if (this.doc?.image) shown.set(this.doc.image, Date.now()); this.refreshIfDue(cx); });
    if (checking()) return;
    cx.spawn(async cx => { for (;;) { if (await nextCommand() === "save") this.save(cx); cx.notify(); } });
    cx.spawn(sweep);
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? under(root, path) : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        // Unsaved edits travel with the folder, so focusing another pane never loses them.
        const keep = this.doc?.dirty ? this.doc : null;
        this.saved.set(this.context.key, { folders: this.folders, file: this.doc?.path, doc: keep });
        if (keep) this.doc = null;
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.show(null); this.error = null; this.limited = false;
      this.loading = false;
      if (saved?.doc) this.doc = saved.doc;
      else if (saved?.file) this.show(saved.file, cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[markKey(under(root, entry.slice(3)))] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  /** Opens a file: an editor for text (read-only on another machine), a fitted preview for images. */
  show(path, cx) {
    const old = this.doc;
    this.doc = null; this.more = false;
    old?.code?.release();
    if (old?.image) { shown.delete(old.image); fs.unlink(`${appHome()}/${old.image}`).catch(() => {}); }
    if (!path || !cx) return;
    const context = this.context, on = this.on, ext = extOf(path);
    const d = this.doc = { path, full: under(this.root, path), on };
    const live = () => this.doc === d && this.current(context);
    const fail = (line, details, retry) => { if (live()) d.error = [line, details, retry]; };
    cx.spawn(async cx => {
      try {
        if (IMAGES.has(ext)) {
          if (on) return fail("Image not on this computer", "Images on another machine can't be previewed yet. Open the file there.");
          const bytes = await fs.readFile(d.full);
          if (bytes.length > MAX_IMAGE) return fail("Image too large", `Previews stop at 20 MB; this image is ${Math.round(bytes.length / 1048576)} MB.`);
          await fs.mkdir(`${appHome()}/${CACHE}`, { recursive: true });
          const name = `${CACHE}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
          await fs.writeFile(`${appHome()}/${name}`, bytes);
          if (this.doc === d) shown.set(d.image = name, Date.now()); else fs.unlink(`${appHome()}/${name}`).catch(() => {});
          sweep();
          return;
        }
        const text = await readTextFile(d.full, { on });
        if (text === null) return fail("File not found", `${d.full} was moved or deleted.`, true);
        if (text.includes("\0")) return fail("Binary file", "This file holds binary data, so it can't be edited as text.");
        if (text.length >= MAX_TEXT) return fail("File too large", "Files over 500 KB open in your own editor, not here.");
        if (!live()) return;
        const t = theme();
        d.code = EditorState.new({ language: LANG[ext] ?? (ext || "txt"), readonly: Boolean(on), value: text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
        // `disk` is what writeTextFile expects on disk; `base` is the editor's own copy of it, in case it changes line endings.
        d.disk = text; d.base = d.code.value(); d.crlf = text.includes("\r\n");
        d.code.on("change", (_e, cx) => { d.dirty = d.code.value() !== d.base; cx.notify(); });
      } catch (e) {
        const why = String(e?.message ?? e);
        const line = /exceeds/i.test(why) ? "File too large" : /utf-8/i.test(why) ? "Not a text file" : "Can't open this file";
        fail(line, why.replace(/^`[^`]*`: /, ""), line === "Can't open this file");
      }
      finally { cx.notify(); }
    });
  }

  /** Saves only over the text that was read, so a file changed on disk is never overwritten. */
  save(cx) {
    const d = this.doc;
    if (!d?.code || d.on || d.saving || !d.dirty) return;
    const value = d.code.value(), text = d.crlf ? value.replace(/\r?\n/g, "\r\n") : value;
    d.saving = true; d.conflict = null;
    cx.spawn(async cx => {
      try {
        await writeTextFile(d.full, text, d.disk);
        d.disk = text; d.base = value; d.dirty = d.code.value() !== value;
        if (d.leaving && !d.dirty && this.doc === d) this.show(null);
      } catch (e) { d.conflict = String(e?.message ?? e); }
      finally { d.saving = false; cx.notify(); }
    });
  }

  button(id, label, act, t, solid) {
    return div().id(id).h(24).px(10).flex().items_center().rounded(6).text_size(12).cursor_pointer()
      .when(solid, el => el.bg(t.solid).text_color(t.solid_foreground))
      .when(!solid, el => el.border_1().border_color(t.border).hover(s => s.bg(t.hover)))
      .on_click((_e, cx) => { act(cx); cx.notify(); }).child(label);
  }

  /** An empty or failed state: a small graphic, one line, and details plus Feedback behind More info. */
  empty(icon, line, details, t, action) {
    return v_flex().id("files-empty").flex_1().min_h(0).items_center().justify_center().gap(10).p(16)
      .child(div().size(48).rounded(24).bg(t.raised).flex().items_center().justify_center()
        .child(svg(`mods/docugate-files/${icon}.svg`).size(20).text_color(t.dim)))
      .child(div().text_color(t.muted).child(line))
      .when(Boolean(action), el => el.child(action))
      .child(h_flex().id("files-more").h(24).px(6).rounded(6).hover(s => s.bg(t.hover)).gap(4).items_center().cursor_pointer().text_size(12).text_color(t.dim)
        .on_click((_e, cx) => { this.more = !this.more; cx.notify(); })
        .child(svg(`mods/docugate-files/chevron-${this.more ? "down" : "right"}.svg`).size(12)).child("More info"))
      .when(Boolean(this.more), el => el.child(v_flex().max_w(260).gap(10).items_center()
        .child(div().text_size(12).text_color(t.dim).text_center().child(details))
        .child(this.button("files-feedback", "Feedback", () => feedback(line.toLowerCase()), t))));
  }

  /** The open file: its editor or image, or why it can't be shown. */
  viewer(t) {
    const d = this.doc, font = settings();
    if (d.error) return this.empty("file", d.error[0], d.error[1], t, d.error[2] && this.button("files-retry", "Retry", cx => this.show(d.path, cx), t));
    if (d.image) return div().id("files-image").flex_1().min_h(0).p(12).child(image(d.image).size_full());
    if (!d.code) return div().p(12).text_color(t.dim).child("Loading");
    const bar = (line, ...actions) => h_flex().flex_none().h(36).px(12).gap(8).items_center().border_b(1).border_color(t.border).text_size(12)
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(line)).children(actions);
    return v_flex().flex_1().min_h(0)
      .when(Boolean(d.conflict), el => el.child(bar(/stale|match|changed/i.test(d.conflict) ? "Changed on disk" : "Not saved",
        this.button("files-reload", "Reload", cx => this.show(d.path, cx), t))))
      .when(Boolean(d.leaving && d.dirty), el => el.child(bar("Unsaved changes",
        this.button("files-discard", "Discard", () => this.show(null), t))))
      .child(Editor.new(d.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0));
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[markKey(under(this.root, path))];
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => { this.menu = null; entry.dir ? this.toggle(path, cx) : this.show(path, cx); })
        .on_mouse_down("right", (_e, cx) => { this.menu = this.menu === path ? null : path; this.copied = null; cx.notify(); })
        .child(entry.dir ? svg(`mods/docugate-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/docugate-files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (this.menu === path) out.push(this.menuRow(path, entry.dir, depth, t));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  menuRow(path, dir, depth, t) {
    const full = under(this.root, path);
    const item = (id, label, act) => div().id(`fm-${id}-${path}`).px(8).py(4).rounded(5).cursor_pointer().text_size(12)
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { act(); cx.notify(); }).child(label);
    return v_flex().id(`fm-${path}`).flex_none().ml(8 + depth * 18 + 19).mr(8).mb(2).p(4).rounded(7).bg(t.raised).border_1().border_color(t.border)
      .when(!this.on, (el) => el.child(item("reveal", dir ? "Open folder" : "Open file location", () => { reveal(full, dir); this.menu = null; })))
      .child(div().id(`fm-copy-${path}`).px(8).py(4).rounded(5).cursor_pointer().text_size(12).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { cx.write_to_clipboard(full); this.copied = "path"; cx.notify(); }).child(this.copied === "path" ? "Copied" : "Copy path"))
      .child(div().id(`fm-rel-${path}`).px(8).py(4).rounded(5).cursor_pointer().text_size(12).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { cx.write_to_clipboard(path); this.copied = "rel"; cx.notify(); }).child(this.copied === "rel" ? "Copied" : "Copy relative path"));
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme(), d = this.doc;
    const bare = props()?.bare === true;
    const state = !d?.code ? null : d.on ? "Read-only" : d.saving ? "Saving" : d.dirty ? "Save" : null;
    const back = cx => { if (d?.dirty) d.leaving = true; else this.show(null); };
    const root = this.root?.split(/[\\/]/).pop();
    const picked = this.root && !this.on ? selectionPath(this.root) : null;
    return v_flex().id("files").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .when(Boolean(d), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => { back(cx); cx.notify(); }).child("←")))
        .child((bare ? div().font_medium() : div().font_semibold()).child(d ? d.path.split("/").pop() : "Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(bare ? 12.5 : 12).text_color(t.dim).child(d ? "" : root ?? ""))
        .when(Boolean(this.root) && !this.on, el => el.child(this.button("files-code", "VS Code", () => openInCode(d ? d.full : this.root), t)))
        .when(Boolean(state), el => el.child(state === "Save"
          ? this.button("files-save", "Save", cx => this.save(cx), t, true)
          : div().text_size(12).text_color(t.dim).child(state))))
      .when(Boolean(picked) && picked !== d?.path, el => el.child(h_flex().id("files-picked").flex_none().h(34).px(12).gap(8).items_center()
        .border_b(1).border_color(t.border).text_size(12)
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(picked))
        .child(this.button("files-open-picked", "Open", cx => { if (d?.dirty) d.leaving = true; else this.show(picked, cx); }, t, true))))
      .when(!d, el => {
        const empty = !this.error && !this.loading && !this.entries.get("")?.length;
        if (this.error) return el.child(this.empty("folder", "Can't list this folder", this.error, t, this.button("files-retry", "Retry", cx => this.refresh(cx), t)));
        if (empty) return el.child(this.root
          ? this.empty("folder", "Empty folder", `${this.root} has no files yet.`, t)
          : this.empty("folder", "No folder", "Focus a terminal that has a working folder to see its files.", t));
        return el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(this.rows("", 0, [], t))
          .when(this.loading && !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child("Loading")))
          .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("First 500 per folder shown"))));
      })
      .when(Boolean(d), el => el.child(this.viewer(t)));
  }
}
