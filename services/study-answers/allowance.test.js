import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { StudyBudget } from './allowance.js';

test('question, provider-call and conservative financial limits are atomic and reset at UTC boundaries', () => {
  const db = new DatabaseSync(':memory:');
  const budget = new StudyBudget({
    sql: { exec(sql, ...args) { const rows = db.prepare(sql).all(...args); return { toArray: () => rows }; } },
    transactionSync(callback) { db.exec('BEGIN'); try { const v = callback(); db.exec('COMMIT'); return v; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  });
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
