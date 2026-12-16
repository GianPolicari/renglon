// Daily caps without counting the day's rows on every request.
// SELECT COUNT(*) over today's rows reads every one of them (D1 bills index entries as rows read), so a day of N events
// read about N²/2 rows: some 3,200 events in a day would use up the free plan's 5 million reads, which this account shares
// with Cleanbasis. One counter row per day and kind costs one read and one write instead.
//   rs_daily  day (YYYY-MM-DD, UTC), k (events, layouts, crawl), n

let ready = false;
async function ensure(db) {
  if (ready) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS rs_daily (day TEXT NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, k)) WITHOUT ROWID').run();
  ready = true;
}

// Adds one to today's counter for k and returns true while it is within cap.
export async function underDailyCap(db, k, cap) {
  await ensure(db);
  const day = new Date().toISOString().slice(0, 10);
  const r = await db.prepare('INSERT INTO rs_daily (day, k, n) VALUES (?, ?, 1) ON CONFLICT (day, k) DO UPDATE SET n = n + 1 RETURNING n').bind(day, k).first();
  return !r || r.n <= cap;
}

// Counters older than the retention period go with the rest (called from the same occasional clean-up).
export function dailyCleanup(db, cutoffMs) {
  return db.prepare('DELETE FROM rs_daily WHERE day < ?').bind(new Date(cutoffMs).toISOString().slice(0, 10));
}
