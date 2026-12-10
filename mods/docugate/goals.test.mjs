// node docuterm/mod/docugate/goals.test.mjs
import assert from "node:assert/strict";
import { parseGoals } from "./goals.js";

const g = parseGoals(`# Goals\r\nMission: Ship it.\n\n## A\nOwner: @me · Due: 2026-12-16\n- [x] one\n* [X] two\n- [ ] three\n\n## B\n- [ ] four\n`);
assert.equal(g.mission, "Ship it.");
assert.deepEqual(g.goals.map((x) => [x.title, x.owner, x.criteria.filter((c) => c.done).length, x.criteria.length]),
  [["A", "@me", 2, 3], ["B", null, 0, 1]]);
console.log("goals parser ok");
