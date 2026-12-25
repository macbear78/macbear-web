#!/usr/bin/env node
/**
 * 시장조사 자동화: one execution, separate from the web server. cron calls this; it exits when done.
 *
 *   node scripts/mr-run.js                 real run (Claude API + MariaDB)
 *   node scripts/mr-run.js --dry-run       no API calls, in-memory store
 *   node scripts/mr-run.js --dry-run --db  no API calls, real mr_* tables
 *   --trigger=manual                       recorded on the run (default: cron)
 *
 * Exit code 1 only when the run failed; limits, "already running" and "not configured" exit 0.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const here = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(here, "..", ".env"), quiet: true });

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");
const useDb = !dryRun || args.has("--db");
const trigger = [...args].find((a) => a.startsWith("--trigger="))?.split("=")[1] === "manual" ? "manual" : "cron";

const { loadConfig } = await import("../src/mr/config.js");
const { runOnce } = await import("../src/mr/engine.js");
const { MariaStore, MemoryStore } = await import("../src/mr/store.js");
const { redact } = await import("../src/mr/util.js");

const log = (msg) => console.error(`[mr ${new Date().toISOString()}] ${msg}`);
const config = loadConfig();
if (dryRun && !config.dailyTokenCap) {
  config.dailyTokenCap = 300000;
  log("dry run: MR_DAILY_TOKEN_CAP not set, using 300000 for this dry run only");
}

let pool = null;
let exitCode = 0;
try {
  let store;
  if (useDb) {
    ({ pool } = await import("../src/db.js"));
    store = new MariaStore(pool);
  } else {
    store = new MemoryStore();
  }

  let client;
  if (dryRun) {
    const { createMockClient } = await import("../src/mr/mockClient.js");
    client = createMockClient();
  } else {
    const { createAnthropicClient } = await import("../src/mr/llm.js");
    client = createAnthropicClient();
  }

  log(`start (${dryRun ? "dry run" : "live"}, store=${useDb ? "mariadb" : "memory"}, trigger=${trigger})`);
  const result = await runOnce({ store, client, config, trigger, log });
  const { summary, ...brief } = result;
  console.log(JSON.stringify(brief, null, 2));
  if (dryRun && !useDb && store.reports.length) console.log(`\n${store.reports.at(-1).body}`);
  if (result.status === "failed") exitCode = 1;
} catch (err) {
  log(`error: ${redact(err.message)}`);
  exitCode = 1;
} finally {
  if (pool) await pool.end();
}
process.exit(exitCode);
