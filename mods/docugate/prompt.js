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
  "Create features.md at the root of this project (or run `docugate features init` and fill it in).",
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
