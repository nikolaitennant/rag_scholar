// Evaluate passage selection using public QASPER annotations. Neither mode calls a hosted model.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { makeLibrary } from './library.js';

const { values, positionals } = parseArgs({ allowPositionals: true,
  options: { minilm: { type: 'boolean', default: false }, papers: { type: 'string' }, offset: { type: 'string' } } });
if (positionals.length !== 1) throw new Error('Pass the path to qasper-test-v0.3.json.');
const offset = Number(values.offset || 0);
if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('--offset takes a nonnegative integer.');
const paperLimit = values.papers === undefined ? Infinity : Number(values.papers);
if (values.papers !== undefined && (!Number.isSafeInteger(paperLimit) || paperLimit <= 0)) throw new Error('--papers takes a positive integer.');
const dataset = JSON.parse(readFileSync(positionals[0], 'utf8'));
const normalise = text => text.trim().replace(/\s+/gu, ' ');

function preparePaper(id, paper) {
  const paragraphs = [paper.abstract, ...paper.full_text.flatMap(section => section.paragraphs)]
    .map(text => text.trim()).filter(Boolean);
  const text = paragraphs.join('\n\n');
  if (!text || Buffer.byteLength(text) > 60000) return null;
  const bounds = new Map();
  let offset = 0;
  for (const paragraph of paragraphs) {
    bounds.set(normalise(paragraph), [offset, offset + paragraph.length]);
    offset += paragraph.length + 2;
  }
  const file = { id, name: paper.title, mime: 'text/plain', pages: [text] };
  return { file, bounds, questions: paper.qas };
}

function goldEvidence(question, bounds) {
  const answers = question.answers.map(annotation => annotation.answer);
  if (answers.some(answer => answer.unanswerable)) return [];
  // Require one complete annotator evidence set that can be located in the text.
  // A figure-only or mixed text/figure annotation cannot establish textual coverage.
  return answers.map(answer => [...new Set(answer.evidence.map(normalise))].map(p => bounds.get(p)))
    .filter(evidence => evidence.length && evidence.every(Boolean));
}

function measure(tally, passages, file, annotations) {
  const spans = passages.filter(row => row.file.id === file.id).map(row => {
    const start = file.pages[0].indexOf(row.text);
    if (start < 0) throw new Error('A retrieved passage did not occur in its source.');
    return [start, start + row.text.length];
  });
  // A matching window must include 100 contiguous characters of a gold paragraph,
  // or the entire paragraph when it is shorter. Intersections use source offsets.
  const overlaps = ([start, end], [left, right]) =>
    Math.min(end, right) - Math.max(start, left) >= Math.min(100, right - left);
  const supported = gold => spans.some(span => overlaps(span, gold));
  tally.questions++;
  tally.any += Number(annotations.some(gold => gold.some(supported)));
  tally.complete += Number(annotations.some(gold => gold.every(supported)));
  tally.matches += spans.filter(span => annotations.some(gold => gold.some(piece => overlaps(span, piece)))).length;
  tally.returned += passages.length;
}

const cases = ['one reading', 'class, question only', 'class, named paper'];
const results = cases.map(() => ({ questions: 0, any: 0, complete: 0, matches: 0, returned: 0 }));
const papers = Object.keys(dataset).sort().map(id => preparePaper(id, dataset[id])).filter(Boolean).slice(offset, offset + paperLimit);

function offlineVectors(texts) {
  const unique = [...new Set(texts)];
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const output = execFileSync(process.env.PYTHON || 'python3', ['dev/encode-evaluation.py'], {
    cwd: root, env: { ...process.env, PYTHONPATH: root + 'src', TOKENIZERS_PARALLELISM: 'false' },
    input: JSON.stringify(unique), maxBuffer: 12 * 1024 * 1024, encoding: 'utf8',
  });
  const raw = Buffer.from(output.trim(), 'base64');
  if (raw.length !== unique.length * 384) throw new Error('The encoder returned an incomplete batch.');
  return new Map(unique.map((text, i) => {
    const v = new Int8Array(raw.buffer, raw.byteOffset + i * 384, 384);
    const norm = Math.hypot(...v);
    return [text, Float32Array.from(v, n => n / norm)];
  }));
}
// Sorting by paper ID makes the class assignment reproducible. The last class can be smaller.
for (let first = 0; first < papers.length; first += 6) {
  const group = papers.slice(first, first + 6);
  const library = makeLibrary(group.map(paper => paper.file));
  const vectors = values.minilm ? offlineVectors([
    ...library.windows.map(row => row.text),
    ...group.flatMap(paper => paper.questions.flatMap(({ question }) => [question, `In ${paper.file.name}, ${question}`])),
  ]) : new Map();
  if (values.minilm) for (const row of library.windows) row.vector = vectors.get(row.text);
  for (const paper of group) {
    const single = makeLibrary([paper.file]);
    if (values.minilm) for (const row of single.windows) row.vector = vectors.get(row.text);
    for (const question of paper.questions) {
      const annotations = goldEvidence(question, paper.bounds);
      if (!annotations.length) continue;
      const query = question.question;
      const named = `In ${paper.file.name}, ${query}`;
      measure(results[0], single.seed(query, vectors.get(query)), paper.file, annotations);
      measure(results[1], library.seed(query, vectors.get(query)), paper.file, annotations);
      measure(results[2], library.seed(named, vectors.get(named)), paper.file, annotations);
    }
  }
}
console.log(JSON.stringify({ papers: papers.length, results: Object.fromEntries(cases.map((name, i) => [name, results[i]])) }, null, 2));
