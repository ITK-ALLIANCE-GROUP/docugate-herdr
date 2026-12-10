# DocuGate

Your project's goals beside your agents. A Goals panel on the right shows the focused project's
`goals.md`: what the team and its agents are working toward and how far each goal is, updating
live, with a Prioritise button that asks Claude to put them in order. It also sets up the PC side
of the DocuGate Remote phone app, so you can answer your agents from your phone.

![DocuGate](preview.png)

**This pack runs programs.** The Goals panel runs `git rev-parse --show-toplevel` in the focused
terminal's folder to find the project, reads `goals.md` there, and its Prioritise button opens a
new tab running `claude --permission-mode plan`. It does not reach the network itself.

**The phone part runs a server on your local network.** Once you set a password (Add machine), the
pack keeps `node mods/docugate-phone/server/server.mjs` running in a background terminal named
`docugate-phone`. It listens on port 7420 so the DocuGate Remote app can find this computer on
the same Wi-Fi. Everything except its name needs the password; logins are kept as hashes in
`~/.docugate/`. It can read your agents' screens, send them messages and keys, open and close
tabs, and report your Claude plan usage. Traffic is plain HTTP on your network, so only pair on
Wi-Fi you trust. Needs Node.js 20 or newer.

Install: `node install.mjs` (copies the files, adds Alt+G if free, switches to the layout).

## Your phone

1. In Herdr, click **Add machine** at the bottom of the sidebar.
2. Give this computer a name and a password, and save.
3. On your phone, open **DocuGate Remote**, pick the computer by its name and enter the password.

The phone then shows your agents grouped by space, tells you when one needs you, and lets you
answer, send messages and photos, and open or close agents. To stop it, run
`hc kill docugate-phone`; it starts again the next time Herdr opens while a password is set.

## What you see

- **Sidebar, top (46px):** the DocuGate icon (20px, navy square, rounded 5px) and "DocuGate" in
  semibold, then search and hide-sidebar buttons. Spaces and agents below, as in Herdr's layout.
- **Tab bar:** the usual tabs, `+`, Files, Changes, then **Agents goals** (12px, 26px tall,
  selected background while the Goals panel is open).
- **Goals panel (right, 320px):**
  - Header row (28px): the DocuGate glyph (18px, tinted with the text colour), "Goals" (13px
    semibold), the overall count ("2 of 10", 12px muted), **Prioritise** (sort icon + label) and
    a `›` that shrinks the panel.
  - **Now card** (background colour, 8px corners, 12px padding): "Now" in the accent colour
    (11px), the first unfinished goal's title (15px semibold), a 4px progress bar in the accent
    colour with "1/3", and its next open criterion on one truncated line with an empty ring.
  - One 32px row per other goal: a status icon (empty ring: none done; half-filled ring in the
    accent colour: some done; ring with a tick in the done colour: all done), the title (13px,
    truncated) and "done/total" on the right.
  - No goals.md: an empty ring, "No goals here yet" and "Run docugate goals init".
- **Collapsed (36px strip):** `‹`, the glyph, and the overall count.

## How it behaves

- The panel follows focus: the focused terminal's folder (else its space's folder), up to its git
  root, then `goals.md` there. Switching space or pane switches goals.
- It watches the project folder and re-reads `goals.md` when it changes.
- Clicking the Now card or a row opens that goal's criteria (tick or ring each, 12px, evidence
  notes left out); clicking again closes it.
- Prioritise opens a tab "Prioritise goals" in the project with `claude --permission-mode plan` and
  a first message asking it to reorder the goals by money, due dates and blockers, keeping every
  line as written, and to edit only after approval.
- `›` shrinks the panel to the strip (stored in the mod's localStorage); `‹` brings it back.
  **Agents goals** and Alt+G show or hide the panel block (`layout.toggle {id: "goals"}`).

## Built from

- `layouts/docugate.json`: Herdr's layout with the sidebar's brand block and footer on
  `docugate-chrome`, the tab row on `docugate-tabs`, and a right block `goals` (320px) with the
  `docugate` mod. Uses the shipped `spaces`, `agents`, `pane`, `files`, `changes`,
  `workspace-status`.
- `mods/docugate`: `main.js` (view), `goals.js` (the goals.md parser: `##` is a goal,
  `- [x]`/`- [ ]` criteria, `Owner:`, `Mission:`), `prompt.js` (the Prioritise message), icons.
  Uses `focused`, `spaces`, `exec`, `readTextFile`, `watchFolder`, `layout`, `run("tab.new")`,
  `run("layout.resize")`, `theme`.
- `mods/docugate-chrome`, `mods/docugate-tabs`: copies of the shipped `workspace-chrome` and
  `tabs` with the brand, `setWindowTitle("DocuGate")`, and the Agents goals button (see NOTICE.md).

## Watch out

- The two copied mods do not follow Herdr's updates to `workspace-chrome` and `tabs`;
  `scripts/brand-chrome.cjs` and `scripts/add-goals-button.cjs` re-apply the changes to fresh clones.
- Remote spaces read goals.md when focused but are not watched.
- The window title applies from the next start.

## Done when

- `herdr-app check` passes for each of the three mods.
- With a terminal focused in a repo that has goals.md, the panel shows its goals and counts, and
  saving goals.md updates them.
- Agents goals, Alt+G, `›` and `‹` show, hide, shrink and restore the panel.
- Prioritise opens a Claude tab in plan mode in that project.
