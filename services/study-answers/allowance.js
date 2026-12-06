export class StudyBudget {
  constructor(storage) {
    this.storage = storage;
    this.db = storage.sql;
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS usage (period TEXT, bucket TEXT, used INTEGER NOT NULL, PRIMARY KEY(period,bucket))',
    );
  }
  reserve(uid, modelCalls, now = new Date()) {
    if (modelCalls !== 1 && modelCalls !== 2) return false;
    const day = now.toISOString().slice(0, 10);
    const month = day.slice(0, 7);
    const limits = [
      [month, 'global', 350, modelCalls],
      [day, 'global', 35, modelCalls],
      [day, uid, 5, 1],
    ];
    return this.storage.transactionSync(() => {
      this.db.exec('DELETE FROM usage WHERE period < ?', month);
      for (const [period, bucket, max, units] of limits) {
        const row = this.db
          .exec('SELECT used FROM usage WHERE period=? AND bucket=?', period, bucket)
          .toArray()[0];
        if ((row?.used ?? 0) + units > max) return false;
      }
      for (const [period, bucket, , units] of limits) {
        this.db.exec(
          'INSERT INTO usage VALUES(?,?,?) ON CONFLICT(period,bucket) DO UPDATE SET used=usage.used+excluded.used',
          period,
          bucket,
          units,
        );
      }
      return true;
    });
  }
}
