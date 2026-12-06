import test from 'node:test';
import assert from 'node:assert/strict';
import { checkClaims, reviewClaims } from './evidence.js';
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

test('review retains only approved evidence and cannot add a new claim or source', async () => {
  const files = passages.map((p, i) => ({ ...p, name: 'Reading ' + (i + 1) }));
  const candidates = files.map((p, i) => ({ source: i + 1, answer: p.text, quote: p.text }));
  const result = await reviewClaims('Which exposure was used?', candidates, files, async (params) => {
    const input = JSON.parse(params.messages[1].content);
    assert.equal(input.evidence[1].document, 'Reading 2');
    assert.equal(input.evidence[1].quotation, files[1].text);
    return { response: { claim_1: false, claim_2: true, claim_40: true } };
  });
  assert.deepEqual(result, [candidates[1]]);
  const none = await reviewClaims('How much did it cost?', candidates, files, async () => ({
    choices: [{ message: { content: '{"claim_1":false,"claim_2":false}' } }],
  }));
  assert.deepEqual(none, []);
  await assert.rejects(reviewClaims('What is the cost?', candidates, files, async () => ({ response: {} })));
});
