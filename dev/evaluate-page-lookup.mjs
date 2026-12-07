// Run on the authorised PDF text export used by dev/evaluate-course-pilot.mjs.
import { readFile } from 'node:fs/promises';
import { makeLibrary } from '../services/study-answers/library.js';
import { passageResults } from '../services/study-answers/agent.js';

if (!process.argv[2]) throw new Error('Pass the extracted MIT course-pages.json file.');
const files = JSON.parse(await readFile(process.argv[2], 'utf8'));
let queried = 0, correctPage = 0;
for (const keys of [['prob', 'expect'], ['demand', 'tax']]) {
  const library = makeLibrary(keys.map(key => files[key]));
  for (const key of keys) {
    const file = files[key];
    for (const [i, text] of file.pages.entries()) {
      if (!text.trim()) continue;
      const question = 'Explain page ' + (i + 1) + ' of ' + file.name + '.';
      const first = library.seed(question)[0];
      queried++;
      if (first?.file.id === file.id && first.page === i + 1) correctPage++;
    }
  }
}
const examples = [
  ['calibration reference tile', 'umber quartz'], ['starting concentration', '14 micromoles'],
  ['median interval', '48 minutes'], ['postage allowance', '£17.50'],
  ['sample identifier', 'trial K37'], ['minimum clearance', 'nine metres'],
];
let visible = 0, exact = 0;
for (const [topic, answer] of examples) {
  const question = 'What is the ' + topic + '?';
  const text = ('These are the field notes for the first week of the course. ').repeat(6) + 'The ' + topic + ' is ' + answer + '.';
  const file = { id: 'field', name: 'Field Notes.pdf', mime: 'application/pdf', pages: [text] };
  const library = makeLibrary([file]);
  const result = passageResults(library.search(question), true, question);
  if (result.citations[0]?.preview.includes(answer)) visible++;
  if (result.citations[0]?.preview && text.includes(result.citations[0].preview)) exact++;
}
console.log(JSON.stringify({ requestedPageRankedFirst: [correctPage, queried], answerVisibleInExcerpt: [visible, examples.length], exactSourceExcerpt: [exact, examples.length] }));
