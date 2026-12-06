import test from 'node:test';
import assert from 'node:assert/strict';
import { checkClaims } from './evidence.js';
const passages = [
  { text: 'The reference exposure was 37 milliseconds.' },
  { text: 'The reference exposure was 52 milliseconds.' },
];
test('each claim keeps its own source, quote and figure', () => {
  const good = passages.map((p, i) => ({
    source: i + 1,
    quote: p.text,
    answer: i ? '52 milliseconds.' : '37 milliseconds.',
  }));
  assert.deepEqual(checkClaims({ claims: good }, passages), good);
  const wrong = [
    { ...good[0], source: 2 },
    { ...good[0], answer: '120 milliseconds.' },
    { ...good[0], quote: 'Unrecorded measurement.' },
  ];
  assert.deepEqual(checkClaims({ claims: wrong }, passages), []);
});
