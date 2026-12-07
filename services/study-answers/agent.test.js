import test from 'node:test';
import assert from 'node:assert/strict';
import { openAI, passageResults, studyAnswer } from './agent.js';
import { loadClass, makeLibrary, unavailablePages } from './library.js';

const quote = 'The reference exposure was 37 milliseconds.';
const file = { id: 'linden-observatory', name: 'Optics.pdf', mime: 'application/pdf', pages: ['Setup.', quote] };
const workspace = { name: 'Optics', history: [{ role: 'user', text: 'We are discussing the Linden observatory.' }], files: [file] };

test('explains a known gap in a PDF before charging for an answer', () => {
  const chapter = { ...file, name: 'Field Survey.pdf', firstPage: 2, totalPages: 12, pages: ['', quote, ''] };
  assert.match(unavailablePages([chapter], 'Explain the diagram on p. 3.'), /Page 3 has no searchable text/);
  assert.match(unavailablePages([chapter], 'Read page 7.'), /covers pages 2–3/);
  assert.match(unavailablePages([chapter], 'Read page 50.'), /has 12 pages/);
  assert.equal(unavailablePages([chapter], 'Explain pages 2 and 3.'), null);
  assert.equal(unavailablePages([chapter, file], 'Read page 3.'), null);
  assert.match(unavailablePages([chapter, file], 'Read page 3 of Field Survey.'), /no searchable text in Field Survey/);
  assert.equal(unavailablePages([chapter, file], 'Compare Field Survey.pdf and Optics.pdf on page 3.'), null);
});
function output(value) {
  return { output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] }] };
}
function draft(quotation = quote) {
  return output({ kind: 'grounded', message: 'An unverified aside.', paragraphs: [
    { text: 'The exposure was 37 ms.', evidence: [{ passage: 'D1.2.1', quote: quotation }] }] });
}

test('initial retrieval gives each named reading evidence about the question', () => {
  const names = ['First Survey.pdf', 'Evening Survey.pdf', 'Calibration Notes.txt'];
  const files = names.map((name, i) => ({ name, id: String(i), mime: 'application/pdf',
    pages: Array.from({ length: 8 }, (_, p) => p === 6 ? 'The instrument calibration used a brass ring.' : 'Unrelated observations.') }));
  const library = makeLibrary(files);
  const passages = library.seed('Compare the calibration in First Survey.pdf and Evening Survey.');
  assert.deepEqual(passages.slice(0, 2).map(p => p.document).sort(), ['D1', 'D2']);
  assert.ok(passages.slice(0, 2).every(p => p.page === 7));
});

test('unrelated class readings cannot displace a fourth relevant passage', () => {
  const readings = Array.from({ length: 7 }, (_, i) => ({
    id: 'notes-' + i, name: 'Seminar ' + i + '.pdf', mime: 'application/pdf',
    pages: ['Finding the room.', 'Office hours.'],
  }));
  const report = { id: 'report', name: 'Field results.pdf', mime: 'application/pdf',
    pages: Array.from({ length: 8 }, (_, i) => 'Tram headway observation ' + (i + 1)) };
  for (const files of [[...readings, report], [report, ...readings]]) {
    const library = makeLibrary(files);
    const evidence = library.seed('What did the tram headway observations show?');
    assert.equal(evidence.length, 8);
    assert.ok(evidence.every(row => row.file.id === report.id));
    assert.equal(new Set(library.seed('Summarise').map(row => row.document)).size, files.length);
  }
});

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
  const projections = [];
  const request = async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer reader-token');
    if (url.includes('/studyWorkspaces/owner?')) return Response.json({ fields: { state: { stringValue: JSON.stringify(state) } } });
    assert.ok(url.includes('/readerNotebooks/owner:runQuery'));
    const query = JSON.parse(init.body).structuredQuery;
    assert.equal(query.limit, 12);
    const fields = query.select.fields.map(field => field.fieldPath);
    projections.push(fields);
    if (fields.length === 1) {
      assert.deepEqual(fields, ['sourceKey']);
      return Response.json([row(file.id, ''), row('other-reading', '')]);
    }
    assert.deepEqual(fields, ['sourceKey', 'name', 'mime', 'text', 'firstPage', 'totalPages']);
    assert.deepEqual(query.where.fieldFilter, { field: { fieldPath: 'sourceKey' }, op: 'IN',
      value: { arrayValue: { values: [{ stringValue: file.id }] } } });
    return Response.json([row(file.id, quote), row('other-reading', 'Unrelated film notes.')]);
  };
  const course = await loadClass('owner', 'reader-token', 'c1', null, null, request);
  assert.deepEqual(course.files.map(f => f.id), [file.id]);
  await assert.rejects(loadClass('owner', 'reader-token', 'c1', 't2', null, request), e => e.status === 409);
  await assert.rejects(loadClass('owner', 'reader-token', 'c1', null, 'other-reading', request), e => e.status === 404);
  assert.equal(projections.length, 1);
  state.classes[0].documents.push(...Array.from({ length: 14 }, (_, i) => `removed-${i}`));
  const older = await loadClass('owner', 'reader-token', 'c1', null, null, request);
  assert.deepEqual(older.files.map(f => f.id), [file.id]);
  assert.deepEqual(projections.slice(1), [['sourceKey'], ['sourceKey', 'name', 'mime', 'text', 'firstPage', 'totalPages']]);
});

test('page references scope both model evidence and limited-budget search to the named reading', () => {
  const files = ['First Survey.pdf', 'Repeat Survey.pdf'].map((name, i) => ({
    id: String(i), name, mime: 'application/pdf',
    pages: Array.from({ length: 8 }, (_, n) => 'Instrument exposure for site ' + (n + 1)),
  }));
  const lib = makeLibrary(files);
  for (const keywordOnly of [false, true]) {
    const input = 'What is the exposure on pages 4–6 of Repeat Survey?';
    const hits = lib.seed(input, undefined, { keywordOnly });
    assert.deepEqual(hits.map(hit => [hit.document, hit.page]), [['D2', 4], ['D2', 5], ['D2', 6]]);
    assert.deepEqual(lib.seed('Page 33 of First Survey.pdf', undefined, { keywordOnly }), []);
    assert.ok(lib.seed('Compare site exposure. Page 4 of First Survey.pdf', undefined, {
      currentQuestion: 'Compare site exposure.', keywordOnly,
    }).some(hit => hit.document === 'D2'));
  }
});

test('matching excerpts retain a late identifier and open on the exact characters in the source', () => {
  const text = 'This paragraph introduces the field trip. '.repeat(9) + 'The control measurement was 37 µm. The calibration was repeated.';
  const file = { id: 'notes', name: 'Instrument notes.pdf', mime: 'application/pdf', pages: [text] };
  const query = 'What was the control measurement?';
  const result = passageResults(makeLibrary([file]).search(query), true, query);
  const quote = result.citations[0].preview;
  assert.match(quote, /control measurement was 37 µm/);
  assert.ok(text.includes(quote));
  assert.ok(quote.length <= 260);
});
