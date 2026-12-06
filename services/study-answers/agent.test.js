import test from 'node:test';
import assert from 'node:assert/strict';
import { openAI, studyAnswer } from './agent.js';
import { loadClass } from './library.js';

const quote = 'The reference exposure was 37 milliseconds.';
const file = { id: 'linden-observatory', name: 'Optics.pdf', mime: 'application/pdf', pages: ['Setup.', quote] };
const workspace = { name: 'Optics', history: [{ role: 'user', text: 'We are discussing the Linden observatory.' }], files: [file] };
function output(value) {
  return { output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] }] };
}
function draft(quotation = quote) {
  return output({ kind: 'grounded', message: 'An unverified aside.', paragraphs: [
    { text: 'The exposure was 37 ms.', evidence: [{ passage: 'D1.2.1', quote: quotation }] }] });
}

test('the model can open a page, cite its exact text and deliver only checked claims', async () => {
  const calls = [];
  const result = await studyAnswer('What exposure?', workspace, async body => {
    calls.push(body);
    if (calls.length === 1) return { output: [{ type: 'function_call', name: 'open_page', arguments: '{"document":"D1","page":2}' }] };
    if (calls.length === 2) return draft();
    return output({ answersQuestion: true, p0: true });
  });
  assert.match(calls[0].input, /Linden/);
  assert.ok(calls[0].tools.some(tool => tool.name === 'search_class'));
  assert.match(calls[1].input, /open_page/);
  assert.equal(calls[2].text.format.name, 'check_evidence');
  assert.equal(result.content, 'The exposure was 37 ms. [CITE:1]');
  assert.equal(result.citations[0].page, 2);
  assert.equal(result.citations[0].document_id, file.id);
  assert.equal(result.citations[0].preview, quote);
});

test('an invented quotation or a claim rejected for wrong attribution cannot appear as an answer', async () => {
  for (const fabricated of [true, false]) {
    let calls = 0;
    const result = await studyAnswer('How long?', workspace, async () => {
      calls++;
      return calls === 1 ? draft(fabricated ? 'A different instrument used 99 minutes.' : quote) : output({ p0: false });
    });
    assert.deepEqual(result.citations, []);
    assert.doesNotMatch(result.content, /37|99|aside/);
    assert.equal(calls, fabricated ? 1 : 2);
  }
});

test('a related fact in a refusal or a comparison on the wrong metric cannot escape the evidence check', async () => {
  const missing = await studyAnswer('Who won?', workspace, () => output({ kind: 'insufficient', message: 'The score was 77.', paragraphs: [] }));
  assert.doesNotMatch(missing.content, /77/);
  let calls = 0;
  const wrong = await studyAnswer('Which instrument was larger?', workspace, () => ++calls === 1 ? draft() : output({ answersQuestion: false, p0: true }));
  assert.deepEqual(wrong, missing);
});

test('a budget refusal happens before contacting OpenAI', async () => {
  let contacted = false;
  await assert.rejects(openAI({ input: 'Hi', max_output_tokens: 100 }, {}, { inference: () => false }, () => { contacted = true; }), error => error.status === 429);
  assert.equal(contacted, false);
});

test('a conversation reads only its own class and loads just the text fields', async () => {
  const state = { classes: [{ id: 'c1', name: 'Optics', documents: [file.id] }, { id: 'c2', name: 'Film', documents: ['other-reading'] }],
    sessions: [{ id: 't2', class_id: 'c2', messages: [] }] };
  const row = (id, text) => ({ document: { fields: Object.fromEntries(Object.entries({ sourceKey: id, name: id + '.txt', mime: 'text/plain', text })
    .map(([key, value]) => [key, { stringValue: value }])) } });
  const request = async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer reader-token');
    if (url.includes('/studyWorkspaces/owner?')) return Response.json({ fields: { state: { stringValue: JSON.stringify(state) } } });
    assert.ok(url.includes('/readerNotebooks/owner:runQuery'));
    const query = JSON.parse(init.body).structuredQuery;
    assert.equal(query.limit, 12);
    assert.ok(!query.select.fields.some(f => f.fieldPath === 'original'));
    return Response.json([row(file.id, quote), row('other-reading', 'Unrelated film notes.')]);
  };
  const course = await loadClass('owner', 'reader-token', 'c1', null, null, request);
  assert.deepEqual(course.files.map(f => f.id), [file.id]);
  await assert.rejects(loadClass('owner', 'reader-token', 'c1', 't2', null, request), e => e.status === 409);
  await assert.rejects(loadClass('owner', 'reader-token', 'c1', null, 'other-reading', request), e => e.status === 404);
});
