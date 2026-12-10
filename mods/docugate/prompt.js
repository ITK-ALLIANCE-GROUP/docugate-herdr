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
