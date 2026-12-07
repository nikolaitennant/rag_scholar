import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { openAI, passageResults, studyAnswer } from './agent.js';
import { makeLibrary } from './library.js';
import { isStudyOwner, StudyBudget } from './allowance.js';

function fixture(reserveForOwner = false) {
  const db = new DatabaseSync(':memory:');
  const budget = new StudyBudget({
    sql: { exec(sql, ...args) { const rows = db.prepare(sql).all(...args); return { toArray: () => rows }; } },
    transactionSync(callback) { db.exec('BEGIN'); try { const v = callback(); db.exec('COMMIT'); return v; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  }, reserveForOwner);
  return { db, budget };
}

test('question, provider-call and conservative financial limits are atomic and reset at UTC boundaries', () => {
  const { db, budget } = fixture();
  try {
    const day = new Date('2026-12-01');
    const inFlight = Array.from({ length: 5 }, () => budget.beginQuestion('one', day));
    assert.ok(inFlight.every(Boolean));
    assert.equal(budget.beginQuestion('one', day), false);
    budget.finishQuestion(inFlight[0], false);
    budget.finishQuestion(inFlight[0], false);
    budget.finishQuestion(inFlight[1], true);
    budget.finishQuestion(inFlight[1], false);
    assert.ok(budget.beginQuestion('one', day));
    assert.equal(budget.beginQuestion('one', day), false);
    assert.ok(budget.beginQuestion('two', day));
    for (let i = 0; i < 10; i++) assert.ok(budget.attempt('one', day));
    assert.equal(budget.attempt('one', day), false);
    assert.ok(budget.attempt('two', day));
    const tomorrow = new Date('2026-12-02');
    assert.ok(budget.attempt('one', tomorrow));
    assert.ok(budget.beginQuestion('one', tomorrow));
    budget.finishQuestion(inFlight[2], false);
    assert.equal(db.prepare("SELECT used FROM usage WHERE period='2026-12-02' AND bucket='question:one'").get().used, 1);
    assert.equal(budget.inference(-10), false);
    assert.equal(budget.embedding(0), false);
    const pilot = new Date('2026-11-15');
    for (let i = 0; i < 12; i++) assert.ok(budget.indexing('reader', pilot));
    assert.equal(budget.indexing('reader', pilot), false);
    const embed = budget.embedding(1100, pilot);
    assert.ok(embed);
    assert.equal(budget.inference(1250000, pilot), false);
    budget.settle(embed, 100);
    assert.ok(budget.inference(1249900, pilot));
    assert.equal(budget.embedding(1, pilot), false);
    for (let day = 1; day <= 6; day++) {
      const now = new Date(Date.UTC(2026, 11, day));
      assert.ok(budget.inference(1250000, now));
      assert.equal(budget.inference(1, now), false);
    }
    const rest = new Date('2026-12-07');
    assert.equal(budget.inference(500001, rest), false);
    assert.ok(budget.inference(500000, rest));
    assert.equal(budget.inference(1, rest), false);
    for (let i = 0; i < 35; i++) assert.ok(budget.inference(1, new Date('2027-01-01')));
    assert.equal(budget.inference(1, new Date('2027-01-01')), false);
    const later = new Date('2027-02-01');
    const ticket = budget.inference(1250000, later);
    budget.settle(ticket, 150);
    budget.settle(ticket, 0);
    assert.equal(budget.inference(1250000, later), false);
    assert.ok(budget.inference(1249850, later));
  } finally { db.close(); }
});

test('only the configured subject with a verified email receives owner usage', () => {
  const verified = { sub: 'site-owner', email_verified: true };
  assert.equal(isStudyOwner(verified, 'site-owner'), true);
  assert.equal(isStudyOwner(verified, undefined), false);
  assert.equal(isStudyOwner({ ...verified, sub: 'reader' }, 'site-owner'), false);
  assert.equal(isStudyOwner({ ...verified, email_verified: false }, 'site-owner'), false);
  assert.equal(isStudyOwner({ sub: 'site-owner' }, 'site-owner'), false);
});

test('owner requests have their own provider calls and a finite, readable daily allowance', t => {
  const { db, budget } = fixture(true);
  t.after(() => db.close());
  const day = new Date('2026-12-07T12:00:00Z');
  for (let i = 0; i < 35; i++) assert.ok(budget.inference(1, day));
  assert.equal(budget.inference(1, day), false);
  for (let i = 0; i < 100; i++) assert.ok(budget.inference(1, day, true));
  assert.equal(budget.inference(1, day, true), false);
  for (let i = 0; i < 120; i++) assert.ok(budget.embedding(1, day));
  assert.equal(budget.embedding(1, day), false);
  assert.ok(budget.embedding(1, day, true));

  for (let i = 0; i < 50; i++) assert.ok(budget.attempt('site-owner', day, true));
  assert.equal(budget.attempt('site-owner', day, true), false);
  const slots = Array.from({ length: 25 }, () => budget.beginQuestion('site-owner', day, true));
  assert.ok(slots.every(Boolean));
  assert.equal(budget.beginQuestion('site-owner', day, true), false);
  budget.finishQuestion(slots[0], false);
  assert.deepEqual(budget.allowance('site-owner', true, day), {
    plan: 'owner', sharedLimit: 'day', requestsPerDay: 50, answersPerDay: 25, requestsRemaining: 0, answersRemaining: 1,
  });
  assert.deepEqual(budget.allowance('reader', false, day), {
    plan: 'standard', sharedLimit: 'day', requestsPerDay: 10, answersPerDay: 5, requestsRemaining: 10, answersRemaining: 5,
  });
  assert.equal(budget.allowance('site-owner', true, new Date('2026-12-08')).answersRemaining, 25);
  for (let i = 0; i < 24; i++) assert.ok(budget.indexing('site-owner', day, true));
  assert.equal(budget.indexing('site-owner', day, true), false);
});

test('both roles share the original cash ledger and only the owner can spend the protected balance', t => {
  // Start with spend made on the previous release, then enable the owner reserve on that same storage.
  const { db, budget: oldBudget } = fixture();
  t.after(() => db.close());
  const day = new Date('2026-12-01');
  assert.ok(oldBudget.inference(950000, day));
  const budget = new StudyBudget(oldBudget.storage, true);
  assert.equal(budget.inference(50001, day), false);
  assert.ok(budget.embedding(50000, day));
  assert.equal(budget.embedding(1, day), false);
  const extra = budget.inference(250000, day, true);
  assert.ok(extra);
  assert.equal(budget.embedding(1, day, true), false);
  budget.settle(extra, 50000);
  assert.ok(budget.embedding(200000, day, true));
  assert.equal(budget.inference(1, day, true), false);
  for (let i = 2; i <= 5; i++) assert.ok(budget.inference(1000000, new Date(Date.UTC(2026, 11, i))));
  const sixth = new Date('2026-12-06');
  assert.ok(budget.inference(750000, sixth));
  assert.equal(budget.embedding(1, sixth), false);
  assert.ok(budget.inference(500000, sixth, true));
  assert.ok(budget.inference(1250000, new Date('2026-12-07'), true));
  const eighth = new Date('2026-12-08');
  assert.equal(budget.inference(250001, eighth, true), false);
  assert.ok(budget.embedding(250000, eighth, true));
  assert.equal(budget.inference(1, eighth, true), false);
  assert.ok(budget.inference(1000000, new Date('2027-01-01')));
});


test('shared limits report the applicable reset without using a personal answer', t => {
  const { db, budget } = fixture(true);
  t.after(() => db.close());
  const date = d => new Date(Date.UTC(2026, 11, d));
  assert.equal(budget.allowance('reader', false, date(1)).sharedLimit, null);
  for (let d = 1; d <= 6; d++) {
    assert.ok(budget.inference(1000000, date(d)));
    assert.equal(budget.allowance('reader', false, date(d)).sharedLimit, d === 6 ? 'month' : 'day');
  }
  const publicAllowance = budget.allowance('reader', false, date(7));
  assert.equal(publicAllowance.sharedLimit, 'month');
  assert.equal(publicAllowance.answersRemaining, 5);
  assert.equal(budget.allowance('owner', true, date(7)).sharedLimit, null);
  assert.equal(budget.allowance('reader', false, new Date('2027-01-01')).sharedLimit, null);
});

test('a class asking at once receives checked answers or traceable passages within the shared allowance', async t => {
  const { db, budget } = fixture(true);
  t.after(() => db.close());
  const now = new Date('2026-12-07T10:00:00Z');
  const quote = 'The control frequency was 713 hertz.';
  const file = { id: 'lab', name: 'Lab notes.pdf', mime: 'application/pdf', pages: [quote] };
  const question = 'What was the control frequency?';
  const library = makeLibrary([file]);
  const initial = library.seed(question);
  let calls = 0;
  // Only the network provider is simulated. Each student goes through the real research,
  // evidence review, reservation, accounting and passage rendering paths.
  async function provider(_url, options) {
    calls++;
    await new Promise(resolve => setImmediate(resolve));
    const reviewing = JSON.parse(options.body).text.format.name === 'check_evidence';
    const payload = reviewing ? { answersQuestion: true, p0: true } : { kind: 'grounded', message: '',
      paragraphs: [{ text: 'The frequency was 713 Hz.', evidence: [{ passage: 'D1.1.1', quote }] }] };
    return Response.json({ status: 'completed', usage: { input_tokens: 1200, output_tokens: 80 },
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(payload) }] }] });
  }
  const results = await Promise.all(Array.from({ length: 24 }, async (_, i) => {
    const uid = 'student-' + i;
    assert.ok(budget.attempt(uid, now));
    const slot = budget.beginQuestion(uid, now);
    assert.ok(slot);
    const ledger = { inference: (micros, phase) => budget.inference(micros, now, false, slot, phase),
      settle: (id, micros) => budget.settle(id, micros) };
    let generated = false;
    try {
      const answer = await studyAnswer(question, { files: [file], history: [], name: 'Physics' },
        body => openAI(body, { OPENAI_API_KEY: 'local-fixture' }, ledger, provider), { library, initial });
      generated = true;
      return answer;
    } catch (error) {
      assert.equal(error.code, 'generation_limit');
      return passageResults(initial, false, question);
    } finally {
      budget.finishQuestion(slot, generated);
      assert.equal(budget.allowance(uid, false, now).answersRemaining, generated ? 4 : 5);
    }
  }));
  const passages = results.filter(result => result.kind === 'search_results').length;
  assert.equal(passages, 7);
  assert.ok(results.every(result => result.citations[0]?.preview === quote));
  assert.ok(calls <= 35);
  t.diagnostic('24 simultaneous readers, ' + (24 - passages) + ' reviewed fixture answers, ' + passages + ' passage results, ' + calls + ' simulated provider calls');
});

test('an unused evidence check is refunded once, a consumed check is charged, and cash limits still apply', t => {
  const { db, budget } = fixture(true);
  t.after(() => db.close());
  const date = new Date('2026-12-07T23:59:59Z');
  const next = new Date('2026-12-08T00:00:00Z');
  const calls = (period, bucket = 'openai-calls') => db.prepare('SELECT used FROM usage WHERE period=? AND bucket=?').get(period, bucket)?.used ?? 0;
  const a = budget.beginQuestion('a', date);
  assert.ok(budget.inference(1000000, date, false, a, 'study_answer'));
  assert.equal(calls('2026-12-07'), 2);
  assert.equal(budget.inference(1, date, false, a, 'check_evidence'), false);
  budget.finishQuestion(a, false);
  budget.finishQuestion(a, false);
  assert.equal(calls('2026-12-07'), 1);
  assert.equal(calls('2026-12-07', 'openai-cost'), 1000000);

  const owner = budget.beginQuestion('owner', date, true);
  assert.ok(budget.inference(1, date, true, owner, 'study_answer'));
  assert.ok(budget.inference(1, date, true, owner, 'study_answer')); // extra research tool turn
  assert.equal(calls('2026-12-07', 'openai-calls:owner'), 3);
  assert.ok(budget.inference(1, next, true, owner, 'check_evidence'));
  budget.finishQuestion(owner, true);
  assert.equal(calls('2026-12-07', 'openai-calls:owner'), 2);
  assert.equal(calls('2026-12-08', 'openai-calls:owner'), 1);
  assert.equal(calls('2026-12', 'openai-calls:owner'), 3);
});
