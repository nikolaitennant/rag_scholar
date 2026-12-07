// Opt-in developer run. A phase uses a single process with no student accounts.
import fs from 'node:fs/promises';
import path from 'node:path';
import { attachIndexCache, EvaluationAllowance, runCourseQuestion } from './course-evaluation.mjs';

const [directory, phase] = process.argv.slice(2);
if (!directory || !['development', 'holdout'].includes(phase) || !process.env.OPENAI_API_KEY)
  throw new Error('Set OPENAI_API_KEY, then pass the extraction directory and development or holdout.');
const fixture = JSON.parse(await fs.readFile(new URL('./fixtures/mit-course-pilot.json', import.meta.url)));
const documents = JSON.parse(await fs.readFile(path.join(directory, 'course-pages.json')));
attachIndexCache(documents);
const ledger = path.join(directory, 'course-evaluation.json');
const maxMicros = 700_000;
let records;
try { records = JSON.parse(await fs.readFile(ledger)); }
catch (error) { if (error.code !== 'ENOENT') throw error; records = {}; }
const save = async () => {
  await fs.writeFile(ledger + '.tmp', JSON.stringify(records, null, 2), { mode: 0o600 });
  await fs.rename(ledger + '.tmp', ledger);
};
for (const { id, question, course, phase: split } of fixture.cases) {
  if (split !== phase || records[id]) continue;
  const available = maxMicros - Object.values(records).reduce((n, r) => n + r.micros, 0);
  if (available <= 0) throw new Error('Evaluation budget exhausted.');
  const ceiling = Math.min(available, 200_000);
  const budget = new EvaluationAllowance(ceiling);
  records[id] = { micros: ceiling, status: 'pending' };
  await save();
  try {
    const result = await runCourseQuestion(question, fixture.courses[course], documents, process.env, budget);
    records[id] = { ...result, status: 'finished', micros: ceiling - budget.remaining, calls: budget.calls };
  } catch (error) {
    records[id] = { status: 'error', error: error.message, micros: ceiling - budget.remaining, calls: budget.calls };
    throw error;
  } finally { await save(); }
  console.log(id, records[id].status, records[id].calls);
}
