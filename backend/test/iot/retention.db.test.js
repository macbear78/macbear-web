/**
 * IoT reading retention against real MariaDB. A TEMPORARY copy of iot_current_readings shadows the
 * real table for this test's single connection only, so real readings are never touched.
 * Opt in with TEST_DB=1 (or MR_TEST_DB=1); uses DB_* from the environment.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

const enabled = process.env.TEST_DB === "1" || process.env.MR_TEST_DB === "1";
let pool;
let prune;

before(async () => {
  if (!enabled) return;
  process.env.DB_CONNECTION_LIMIT = "1";
  delete process.env.IOT_HISTORY_DAYS; // default 90
  ({ pool } = await import("../../src/db.js"));
  ({ pruneOldReadings: prune } = await import("../../src/iotCurrent.js"));
  // Same definition as the real table, but TEMPORARY (LIKE cannot reuse the same name).
  const [[def]] = await pool.query("SHOW CREATE TABLE iot_current_readings");
  const ddl = def["Create Table"].replace(/^CREATE TABLE/, "CREATE TEMPORARY TABLE");
  assert.match(ddl, /^CREATE TEMPORARY TABLE `iot_current_readings`/);
  await pool.query(ddl);
  await pool.query(
    `INSERT INTO iot_current_readings (current_a, measured_at, received_at) VALUES
       (1.0, NOW(3), NOW(3) - INTERVAL 100 DAY),
       (2.0, NOW(3), NOW(3) - INTERVAL 91 DAY),
       (3.0, NOW(3), NOW(3) - INTERVAL 89 DAY),
       (4.0, NOW(3) - INTERVAL 400 DAY, NOW(3))`
  );
});

after(async () => {
  if (pool) await pool.end(); // drops the temporary table
});

test("deletes only readings received more than 90 days ago", { skip: !enabled }, async () => {
  const deleted = await prune(Date.now());
  assert.equal(deleted, 2);
  const [rows] = await pool.query("SELECT current_a FROM iot_current_readings ORDER BY current_a");
  assert.deepEqual(rows.map((r) => Number(r.current_a)), [3, 4]);
});

test("a wrong device clock (old measured_at) does not delete a fresh reading", { skip: !enabled }, async () => {
  const [rows] = await pool.query("SELECT COUNT(*) AS n FROM iot_current_readings WHERE current_a = 4");
  assert.equal(Number(rows[0].n), 1);
});

test("runs at most once an hour", { skip: !enabled }, async () => {
  await pool.query(
    "INSERT INTO iot_current_readings (current_a, measured_at, received_at) VALUES (5.0, NOW(3), NOW(3) - INTERVAL 200 DAY)"
  );
  assert.equal(await prune(Date.now()), 0, "skipped within the hour");
  assert.equal(await prune(Date.now() + 61 * 60 * 1000), 1, "runs again after an hour");
});
