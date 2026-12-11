// node docuterm/mod/docugate/goals.test.mjs
import assert from "node:assert/strict";
import { parseGoals } from "./goals.js";

const g = parseGoals(`# Goals\r\nMission: Ship it.\n\n## A\nOwner: @me · Due: 2026-12-16\n- [x] one\n* [X] two\n- [ ] three\n\n## B\n- [ ] four\n`);
assert.equal(g.mission, "Ship it.");
assert.deepEqual(g.goals.map((x) => [x.title, x.owner, x.criteria.filter((c) => c.done).length, x.criteria.length]),
  [["A", "@me", 2, 3], ["B", null, 0, 1]]);
console.log("goals parser ok");

{ // A scheduled check is due at the reminder hour, one period after it last ran.
  const { dueAt, DAY } = await import('./goals.js')
  const at = (s) => new Date(s).getTime()
  assert.equal(dueAt('off', 0, 17), null)
  assert.equal(dueAt('daily', 0, 17, at('2026-12-11T09:00')), at('2026-12-11T17:00'))
  assert.equal(dueAt('weekly', at('2026-12-11T10:00'), 9), at('2026-12-18T09:00'))
  assert.equal(dueAt('monthly', at('2026-12-01T10:00'), 9), at('2026-12-31T09:00'))
  assert.equal(DAY, 86_400_000)
}
console.log('schedule ok')
{
  const { parseChecks, renderChecks } = await import('./goals.js')
  const lists = { 'Daily check': ['Keys in the changes', 'New TODOs'], 'Weekly review': [] }
  assert.deepEqual(parseChecks(renderChecks(lists)), lists)
  assert.deepEqual(parseChecks('## A\r\n- [x] one\n* two\n\nnot an item\n'), { A: ['one', 'two'] })
  console.log('checks ok')
}
