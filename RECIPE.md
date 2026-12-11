# DocuGate

Your project's goals, features and code checks beside your agents. **Docu tabs**, in the side
panel next to Files and Changes, opens on a short list: Goals, Features and Code quality, each with
a one-line summary, each opening full-panel. It reads the focused project's `goals.md`,
`features.md` and `checks.md`, updates live, and every button opens Claude in plan mode, so nothing
changes until you approve. It also sets up the PC side of the DocuGate Remote phone app, so you can
answer your agents from your phone.

![DocuGate](preview.png)

**This pack runs programs.** The panel runs `git rev-parse --show-toplevel` in the focused
terminal's folder to find the project and reads `goals.md`, `features.md`, `checks.md` and `ideas.md` there, and lists the names of `.env` files with `git ls-files` (it never reads a .env file).
Its buttons open a new tab running `claude --permission-mode plan`. Adding or removing an item in a
Code quality check writes `checks.md` at the project root.

**Docu tabs needs a DocuGate account and reaches trydocugate.site.** Sign in opens your browser
(GitHub or Google; if it does not open, Copy the link puts the sign-in address on the clipboard) and comes back to a one-off local address, which saves a token in
`~/.docugate/credentials.json` (the same sign-in as `docugate login`). Opened signed out, DocuGate
shows Docu tabs with its sign-in screen once; terminals work either way. The header shows your
The cog opens **Settings**: your account
(Open the dashboard, Sign out), the space this repo belongs to, listed by workspace (yours or an
organization's), and each folder that is a codebase of its own, marked Frontend, Backend, Serverless
or Monorepo and linked to that space. Linking saves a project token in `~/.docugate/projects.json`,
the same as `docugate connect`.
`mods/docugate/alarms.mjs` (run with `node`) reads that token, lists and makes your leak alarm keys
at trydocugate.site, and appends an alarm key as one new line (`NAME=key`) to a `.env` file you pick.
It never changes or removes an existing line, refuses a name already in the file, and prints only
the name and last 4 characters, so the key never reaches the panel or the screen. Test uses the key
once against trydocugate.site, as a thief would.

**The phone part runs a server on your local network.** Once you set a password (Add machine), the
pack keeps `node mods/docugate-phone/server/server.mjs` running in a background terminal named
`docugate-phone`. It listens on port 7420 so the DocuGate Remote app can find this computer on
the same Wi-Fi. Everything except its name needs the password; logins are kept as hashes in
`~/.docugate/`. It can read your agents' screens, send them messages and keys, open and close
tabs, and report your Claude plan usage. Traffic is plain HTTP on your network, so only pair on
Wi-Fi you trust. Needs Node.js 20 or newer.

Install: `node install.mjs` (copies the files, adds Alt+G if free, switches to the layout).
Everything in one command (Herdr if missing, Node.js, then this pack):

- Windows (PowerShell): `irm https://raw.githubusercontent.com/ITK-ALLIANCE-GROUP/docugate-herdr/main/get.ps1 | iex`
- macOS / Linux: `curl -fsSL https://raw.githubusercontent.com/ITK-ALLIANCE-GROUP/docugate-herdr/main/get.sh | sh`

Update: `node install.mjs --update`, or `npx -y github:ITK-ALLIANCE-GROUP/docugate-herdr --update`.
Once a day Docu tabs reads `mods/docugate/VERSION` from this repo on GitHub; when it is newer than
yours, it updates by itself (Settings → Updates → Update automatically, on by default), or the home list
and Settings show "x.y.z is out" with **Update**. Either runs that npx command in the background
(`alarms.mjs update`), replacing only the pack's own files. Settings opens signed out too.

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
- **Tab bar:** the usual tabs, `+`, then Files, Changes and **Docu tabs** (Flex mark + label),
  then the window buttons, always at the far right. One side panel shows one of the three.
- **Files:** as in Herdr, plus a right-click menu on any file or folder: **Open file location**
  (Explorer or Finder with the file selected; **Open folder** on a folder), **Copy path**, **Copy relative path**.
- **Docu tabs (side panel card, 368px, 10px corners, 1px border, like Files):**
  - Home: two groups, **This project** (Goals, Features, Code quality, Ideas, Leak alarms) and
    **Agent kit** (Harness, Memory, Tools, Token savers: "Coming soon" for now), each row with a
    Streamline Flex icon. Before that: the glyph and "Docu tabs", then one 52px row per section (title 13px semibold, a
    one-line summary 12px muted, a chevron): Goals ("Now: <goal>"), Features ("13 features,
    17 items left"), Code quality ("Nothing due", or what is due, in the accent colour with a dot).
  - A section: `‹` back, its title, and a sidebar icon that closes the panel.
  - **Goals:** Prioritise; a Now card (accent "Now", the first unfinished goal, a 4px progress bar,
    its next open criterion); one 32px row per open goal; finished goals fold into "N done".
  - **Features:** Check an idea, Write the docs; "x of y done across N features"; one row per
    feature, opening to its objective, status and checklist.
  - **Code quality:** one card per check (Daily check, Weekly review, Security audit, Pre-launch
    check): last run, next due ("due today at 17:00"), Run, and what it looks for. A cog opens
    "When checks run": Off/Daily/Weekly/Monthly per check and the reminder hour.
  - **Ideas:** Add an idea, Audit ideas; ideas.md's ranked table (rank, idea, fit, effort), each
    opening to why and its next step; dropped ideas fold away.
  - **Leak alarms:** every `.env` file (templates left out) with its state (in git, not in
    .gitignore, ignored, committed before) and its alarm keys ("1 alarm · fired"). Open a file to
    see its keys (Watching, or Fired with time and address), Test one, or type a name and Enter to
    add one. A fired key shows a banner and turns the home row red. Find leaked keys asks the agent.
  - Signed out: a "Sign in to DocuGate" card in place of everything else.
  - First run (no goals.md and no features.md): "Set up this project", pick goals.md,
    features.md and DESIGN.md, one button.

## How it behaves

- The panel follows focus: the focused terminal's folder (else its space's), up to its git root.
  It watches that folder and re-reads the three files when they change.
- Every button opens a tab in the project with `claude --permission-mode plan` and a prepared
  first message (prompt.js). Check an idea asks what you want to build, compares it with
  features.md and the code, and pushes back when there is a better way.
- A check's Run message is built from its list in checks.md (or the starting list in prompt.js).
  Typing in a check's box and pressing Enter adds an item; × removes one. checks.md is shared
  with the team through git.
- The schedule is personal (the mod's storage, per project). While the window is open, a check
  that is due posts one notification a day; clicking it runs `docugate.run-<check>`, which opens
  the agent and records the run. Nothing starts by itself.
- Docu tabs and Alt+G (`docugate-tabs:docu`) show Docu tabs in the side panel, or close it.

## Built from

- `layouts/docugate.json`: Herdr's layout with the sidebar's brand block and footer on
  `docugate-chrome`, the tab row on `docugate-tabs`, and the side panel stack `panel-body` holding `files`,
  `changes` and `goals` (the `docugate` mod). Uses the shipped `spaces`, `agents`, `pane`, `changes`,
  `workspace-status`.
- `mods/docugate`: `main.js` (view), `goals.js` (the goals.md parser: `##` is a goal,
  `- [x]`/`- [ ]` criteria, `Owner:`, `Mission:`; checks.md; the schedule), `prompt.js` (every
  first message and the checks' starting lists), Streamline Flex icons (CC BY 4.0). Uses
  `focused`, `spaces`, `exec`, `readTextFile`, `writeTextFile`, `watchFolder`, `notify`,
  `nextCommand`, `run("tab.new")`, `theme`.
- `mods/docugate-chrome`, `mods/docugate-tabs`: copies of the shipped `workspace-chrome` and
  `tabs` with the brand, `setWindowTitle("DocuGate")`, and the Docu tabs button (see NOTICE.md).
- `mods/docugate-files`: a copy of the shipped `files` with the right-click menu (see NOTICE.md).

## Watch out

- The two copied mods do not follow Herdr's updates to `workspace-chrome` and `tabs`;
  `scripts/brand-chrome.cjs` and `scripts/add-goals-button.cjs` re-apply the changes to fresh clones.
- Remote spaces read goals.md when focused but are not watched.
- The window title applies from the next start.

## Done when

- `herdr-app check` passes for each of the four mods.
- With a terminal focused in a repo that has goals.md, Docu tabs' home shows the three sections
  with summaries, and saving goals.md updates them.
- Docu tabs and Alt+G switch the side panel to it, or close it; Files and Changes still work.
- Each button opens a Claude tab in plan mode in that project; adding a check item writes checks.md.
