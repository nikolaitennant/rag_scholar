// Opt-in developer run. Each split uses the normal study agent with a fresh chat per question.
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { attachIndexCache, EvaluationAllowance, runCourseQuestion } from './course-evaluation.mjs';

const [directory, phase, suite] = process.argv.slice(2);
if (!directory || !['development', 'holdout'].includes(phase) || !process.env.OPENAI_API_KEY)
  throw new Error('Set OPENAI_API_KEY, then pass the extraction directory and development or holdout.');
let fixture, documents;
if (suite === '--class-evidence') {
  const dataset = JSON.parse(await fs.readFile(new URL('./fixtures/class-evidence.json', import.meta.url)));
  const courses = {}, cases = [];
  documents = {};
  for (const [split, group] of Object.entries(dataset.classes)) {
    courses[split] = { name: group.name, documents: Object.keys(group.files) };
    for (const [id, [name,...pages]] of Object.entries(group.files))
      documents[id] = { id, name, pages, mime: 'application/pdf' };
    for (const [id, question] of group.cases) cases.push({id,question,course:split,phase:split});
  }
  const paired = JSON.parse(await fs.readFile(new URL('./fixtures/open-citation-cases.json', import.meta.url)));
  Object.assign(documents, paired.files);
  for (const item of paired.cases) {
    courses[item.id] = { name: 'Comparing denominators', documents: item.course };
    for (const selected of [false, true]) {
      const focus = selected ? { source: item.focus, page: 1, quote: documents[item.focus].pages[0] } : undefined;
      cases.push({ id: (selected ? 'selected-' : 'blind-') + item.id, question: paired.question,
        phase: item.id.startsWith('ledger-') ? 'development' : 'holdout', course: item.id,
        context: { history: paired.history, focus } });
    }
  }
  fixture = {courses,cases};
} else {
  fixture = JSON.parse(await fs.readFile(new URL('./fixtures/mit-course-pilot.json', import.meta.url)));
  documents = JSON.parse(await fs.readFile(path.join(directory, 'course-pages.json')));
}
attachIndexCache(documents);

const ledger = new DatabaseSync(path.join(directory, suite === '--class-evidence' ? 'class-evidence.sqlite' : 'course-evaluation.sqlite'));
ledger.exec('PRAGMA busy_timeout = 5000');
ledger.exec('CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, status TEXT NOT NULL, micros INTEGER NOT NULL, result TEXT)');
const maxMicros = suite === '--class-evidence' ? 240_000 : 700_000;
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
  for (const { id, question, course, context, phase: split } of fixture.cases) {
    if (split !== phase) continue;
    const ceiling = reserveCase(id);
    if (!ceiling) continue;
    const budget = new EvaluationAllowance(ceiling);
    let result;
    try {
      result = await runCourseQuestion(question, fixture.courses[course], documents, process.env, budget, context);
    } catch (error) {
      finish.run('error', ceiling - budget.remaining, JSON.stringify({ error: error.message, calls: budget.calls }), id);
      throw error;
    }
    const micros = ceiling - budget.remaining;
    finish.run('finished', micros, JSON.stringify({ ...result, calls: budget.calls }), id);
    console.log(id, JSON.stringify({ ...result.answer, micros }));
  }
} finally { ledger.close(); }
