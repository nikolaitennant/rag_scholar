// Values are integer microdollars. Reservations happen before the provider request.
// A completed call releases the difference from its reported usage. Interruptions keep the full reservation.
const standard = { answers: 5, requests: 10, indexes: 12, dailyCalls: 35, monthlyCalls: 350 };
const owner = { answers: 25, requests: 50, indexes: 24, dailyCalls: 100, monthlyCalls: 1000 };

const embeddingCalls = { day: 120, month: 1200 };
const sharedSpend = { day: 1250000, month: 8000000 };
const publicSpendWithOwnerReserve = { day: 1000000, month: 6000000 };

export function accountLimits(isOwner) {
  return isOwner === true ? owner : standard;
}

export function isStudyOwner(claims, configuredUid) {
  return Boolean(configuredUid) && claims.sub === configuredUid && claims.email_verified === true;
}

export class StudyBudget {
  constructor(storage, reserveForOwner = false) {
    this.storage = storage;
    this.reserveForOwner = reserveForOwner;
    this.db = storage.sql;
    this.db.exec('CREATE TABLE IF NOT EXISTS usage (period TEXT, bucket TEXT, used INTEGER NOT NULL, PRIMARY KEY(period,bucket))');
    this.db.exec('CREATE TABLE IF NOT EXISTS reservations (id TEXT PRIMARY KEY, day TEXT NOT NULL, micros INTEGER NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS review_holds (slot TEXT PRIMARY KEY, day TEXT NOT NULL, bucket TEXT NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS question_slots (id TEXT PRIMARY KEY, day TEXT NOT NULL, bucket TEXT NOT NULL)');
  }
  consume(limits, now, onAccepted) {
    const day = now.toISOString().slice(0, 10);
    const month = day.slice(0, 7);
    return this.storage.transactionSync(() => {
      this.db.exec('DELETE FROM usage WHERE period < ?', month);
      const buckets = limits.map(([period, ...rest]) => [period === 'day' ? day : month, ...rest]);
      for (const [period, bucket, max, units] of buckets) {
        const row = this.db.exec('SELECT used FROM usage WHERE period=? AND bucket=?', period, bucket).toArray()[0];
        if ((row?.used ?? 0) + units > max) return false;
      }
      for (const [period, bucket, , units] of buckets)
        this.db.exec('INSERT INTO usage VALUES(?,?,?) ON CONFLICT(period,bucket) DO UPDATE SET used=usage.used+excluded.used', period, bucket, units);
      return onAccepted ? onAccepted(day, month) : true;
    });
  }
  allowance(uid, isOwner, now = new Date()) {
    const { answers, requests } = accountLimits(isOwner);
    const day = now.toISOString().slice(0, 10);
    const rows = this.db.exec('SELECT bucket,used FROM usage WHERE period=? AND bucket IN (?,?)',
      day, 'question:' + uid, 'attempt:' + uid).toArray();
    const used = new Map(rows.map(row => [row.bucket, row.used]));
    return {
      plan: isOwner ? 'owner' : 'standard', answersPerDay: answers, requestsPerDay: requests,
      sharedLimit: this.sharedLimit(isOwner, day),
      answersRemaining: Math.max(0, answers - (used.get('question:' + uid) ?? 0)),
      requestsRemaining: Math.max(0, requests - (used.get('attempt:' + uid) ?? 0)),
    };
  }
  sharedLimit(isOwner, day) {
    const spend = this.reserveForOwner && !isOwner ? publicSpendWithOwnerReserve : sharedSpend;
    const { dailyCalls, monthlyCalls } = accountLimits(isOwner);
    const suffix = isOwner ? ':owner' : '';
    // A monthly limit outlasts a daily limit, so report the longer wait first.
    for (const [period, date, calls] of [['month', day.slice(0, 7), monthlyCalls], ['day', day, dailyCalls]]) {
      const rows = this.db.exec(
        'SELECT 1 FROM usage WHERE period=? AND ((bucket=? AND used>=?) OR (bucket=? AND used>=?) OR (bucket=? AND used>=?)) LIMIT 1',
        date, 'openai-cost', spend[period], 'openai-calls' + suffix, calls, 'embedding-calls' + suffix, embeddingCalls[period],
      ).toArray();
      if (rows.length) return period;
    }
    return null;
  }
  attempt(uid, now = new Date(), isOwner = false) {
    return this.consume([['day', 'attempt:' + uid, accountLimits(isOwner).requests, 1]], now);
  }
  beginQuestion(uid, now = new Date(), isOwner = false) {
    const bucket = 'question:' + uid;
    return this.consume([['day', bucket, accountLimits(isOwner).answers, 1]], now, day => {
      const id = crypto.randomUUID();
      for (const old of this.db.exec('SELECT * FROM review_holds WHERE day < ?', day).toArray()) this.releaseReview(old);
      this.db.exec('DELETE FROM question_slots WHERE day < ?', day);
      this.db.exec('INSERT INTO question_slots VALUES(?,?,?)', id, day, bucket);
      return id;
    });
  }
  finishQuestion(id, answered) {
    this.storage.transactionSync(() => {
      const hold = this.db.exec('SELECT * FROM review_holds WHERE slot=?', id).toArray()[0];
      if (hold) this.releaseReview(hold);
      const row = this.db.exec('SELECT day,bucket FROM question_slots WHERE id=?', id).toArray()[0];
      if (!row) return;
      if (!answered) this.db.exec('UPDATE usage SET used=used-1 WHERE period=? AND bucket=? AND used>0', row.day, row.bucket);
      this.db.exec('DELETE FROM question_slots WHERE id=?', id);
    });
  }
  releaseReview(hold) {
    this.db.exec('UPDATE usage SET used=used-1 WHERE bucket=? AND period IN (?,?) AND used>0',
      hold.bucket, hold.day, hold.day.slice(0, 7));
    this.db.exec('DELETE FROM review_holds WHERE slot=?', hold.slot);
  }
  inference(micros, now = new Date(), isOwner = false, slot, phase) {
    const { dailyCalls, monthlyCalls } = accountLimits(isOwner);
    const calls = isOwner ? 'openai-calls:owner' : 'openai-calls';
    const day = now.toISOString().slice(0, 10);
    const hold = slot && this.db.exec('SELECT * FROM review_holds WHERE slot=?', slot).toArray()[0];
    const heldToday = hold && hold.day === day && hold.bucket === calls;
    if (hold && !heldToday) this.storage.transactionSync(() => this.releaseReview(hold));
    // Admit the first research call and its evidence check together. Tool calls use
    // ordinary capacity. Every provider call still reserves its own full cash ceiling.
    const reserveCheck = slot && phase === 'study_answer' && !heldToday;
    const useCheck = heldToday && phase === 'check_evidence';
    const units = reserveCheck ? 2 : useCheck ? 0 : 1;
    return this.reserve(micros, calls, dailyCalls, monthlyCalls, now, isOwner, units, () => {
      if (reserveCheck) this.db.exec('INSERT INTO review_holds VALUES(?,?,?)', slot, day, calls);
      if (useCheck) this.db.exec('DELETE FROM review_holds WHERE slot=?', slot);
    });
  }
  indexing(uid, now = new Date(), isOwner = false) {
    return this.consume([['day', 'index:' + uid, accountLimits(isOwner).indexes, 1]], now);
  }
  embedding(micros, now = new Date(), isOwner = false) {
    return this.reserve(micros, isOwner ? 'embedding-calls:owner' : 'embedding-calls', embeddingCalls.day, embeddingCalls.month, now, isOwner);
  }
  reserve(micros, calls, dailyCalls, monthlyCalls, now, isOwner, units = 1, onAccepted) {
    if (!Number.isSafeInteger(micros) || micros <= 0) return false;
    // Both roles settle against the original shared cash ledger. Only their call counts are separate.
    const spend = this.reserveForOwner && !isOwner ? publicSpendWithOwnerReserve : sharedSpend;
    return this.consume([
      ['day', calls, dailyCalls, units], ['month', calls, monthlyCalls, units],
      ['day', 'openai-cost', spend.day, micros],
      ['month', 'openai-cost', spend.month, micros],
    ], now, (day, month) => {
      onAccepted?.();
      const id = crypto.randomUUID();
      this.db.exec('DELETE FROM reservations WHERE day < ?', month);
      this.db.exec('INSERT INTO reservations VALUES(?,?,?)', id, day, micros);
      return id;
    });
  }
  settle(id, cost) {
    if (!Number.isSafeInteger(cost) || cost < 0) return;
    this.storage.transactionSync(() => {
      const row = this.db.exec('SELECT day,micros FROM reservations WHERE id=?', id).toArray()[0];
      if (!row) return;
      const difference = cost - row.micros;
      this.db.exec('UPDATE usage SET used=used+? WHERE bucket=? AND period IN (?,?)',
        difference, 'openai-cost', row.day, row.day.slice(0, 7));
      this.db.exec('DELETE FROM reservations WHERE id=?', id);
    });
  }
}
