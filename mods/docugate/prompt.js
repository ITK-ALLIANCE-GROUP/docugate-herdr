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

// Code quality: each check is an intro plus a list of what it looks for. The lists live in checks.md
// at the project root (shared with the team and its agents); these are the starting lists.
export const CHECK_KINDS = [
  { id: "daily", label: "Daily check", every: "daily", about: "Today's changes, before they pile up",
    intro: "Check today's work in this project. Run `git log --since=midnight --stat` and `git status`, then read what changed.",
    items: ["Keys, passwords or tokens in the changes", "Debug leftovers: console.log, print, debugger", "New TODOs and FIXMEs", "New dependencies, and why they were added", "Anything that breaks a rule in DESIGN.md"],
    outro: "Then say which open item in goals.md today's work moved forward, and what is left for tomorrow." },
  { id: "weekly", label: "Weekly review", every: "weekly", about: "Do the features still fit together",
    intro: "Do the weekly review of this project. Read features.md (and goals.md) first, then the code.",
    items: ["Features with no code, and code that belongs to no feature", "Features that overlap and could be one", "Checklist items ticked without an Evidence note", "Dead code and unused exports", "Places that break a rule in DESIGN.md or AGENTS.md"],
    outro: "Give the five findings that matter most, each with file and line and a proposed fix." },
  { id: "audit", label: "Security audit", every: "monthly", about: "Secrets, access checks, injection",
    intro: "Do a security review of this project. Read features.md first if it exists (each feature's Security notes), then goals.md. Run `npx docugate audit` for known vulnerable dependencies and `npx docugate skills check .` for agent skills in the repo.",
    items: ["Secrets in the repo or its history", "Missing auth or access checks on routes", "Injection: SQL, shell, HTML", "Unsafe file or URL handling", "Sensitive files tracked in git: keys, invoices, exports"],
    outro: "Report findings ranked by severity with file and line, and a fix for each." },
  { id: "prelaunch", label: "Pre-launch check", every: "off", about: "A go/no-go list before you ship",
    intro: "Do a pre-launch check of this project. Read goals.md and features.md first if they exist: list every open criterion or checklist item that blocks a launch.",
    items: ["The build and tests pass", "Environment variables and secrets are documented and not committed", "Errors are handled where users would see them", "A README tells a newcomer how to run it", "The licence is present", "`npx docugate audit` has no high or critical findings"],
    outro: "Give me a go/no-go list: blockers first, then nice-to-haves." },
];

export const checkPrompt = (kind, items) => [kind.intro, `Check for:\n${items.map((i) => `- ${i}`).join("\n")}`, kind.outro, RULES].join("\n\n");

// Ideas: every idea lands in ideas.md first, scored on fit; the best become goals, the worst are dropped with a reason.
export const ADD_IDEA = [
  "I have an idea for this project. First ask me what it is.",
  "Then read ideas.md (its scoring rules are at the top), goals.md and features.md, and score it: Fit 1-5 for what this project is for and what people pay for, Effort S/M/L.",
  "Say plainly whether something like it exists or is already planned, and push back if it is weak or there is a better version.",
  "Once we agree, add it to the Ranked table in ideas.md (renumbering by fit), or to Dropped with one line on why. Change nothing else.", RULES,
].join(" ");

export const AUDIT_IDEAS = [
  "Audit ideas.md. Read it with goals.md, features.md and the code.",
  "For each ranked idea: is its Fit still right; is it built, half built or overtaken by something else; is its Next step still true.",
  "Say which one or two should become goals now, and which should move to Dropped, each with one line on why.",
  "Show me the new table, then edit ideas.md once I approve. Change nothing else.", RULES,
].join(" ");

// Leak alarms: find secrets that are already exposed. Reports only; never prints a secret's value.
export const FIND_LEAKS = [
  "Look for secrets this project has already exposed. Never print a secret's value: name the file, line and kind of key, and at most its last 4 characters.",
  "Check: .env and other config files tracked in git or not covered by .gitignore; keys, tokens, passwords and connection strings written in code, docs, tests or CI files;",
  "secrets in git history (`git log -p` for the usual key patterns, or gitleaks or trufflehog if installed); and files a build or deploy would publish.",
  "For each finding say how bad it is, and for real keys say to rotate them first, then remove them from history; cleaning git alone does not make a leaked key safe.",
  "Change nothing until I approve.", RULES,
].join(" ");

// Starter files, written at once by "Create the files": the shape each parser reads, to fill in later (by hand or
// with "Fill them in with Claude"). Short on purpose: a blank that works beats a long wait.
export function starterFile(name, project) {
  if (name === "goals.md") return `# Goals

Mission: What ${project} is for, and who it is for, in one sentence.

<!-- A goal is a "##" heading; its criteria are checkboxes that can be tested.
     Tick one only with an "Evidence:" note. People and their agents read this at the start of every session. -->

## First goal
Owner: @you · Due: 

- [ ] Something you can check is done.
`;
  if (name === "features.md") return `# Features

<!-- One "##" per feature: its objective, what it does, and what is left. Update it in the same change as the code. -->

## First feature
Owner: @you · Status: in progress
Objective: What it is for.

### Does
- What it does today.

### Checklist
- [ ] What is left to build.
`;
  return `# Design

<!-- How every page looks. Every change follows it; never add a second icon set, UI kit or font. -->

## Colours
- Background, text, accent: 

## Type
- Font: 

## Icons and UI library
- Icons: 
- UI library: 
`;
}

// Memory: the project map every session starts from (docugate map init).
export const MAP_INIT =
  "Set up DocuGate's project map here: run `docugate map init` (it writes .docugate/map.md, a SessionStart hook, an AGENTS.md section and a git pre-commit hook; it never overwrites). " +
  "If `docugate map` is unknown, the CLI is too old: say so and stop. Then read .docugate/map.md and suggest up to five lasting tips for its Notes section " +
  "(gotchas, where things really live), and add them only after I approve.";

// Harness: save a repeated task as an action (docugate actions new).
export const SAVE_ACTION =
  "Help me save an action: a script in this repository that agents run instead of redoing a task. Read actions/INDEX.md first (run `docugate actions init` if it is missing). " +
  "Ask which task we repeat, find or write the script, and show it to me. Only after I approve, run `docugate actions new <name> --script <path> --does <one sentence> --use-when <task words>` (quote them in the shell), " +
  "add `node-flags:` to the card if it needs --env-file or --import tsx, and run it once with `docugate actions run <name>`. Never save a script that prints secrets.";
