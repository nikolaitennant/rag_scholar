// Values are integer microdollars. Reservations happen before the provider request.
// A completed call releases the difference from its reported usage. Interruptions keep the full reservation.
export class StudyBudget {
  constructor(storage) {
    this.storage = storage;
    this.db = storage.sql;
    this.db.exec('CREATE TABLE IF NOT EXISTS usage (period TEXT, bucket TEXT, used INTEGER NOT NULL, PRIMARY KEY(period,bucket))');
    this.db.exec('CREATE TABLE IF NOT EXISTS reservations (id TEXT PRIMARY KEY, day TEXT NOT NULL, micros INTEGER NOT NULL)');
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
  question(uid, now = new Date()) {
    return this.consume([['day', 'question:' + uid, 5, 1]], now);
  }
  inference(micros, now = new Date()) {
    if (!Number.isSafeInteger(micros) || micros <= 0) return false;
    return this.consume([
      ['day', 'openai-calls', 35, 1], ['month', 'openai-calls', 350, 1],
      ['day', 'openai-cost', 1250000, micros], ['month', 'openai-cost', 8000000, micros],
    ], now, (day, month) => {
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
