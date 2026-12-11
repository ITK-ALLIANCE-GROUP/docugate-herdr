// The first message of the Claude session the Prioritise button opens (plan mode: nothing changes until approved).
export const PRIORITISE = [
  "Read goals.md and reorder its goals (the ## sections) so the most important one comes first.",
  "Judge by: what brings in money soonest, due dates, and what blocks other work.",
  "Keep every goal, criterion, tick and Evidence note exactly as written: only change the order.",
  "Show me the new order with one line of reasoning per goal, then edit goals.md once I approve.",
].join(" ");

// The first message of the Claude session the empty state's "Set up goals" button opens.
export const SET_UP = [
  "Create goals.md at the root of this project.",
  "Read the README and the code first, then propose: a `Mission:` line, and 2 to 4 goals as `## ` headings,",
  "each with an `Owner: @name · Due: YYYY-MM-DD` line and 2 to 4 `- [ ]` criteria someone could check without asking.",
  "Show me the draft, then write the file once I approve.",
].join(" ");

// The first message of the Claude session the Features tab's "Set up features" button opens.
export const SET_UP_FEATURES = [
  "Create features.md at the root of this project.",
  "Read the README, the docs and the code first, then propose one `## ` heading per feature the project has,",
  "each with an `Owner: @name · Status: planned|building|shipped` line, an `Objective:` line, a `Docs:` and `Code:` line,",
  "a `### Does` list of what it does (no checkboxes), a `### Checklist` of `- [ ]` items still to build, and `### Security notes` where it matters.",
  "Tick nothing without an `Evidence:` note. Show me the draft, then write the file once I approve.",
].join(" ");

// The three action buttons. Plan mode: the agent reads and reports; nothing changes until the person approves.
const RULES = "Never change a file before I approve. Never call anything secure or safe: say what you checked, what you found and what you did not check.";

export const SECURITY_AUDIT = [
  "Do a security review of this project. Read features.md first if it exists (each feature's Security notes), then goals.md.",
  "Run `npx docugate audit` for known vulnerable dependencies and `npx docugate skills check .` for agent skills in the repo.",
  "Then read the code for: secrets in the repo or its history, missing auth or access checks on routes, injection (SQL, shell, HTML),",
  "unsafe file or URL handling, and sensitive files tracked in git (keys, invoices, exports).",
  "Report findings ranked by severity with file and line, and a fix for each.", RULES,
].join(" ");

export const PRELAUNCH = [
  "Do a pre-launch check of this project. Read goals.md and features.md first if they exist: list every open criterion or checklist item that blocks a launch.",
  "Then check: the build and tests pass, environment variables and secrets are documented and not committed, errors are handled where users would see them,",
  "a README tells a newcomer how to run it, the licence is present, and `npx docugate audit` has no high or critical findings.",
  "Give me a go/no-go list: blockers first, then nice-to-haves.", RULES,
].join(" ");

export const WRITE_DOCS = [
  "Write or update this project's documentation. If features.md exists, it is the outline: one page per feature, using its Objective, Does lines and Docs path,",
  "and list any feature with no docs page and any docs page with no feature. Read the code for each feature so the docs match what it really does.",
  "Plain words, short sentences, real commands and examples from the code. Show me the list of pages you will write or change, then write them once I approve.",
].join(" ");

// First run: one agent drafts every file the person picked.
export const setUpFiles = (files) => [
  `Set up ${files.join(", ")} at the root of this project. Read the README, the docs and the code first.`,
  files.includes("goals.md") ? "goals.md: a `Mission:` line, then 2 to 4 goals as `## ` headings, each with an `Owner: @name · Due: YYYY-MM-DD` line and 2 to 4 `- [ ]` criteria someone could check without asking." : "",
  files.includes("features.md") ? "features.md: one `## ` heading per feature, each with `Owner:`/`Status: planned|building|shipped`, `Objective:`, `Docs:` and `Code:` lines, a `### Does` list and a `### Checklist` of `- [ ]` items still to build." : "",
  files.includes("DESIGN.md") ? "DESIGN.md: the colours, fonts, spacing and layout the code already uses, and a Do's and Don'ts list naming the one icon library and one UI library in use (`- Icons: x only`, `- UI: y only`)." : "",
  "Tick nothing without an `Evidence:` note. Show me the drafts, then write the files once I approve.",
].filter(Boolean).join(" ");

// Features tab: before building, check the idea against what exists, and push back.
export const CHECK_IDEA = [
  "I want to build something new. First ask me what it is, in one or two sentences.",
  "Then read features.md and the code, and tell me plainly: does something like it already exist; does it fit what the project is for;",
  "can it be done here and roughly how big it is; and if there is a simpler or better way, say so and argue for it. Push back when it is a bad idea.",
  "Once we agree, add it to features.md as `Status: planned` with an Objective and a Checklist. Change nothing else.", RULES,
].join(" ");

// Code quality tab, and what the schedule reminds about.
export const WEEKLY_REVIEW = [
  "Do the weekly review of this project. Read features.md (and goals.md) first, then the code. Report: features with no code; code that belongs to no feature;",
  "features that overlap and could be one; checklist items ticked without an Evidence note; dead code and unused exports; places that break a rule in DESIGN.md or AGENTS.md.",
  "Give the five findings that matter most, each with file and line and a proposed fix.", RULES,
].join(" ");

export const DAILY_CHECK = [
  "Check today's work in this project. Run `git log --since=midnight --stat` and `git status`, then read what changed.",
  "Look for: keys or passwords, debug leftovers (console.log, print, debugger), new TODOs, new dependencies, and anything that breaks DESIGN.md.",
  "Then say which open item in goals.md today's work moved forward, and what is left for tomorrow.", RULES,
].join(" ");
