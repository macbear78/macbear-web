/**
 * Runs the engine against real MariaDB using TEMPORARY copies of the mr_* tables: they live only in
 * this test's connection, shadow nothing for other connections, and vanish when it closes.
 * Nothing persistent is created or changed. Opt in with MR_TEST_DB=1 (uses DB_* from the environment).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { loadConfig } from "../../src/mr/config.js";
import { runOnce } from "../../src/mr/engine.js";
import { createMockClient } from "../../src/mr/mockClient.js";
import { MariaStore } from "../../src/mr/store.js";

const enabled = process.env.MR_TEST_DB === "1";
const here = dirname(fileURLToPath(import.meta.url));
const migration = join(here, "..", "..", "..", "sql", "migrations", "20261225_mr_auto.up.sql");

const connect = () =>
  mysql.createConnection({
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });

let conn;

before(async () => {
  if (!enabled) return;
  conn = await connect();
  const statements = readFileSync(migration, "utf8")
    .replace(/^--.*$/gm, "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const sql of statements) {
    // Only CREATE TABLE (made TEMPORARY) and inserts into those temporary tables run here.
    assert.match(sql, /^(CREATE TABLE IF NOT EXISTS mr_|INSERT IGNORE INTO mr_)/);
    await conn.query(sql.replace("CREATE TABLE IF NOT EXISTS", "CREATE TEMPORARY TABLE"));
  }
});

after(async () => {
  if (conn) await conn.end();
});

const cfg = (o = {}) => ({ ...loadConfig(), dailyTokenCap: 300000, maxRunsPerDay: 5, ...o });

test("dry run on MariaDB (temporary tables)", { skip: !enabled }, async () => {
  const store = new MariaStore(conn, { lockConnection: conn });
  assert.equal(await store.getSetting("auto_enabled"), "0", "auto run starts off");
  const result = await runOnce({ store, client: createMockClient(), config: cfg(), trigger: "manual" });
  assert.equal(result.status, "completed", result.reason);

  const [[run]] = await conn.query("SELECT * FROM mr_runs WHERE id = ?", [result.runId]);
  assert.equal(run.status, "completed");
  assert.equal(run.api_calls, result.usage.calls);
  const [items] = await conn.query("SELECT * FROM mr_items");
  assert.equal(items.length, 2);
  const [facts] = await conn.query("SELECT source_url FROM mr_facts");
  assert.ok(facts.length > 0 && facts.every((f) => /^https:\/\/example\.com\/mock\//.test(f.source_url)));
  const [[report]] = await conn.query("SELECT body FROM mr_reports WHERE run_id = ?", [result.runId]);
  assert.match(report.body, /시장조사 자동 회차/);
});

test("the facts table itself rejects a URL that is not http(s)", { skip: !enabled }, async () => {
  await assert.rejects(conn.query("INSERT INTO mr_facts (item_id, content, source_url) VALUES (1, 'x', 'ftp://x')"));
  await assert.rejects(conn.query("INSERT INTO mr_facts (item_id, content, source_url) VALUES (1, 'x', '')"));
});

test("second run is turned away while another connection holds the lock", { skip: !enabled }, async () => {
  const other = await connect();
  try {
    const [[got]] = await other.query("SELECT GET_LOCK('macbear_mr_run', 0) AS got");
    assert.equal(Number(got.got), 1);
    const client = createMockClient();
    const result = await runOnce({ store: new MariaStore(conn, { lockConnection: conn }), client, config: cfg(), trigger: "manual" });
    assert.equal(result.status, "locked");
    assert.equal(client.calls.length, 0);
  } finally {
    await other.end(); // closing the connection releases its lock
  }
});

test("lock is free again after the holder disconnects", { skip: !enabled }, async () => {
  const store = new MariaStore(conn, { lockConnection: conn });
  assert.equal(await store.acquireLock(), true);
  await store.releaseLock();
});
