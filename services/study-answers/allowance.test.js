import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { StudyBudget } from './allowance.js';

test('five questions per reader, both model calls reserved atomically, daily and monthly resets', () => {
  const db = new DatabaseSync(':memory:');
  const budget = new StudyBudget({
    sql: { exec(sql, ...args) {
      const result = db.prepare(sql).all(...args);
      return { toArray: () => result };
    } },
    transactionSync(callback) {
      db.exec('BEGIN');
      try {
        const result = callback();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  });
  const firstDay = new Date('2026-12-01T00:00:00Z');
  try {
    assert.equal(budget.reserve('reader', 0, firstDay), false);
    for (let n = 0; n < 5; n++) assert.equal(budget.reserve('reader', 2, firstDay), true);
    assert.equal(budget.reserve('reader', 1, firstDay), false);
    for (let n = 0; n < 12; n++) assert.equal(budget.reserve('other-' + n, 2, firstDay), true);
    assert.equal(budget.reserve('last', 2, firstDay), false);
    assert.equal(budget.reserve('last', 1, firstDay), true);
    assert.equal(budget.reserve('extra', 1, firstDay), false);
    for (let day = 2; day <= 10; day++) {
      const now = new Date(Date.UTC(2026, 11, day));
      for (let n = 0; n < 35; n++) assert.equal(budget.reserve('reader-' + n, 1, now), true);
    }
    assert.equal(budget.reserve('reader', 1, new Date('2026-12-11T00:00:00Z')), false);
    assert.equal(budget.reserve('reader', 2, new Date('2027-01-01T00:00:00Z')), true);
  } finally { db.close(); }
});
