// Same rules as parseGoals in packages/docugate/src/goals.ts: keep the two in step.
export function parseGoals(md) {
  const result = { mission: null, goals: [] };
  let current = null;
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      current = { title: heading[1].trim(), owner: null, status: null, objective: null, docs: null, criteria: [] };
      result.goals.push(current);
      continue;
    }
    const box = /^[-*]\s+\[([ xX])\]\s+(.+)$/.exec(line);
    if (box && current) {
      current.criteria.push({ text: box[2].trim(), done: box[1] !== " " });
      continue;
    }
    const owner = /^Owner:\s*([^·|]+)/i.exec(line);
    if (owner && current) current.owner = owner[1].trim();
    const status = /(?:^|·|\|)\s*Status:\s*([\w-]+)/i.exec(line);
    if (status && current) current.status = status[1].toLowerCase();
    const objective = /^Objective:\s*(.+)$/i.exec(line);
    if (objective && current) current.objective = objective[1].trim();
    const docs = /^Docs:\s*([^·|]+)/i.exec(line);
    if (docs && current) current.docs = docs[1].trim();
    const mission = /^Mission:\s*(.+)$/i.exec(line);
    if (mission && !current) result.mission = mission[1].trim();
  }
  return result;
}

const DAYS = { daily: 1, weekly: 7, monthly: 30 };
export const DAY = 86_400_000;

/** When a check is next due, as a time, or null when it is off. Exported for the test. */
export function dueAt(every, lastRun, hour, now = Date.now()) {
  if (!DAYS[every]) return null;
  if (!lastRun) { const d = new Date(now); d.setHours(hour, 0, 0, 0); return d.getTime(); }
  const d = new Date(lastRun + DAYS[every] * DAY); d.setHours(hour, 0, 0, 0);
  return d.getTime();
}
