// Grade the published answers, independent of whether the initial retrieval returned a quote.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import fixture from './fixtures/class-evidence.json' with { type: 'json' };

export function classCase(split, id) {
  const group = fixture.classes[split];
  const files = Object.fromEntries(Object.entries(group.files).map(([key, [name, ...pages]]) =>
    [key, { id: key, name, pages, mime: 'application/pdf' }]));
  const [_, question] = group.cases.find(c => c[0] === id);
  return { question, files, course: { name: group.name, documents: Object.keys(files) } };
}
export function scoreCase(split, id, answer) {
  const [, , required, expectedPages, rubric] = fixture.classes[split].cases.find(c => c[0] === id);
  const { files } = classCase(split, id);
  const text = answer.content.replace(/\[CITE:[^\]]+\]/g, '').replace(/\bpercent\b|per cent/gi, '%').replace(/\s+%/g, '%');
  const normalize = value => value.toLowerCase().replace(/\s+/g, ' ').trim();
  const citations = answer.citations ?? [];
  const cited = new Set(citations.map(c => c.document_id + ':' + c.page));
  const actualQuotes = citations.every(c => c.preview?.trim() && normalize(files[c.document_id]?.pages[c.page - 1] || '').includes(normalize(c.preview)));
  const unknown = !expectedPages.length;
  return { id, rubric, cited: [...cited], actualQuotes,
    requiredFacts: unknown ? null : required.every(term => new RegExp('(?:^|[^0-9])(?:' + term + ')(?![0-9])', 'i').test(text)),
    pageCoverage: unknown ? null : expectedPages.every(p => cited.has(p)),
    abstention: unknown ? /cannot|can't|couldn.t|not (?:provided|given|measured|quantif|report|possible|state|establish)|no (?:data|evidence|support|concentration)|do(?:es)? (?:not|n.t)|could not|insufficient|could verify only/i.test(text) : null,
    answer: text };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = JSON.parse(fs.readFileSync(process.argv[2]));
  for (const [id, { answer }] of Object.entries(results)) {
    if (!answer) continue;
    const split = Object.keys(fixture.classes).find(key => fixture.classes[key].cases.some(c => c[0] === id));
    if (split) console.log(JSON.stringify(scoreCase(split, id, answer)));
  }
}
