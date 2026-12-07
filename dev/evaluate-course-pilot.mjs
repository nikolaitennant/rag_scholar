// Opt-in developer run. Each split uses the normal study agent with a fresh chat per question.
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { attachIndexCache, EvaluationAllowance, runCourseQuestion } from './course-evaluation.mjs';

const [directory, phase] = process.argv.slice(2);
if (!directory || !['development', 'holdout'].includes(phase) || !process.env.OPENAI_API_KEY)
  throw new Error('Set OPENAI_API_KEY, then pass the extraction directory and development or holdout.');
const fixture = JSON.parse(await fs.readFile(new URL('./fixtures/mit-course-pilot.json', import.meta.url)));
const documents = JSON.parse(await fs.readFile(path.join(directory, 'course-pages.json')));
attachIndexCache(documents);

const ledger = new DatabaseSync(path.join(directory, 'course-evaluation.sqlite'));
ledger.exec('PRAGMA busy_timeout = 5000');
ledger.exec('CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, status TEXT NOT NULL, micros INTEGER NOT NULL, result TEXT)');
const maxMicros = 700_000;
function reserveCase(id) {
  // A restart skips pending cases and retains their full reservation.
  ledger.exec('BEGIN IMMEDIATE');
  try {
    let ceiling = 0;
    if (!ledger.prepare('SELECT 1 FROM runs WHERE id = ?').get(id)) {
      const { used } = ledger.prepare('SELECT COALESCE(SUM(micros), 0) AS used FROM runs').get();
      ceiling = Math.min(200_000, maxMicros - used);
      if (ceiling <= 0) throw new Error('Evaluation budget exhausted.');
      ledger.prepare("INSERT INTO runs (id, status, micros) VALUES (?, 'pending', ?)").run(id, ceiling);
    }
    ledger.exec('COMMIT');
    return ceiling;
  } catch (error) {
    ledger.exec('ROLLBACK');
    throw error;
  }
}
const finish = ledger.prepare('UPDATE runs SET status = ?, micros = ?, result = ? WHERE id = ?');
try {
  for (const { id, question, course, phase: split } of fixture.cases) {
    if (split !== phase) continue;
    const ceiling = reserveCase(id);
    if (!ceiling) continue;
    const budget = new EvaluationAllowance(ceiling);
    let result;
    try {
      result = await runCourseQuestion(question, fixture.courses[course], documents, process.env, budget);
    } catch (error) {
      finish.run('error', ceiling - budget.remaining, JSON.stringify({ error: error.message, calls: budget.calls }), id);
      throw error;
    }
    const micros = ceiling - budget.remaining;
    finish.run('finished', micros, JSON.stringify({ ...result, calls: budget.calls }), id);
    console.log(id, JSON.stringify({ ...result.answer, micros }));
  }
} finally { ledger.close(); }
