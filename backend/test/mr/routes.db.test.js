/**
 * Admin API (/api/mr/*) against real MariaDB with TEMPORARY mr_* tables. The pool is limited to one
 * connection so the routes see the temporary tables; they vanish when the test ends. Nothing
 * persistent is created or changed. Opt in with MR_TEST_DB=1 (uses DB_* from the environment).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const enabled = process.env.MR_TEST_DB === "1";
const here = dirname(fileURLToPath(import.meta.url));
const migration = join(here, "..", "..", "..", "sql", "migrations", "20261225_mr_auto.up.sql");

let server;
let base;
let token;
let pool;

async function call(method, path, { body, auth = true, headers = {} } = {}) {
  const h = { ...headers };
  if (auth) h.Authorization = `Bearer ${token}`;
  if (body !== undefined && !h["Content-Type"]) h["Content-Type"] = "application/json";
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

before(async () => {
  if (!enabled) return;
  process.env.DB_CONNECTION_LIMIT = "1";
  process.env.MR_DAILY_TOKEN_CAP = "";
  process.env.CORS_ORIGIN = "https://macbear.co.kr";
  const express = (await import("express")).default;
  ({ pool } = await import("../../src/db.js"));
  const { requireAuth, signToken } = await import("../../src/auth.js");
  const { registerMarketResearchAutoRoutes } = await import("../../src/marketResearchAuto.js");

  const app = express();
  app.use(express.json());
  const api = express.Router();
  api.use(requireAuth("ready"));
  registerMarketResearchAutoRoutes(api);
  app.use("/api", api);
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  token = signToken({ sub: "test", stage: "ready", exp: Date.now() + 60000 });
});

after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
});

test("without the tables the API says the migration is missing", { skip: !enabled }, async (t) => {
  const [real] = await pool.query("SHOW TABLES LIKE 'mr_runs'");
  if (real.length) {
    t.skip("the real mr_* tables exist (migration applied), so this case cannot happen here");
    return;
  }
  const r = await call("GET", "/mr/overview");
  assert.equal(r.status, 503);
  assert.equal(r.data.error, "mr_not_installed");
});

test("set up temporary tables and seed them with a dry run", { skip: !enabled }, async () => {
  const conn = await pool.getConnection();
  try {
    const statements = readFileSync(migration, "utf8").replace(/^--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
    for (const sql of statements) {
      assert.match(sql, /^(CREATE TABLE IF NOT EXISTS mr_|INSERT IGNORE INTO mr_)/);
      await conn.query(sql.replace("CREATE TABLE IF NOT EXISTS", "CREATE TEMPORARY TABLE"));
    }
    const { runOnce } = await import("../../src/mr/engine.js");
    const { MariaStore } = await import("../../src/mr/store.js");
    const { createMockClient } = await import("../../src/mr/mockClient.js");
    const { loadConfig } = await import("../../src/mr/config.js");
    const result = await runOnce({
      store: new MariaStore(conn, { lockConnection: conn }),
      client: createMockClient(),
      config: { ...loadConfig(), dailyTokenCap: 300000 },
      trigger: "manual",
    });
    assert.equal(result.status, "completed");
  } finally {
    conn.release();
  }
});

test("every route needs a logged-in, PIN-verified session", { skip: !enabled }, async () => {
  for (const [m, p] of [["GET", "/mr/overview"], ["GET", "/mr/items"], ["PUT", "/mr/settings"], ["POST", "/mr/run-now"]]) {
    const r = await call(m, p, { auth: false, body: m === "GET" ? undefined : {} });
    assert.equal(r.status, 401, `${m} ${p}`);
  }
  const { signToken } = await import("../../src/auth.js");
  const pinStage = signToken({ sub: "test", stage: "pin", exp: Date.now() + 60000 });
  const r = await fetch(`${base}/api/mr/overview`, { headers: { Authorization: `Bearer ${pinStage}` } });
  assert.equal(r.status, 403);
});

test("overview: report, auto switch off, usage and limits", { skip: !enabled }, async () => {
  const r = await call("GET", "/mr/overview");
  assert.equal(r.status, 200);
  assert.match(r.data.report.body, /시장조사 자동 회차/);
  assert.equal(r.data.autoEnabled, false);
  assert.equal(r.data.running, false);
  assert.equal(r.data.usageToday.runs, 1);
  assert.equal(r.data.limits.tokens, null);
  assert.equal(r.data.report.summary.verified.length, 2);
});

test("items: filter, sort, detail with facts and inferences", { skip: !enabled }, async () => {
  const all = await call("GET", "/mr/items?sort=date");
  assert.equal(all.status, 200);
  assert.equal(all.data.items.length, 2);
  const rec = await call("GET", "/mr/items?verdict=recommend&sort=score");
  assert.ok(rec.data.items.every((i) => i.verdict === "recommend"));
  assert.equal((await call("GET", "/mr/items?verdict=bogus")).status, 400);

  const detail = await call("GET", `/mr/items/${all.data.items[0].id}`);
  assert.equal(detail.status, 200);
  assert.ok(detail.data.facts.length > 0);
  assert.ok(detail.data.facts.every((f) => /^https?:\/\//.test(f.sourceUrl)));
  assert.ok(detail.data.inferences.some((n) => n.kind === "verify"));
  assert.ok(detail.data.crossExam.failure_reasons.length > 0);
  assert.equal(detail.data.scores.customer_access.score, null);
  assert.equal((await call("GET", "/mr/items/999999")).status, 404);
});

test("feedback: interest, exclude with memo, clear; bad input rejected", { skip: !enabled }, async () => {
  const id = (await call("GET", "/mr/items")).data.items[0].id;
  assert.equal((await call("PUT", `/mr/items/${id}/feedback`, { body: { choice: "interest" } })).status, 200);
  const ex = await call("PUT", `/mr/items/${id}/feedback`, { body: { choice: "exclude", memo: "경쟁 많음" } });
  assert.deepEqual(ex.data.feedback, { choice: "exclude", memo: "경쟁 많음" });
  assert.equal((await call("GET", `/mr/items/${id}`)).data.feedback.choice, "exclude");
  assert.equal((await call("PUT", `/mr/items/${id}/feedback`, { body: { choice: "love" } })).status, 400);
  assert.equal((await call("PUT", `/mr/items/${id}/feedback`, { body: { choice: null } })).status, 200);
  assert.equal((await call("GET", `/mr/items/${id}`)).data.feedback, null);
});

test("CSRF: a foreign Origin or a non-JSON body cannot change anything", { skip: !enabled }, async () => {
  const bad = await call("PUT", "/mr/settings", { body: { autoEnabled: true }, headers: { Origin: "https://evil.example" } });
  assert.equal(bad.status, 403);
  const form = await call("PUT", "/mr/settings", {
    body: "autoEnabled=true",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  assert.equal(form.status, 415);
  const ok = await call("PUT", "/mr/settings", { body: { autoEnabled: false }, headers: { Origin: "https://macbear.co.kr" } });
  assert.equal(ok.status, 200);
  assert.equal((await call("GET", "/mr/overview")).data.autoEnabled, false);
});

test("auto switch on and off", { skip: !enabled }, async () => {
  assert.equal((await call("PUT", "/mr/settings", { body: { autoEnabled: true } })).status, 200);
  assert.equal((await call("GET", "/mr/overview")).data.autoEnabled, true);
  assert.equal((await call("PUT", "/mr/settings", { body: { autoEnabled: "yes" } })).status, 400);
  await call("PUT", "/mr/settings", { body: { autoEnabled: false } });
});

test("question queue: add, duplicate, change priority, delete", { skip: !enabled }, async () => {
  const add = await call("POST", "/mr/questions", { body: { question: "식당 냉동고 고장 알림 수요가 있는가?", priority: 4 } });
  assert.equal(add.status, 201);
  assert.equal(add.data.source, "user");
  assert.equal(add.data.itemId, null);
  const dup = await call("POST", "/mr/questions", { body: { question: "식당 냉동고 고장 알림 수요가 있는가", priority: 2 } });
  assert.equal(dup.status, 409);
  assert.equal((await call("POST", "/mr/questions", { body: { question: "", priority: 3 } })).status, 400);
  assert.equal((await call("POST", "/mr/questions", { body: { question: "x?", priority: 9 } })).status, 400);

  assert.equal((await call("PATCH", `/mr/questions/${add.data.id}`, { body: { priority: 1 } })).status, 200);
  const list = await call("GET", "/mr/questions?status=pending");
  assert.equal(list.data.items.find((q) => q.id === add.data.id).priority, 1);

  assert.equal((await call("DELETE", `/mr/questions/${add.data.id}`)).status, 200);
  const after = await call("GET", "/mr/questions?status=pending");
  assert.ok(!after.data.items.some((q) => q.id === add.data.id));
  assert.equal((await call("DELETE", `/mr/questions/${add.data.id}`)).status, 404);
});

test("run history lists usage and whether a report exists", { skip: !enabled }, async () => {
  const r = await call("GET", "/mr/runs");
  assert.equal(r.status, 200);
  assert.equal(r.data.items[0].status, "completed");
  assert.equal(r.data.items[0].hasReport, true);
  assert.ok(r.data.items[0].apiCalls > 0);
  const rep = await call("GET", `/mr/reports/${r.data.items[0].id}`);
  assert.equal(rep.status, 200);
});

test("run now refuses without a token cap (and starts no process)", { skip: !enabled }, async () => {
  const r = await call("POST", "/mr/run-now", { body: {} });
  assert.equal(r.status, 409);
  assert.equal(r.data.error, "not_configured");
});
