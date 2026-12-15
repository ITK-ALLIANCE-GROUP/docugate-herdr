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
{
  const { parseIdeas } = await import('./goals.js')
  const i = parseIdeas('# Ideas\n## Ranked\n\n| # | Idea | Fit | Effort | Why | Next step |\n|---|---|---|---|---|---|\n| 1 | Leak alarm | 5 | M | fits | plan |\n| 2 | Sounds | 3 | S | fun | picker |\n\n## Leak alarm\n| not | a row |\n\n## Dropped\n\n| Idea | Why dropped |\n|---|---|\n| Bundling repos | licences differ |\n')
  assert.deepEqual(i.ranked.map((r) => [r.rank, r.idea, r.fit, r.effort, r.next]), [[1, 'Leak alarm', 5, 'M', 'plan'], [2, 'Sounds', 3, 'S', 'picker']])
  assert.deepEqual(i.dropped, [{ idea: 'Bundling repos', why: 'licences differ' }])
  console.log('ideas ok')
}
{
  const { envFiles } = await import('./goals.js')
  const f = envFiles({ tracked: '.env.example\napi/.env\n', open: 'web/.env.local\n', ignored: '.env\nnode_modules/\npkg/node_modules/x/.env\n', history: ['.env'] })
  assert.deepEqual(f, [
    { path: 'api/.env', state: 'tracked', history: false },
    { path: 'web/.env.local', state: 'open', history: false },
    { path: '.env', state: 'ignored', history: true },
  ])
  assert.deepEqual(envFiles({}), [])
  console.log('env ok')
}
{
  const { parseMap, parseCard, actionNames, parseRuns } = await import('./goals.js')
  const m = parseMap('# Project map\n\n## Read first\nAGENTS.md · goals.md\n\n## Folders\n- src/ (2 files) [Billing; Keys]: a.ts (x, y)\n- (root) (1 file)\n- …and 3 smaller folders\n\n## Notes\n<!-- tip -->\nPrices are in cents.\n')
  assert.deepEqual(m.readFirst, ['AGENTS.md', 'goals.md'])
  assert.deepEqual(m.folders, [{ dir: 'src/', files: 2, features: ['Billing', 'Keys'], top: 'a.ts (x, y)' }, { dir: '(root)', files: 1, features: [], top: '' }])
  assert.equal(m.notes, 'Prices are in cents.')
  assert.deepEqual(parseCard('---\r\nname: smoke\nuse-when: a, b\n---\nbody: no\n'), { name: 'smoke', 'use-when': 'a, b' })
  assert.deepEqual(actionNames('# Actions\n- **site-smoke**: x\n- **b**: y\n'), ['site-smoke', 'b'])
  const runs = parseRuns('{"name":"a","ok":false,"at":"1"}\n{"name":"a","ok":true,"at":"2"}\ntorn')
  assert.deepEqual([runs.a.ok, runs.a.at, runs.a.runs, runs.a.failed], [true, '2', 2, 1])
}
console.log('map and actions ok')
