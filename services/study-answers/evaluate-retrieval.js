// Measure the production initial passage selection. No model calls or student data.
import { readFileSync } from 'node:fs';
import { makeLibrary } from './library.js';

if (!process.argv[2]) throw new Error('Pass the path to qasper-test-v0.3.json.');
const dataset = JSON.parse(readFileSync(process.argv[2], 'utf8'));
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
const papers = Object.keys(dataset).sort().map(id => preparePaper(id, dataset[id])).filter(Boolean);
// Sorting by paper ID makes the class assignment reproducible. The last class can be smaller.
for (let first = 0; first < papers.length; first += 6) {
  const group = papers.slice(first, first + 6);
  const library = makeLibrary(group.map(paper => paper.file));
  for (const paper of group) {
    const single = makeLibrary([paper.file]);
    for (const question of paper.questions) {
      const annotations = goldEvidence(question, paper.bounds);
      if (!annotations.length) continue;
      const query = question.question;
      measure(results[0], single.seed(query), paper.file, annotations);
      measure(results[1], library.seed(query), paper.file, annotations);
      measure(results[2], library.seed(`In ${paper.file.name}, ${query}`), paper.file, annotations);
    }
  }
}
console.log(JSON.stringify({ papers: papers.length, results: Object.fromEntries(cases.map((name, i) => [name, results[i]])) }, null, 2));
