import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLibrary, loadClass } from './library.js';
import { embed, embeddingModel, dimensions, indexPassages, indexVersion, queryEmbeddings } from './embeddings.js';
import { passageResults } from './agent.js';

const vector = axis => Array.from({ length: dimensions }, (_, i) => Number(i === axis));
const voyage = 'Oxygen cylinders ran dry and the ascent was abandoned.';
const question = 'Why did the climbers halt their expedition?';
const file = { id: 'field-report-12345', name: 'Field report.pdf', mime: 'application/pdf',
  pages: [...Array(15).fill('Measurements of the tripod.'), voyage] };
const model = async batch => batch.map(s => vector(s === voyage || s === question ? 0 : 1));

test('a paraphrase finds its source across pages, restores on another device, and keeps a restricted search in scope', async () => {
  let saved;
  const source = { ...file, saveIndex: (version, bytes) => { saved = { version, bytes }; } };
  const other = { ...file, id: 'other-file', name: 'Appendix.txt', pages: ['A tripod manual.'] };
  const library = makeLibrary([source, other]);
  assert.deepEqual(library.search(question), []);
  const calls = [];
  const generate = batch => { calls.push(batch); return model(batch); };
  const stats = await indexPassages(library, generate);
  assert.equal(stats.passages, 17);
  assert.equal(stats.cachedPassages, 0);
  assert.equal(saved.version, indexVersion);
  const queries = queryEmbeddings(generate);
  const [v, duplicate] = await queries([question, question]);
  assert.equal(v, duplicate);
  assert.equal(library.seed(question, v)[0].page, 16);
  const fallback = passageResults(library.seed(question, v));
  assert.equal(fallback.kind, 'search_results');
  assert.match(fallback.content, /allowance/);
  assert.equal(fallback.citations[0].preview, voyage);
  assert.equal(fallback.citations[0].page, 16);
  const noMatches = passageResults([], true);
  assert.deepEqual(noMatches.citations, []);
  assert.match(noMatches.content, /no matching words/);
  assert.equal(library.search(question, 'D2', 4, v)[0].file.id, other.id);
  await queries([question]);
  assert.equal(calls.length, 2);
  const reopened = makeLibrary([{ ...file, name: 'Renamed report.pdf', index: saved }]);
  assert.equal((await indexPassages(reopened, () => assert.fail('billed on a cache hit'))).cachedPassages, 16);
  assert.equal(reopened.search(question, '', 1, v)[0].text, voyage);
  for (const invalid of [{ version: 'old', bytes: saved.bytes }, { version: indexVersion, bytes: 'short' }]) {
    const stale = makeLibrary([{ ...file, index: invalid }]);
    assert.equal((await indexPassages(stale, model)).cachedPassages, 0);
  }
});

test('embedding calls reserve before transmission, settle actual input, and bind returned indexes to the right passage', async () => {
  const calls = [];
  const budget = { embedding: cost => { calls.push(['reserve', cost]); return 'reservation'; },
    settle: (id, cost) => calls.push(['settle', id, cost]) };
  await assert.rejects(embed(['passage'], {}, { embedding: () => false }, () => assert.fail('transmitted')),
    e => e.status === 429 && e.code === 'embedding_limit');
  const inputs = ['Frost', 'Earth'];
  const result = await embed(inputs, { OPENAI_API_KEY: 'example' }, budget, async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/embeddings');
    assert.deepEqual(JSON.parse(options.body), { model: embeddingModel, input: inputs, encoding_format: 'float', dimensions });
    return Response.json({ model: embeddingModel, usage: { total_tokens: 3 },
      data: [{ index: 1, embedding: vector(1) }, { index: 0, embedding: vector(0) }] });
  });
  assert.deepEqual(result, [vector(0), vector(1)]);
  assert.deepEqual(calls, [['reserve', 1], ['settle', 'reservation', 1]]);
  await assert.rejects(embed(inputs, {}, budget, () => Response.json({ model: embeddingModel, data: [] })), e => e.status === 503);
});

test('an interrupted class index preserves completed files and never publishes part of a reading', async () => {
  const saved = [];
  const first = { ...file, pages: ['One passage.'], saveIndex: () => saved.push('first') };
  const second = { ...file, pages: Array(128).fill('Another passage.'), saveIndex: () => saved.push('second') };
  let batches = 0;
  await assert.rejects(indexPassages(makeLibrary([first, second]), async input => {
    if (++batches === 2) throw Error('interrupted');
    return model(input);
  }), /interrupted/);
  assert.deepEqual(saved, ['first']);
});

test('cache writes target the signed-in reader and require the source revision seen when indexing began', async () => {
  const revision = '2026-12-06T12:00:00.123456Z';
  const calls = [];
  const request = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer reader');
    if (url.includes('studyWorkspaces')) return Response.json({}, { status: 404 });
    if (url.includes(':runQuery')) {
      const query = JSON.parse(options.body).structuredQuery;
      assert.equal(query.where.fieldFilter.value.arrayValue.values[0].stringValue, file.id);
      assert.ok(query.select.fields.some(f => f.fieldPath === 'vectorIndex'));
      return Response.json([{ document: { name: 'projects/p/databases/(default)/documents/readerNotebooks/owner/sources/2',
        updateTime: revision, fields: { sourceKey: { stringValue: file.id }, name: { stringValue: file.name },
          mime: { stringValue: file.mime }, text: { stringValue: voyage } } } }]);
    }
    const dest = new URL(url);
    assert.equal(options.method, 'PATCH');
    assert.ok(dest.pathname.endsWith('/readerNotebooks/owner/sources/2'));
    assert.equal(dest.searchParams.get('updateMask.fieldPaths'), 'vectorIndex');
    assert.equal(dest.searchParams.get('currentDocument.updateTime'), revision);
    calls.push(JSON.parse(options.body));
    return Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 400 });
  };
  const workspace = await loadClass('owner', 'reader', null, null, file.id, request, true);
  assert.equal(await workspace.files[0].saveIndex(indexVersion, 'AA=='), false);
  assert.deepEqual(Object.keys(calls[0].fields), ['vectorIndex']);
});
