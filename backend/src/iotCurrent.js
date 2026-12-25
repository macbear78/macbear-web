import crypto from "node:crypto";
import { pool } from "./db.js";

// AWS IoT Rule (do not connect this server to MQTT, and do not copy the Pi cert/key).
// Rule name: billsaver_current_to_web
// Region: ap-northeast-2
// SQL: SELECT current_a, timestamp() AS measured_at FROM 'billsaver/gateway/current'
// HTTP action URL: https://macbear.co.kr/api/iot/current
// confirmationUrl: https://macbear.co.kr/api/iot/current
// Header name: X-Billsaver-Iot-Secret
// Secret env name: IOT_INGEST_SECRET  (value stays in backend/.env only, never in git)
// IAM role name to create in the account that owns
//   ai0cqrlhip6d-ats.iot.ap-northeast-2.amazonaws.com :
//   billsaver_current_to_web_role
//   Trust: sts:AssumeRole for service iot.amazonaws.com
//   Permissions: none for other AWS services. This action only POSTs to the URL above.
//   The caller who creates the rule also needs iam:PassRole on that role.
// After AWS posts DestinationConfirmation here, set the topic rule destination to ENABLED.

const HEADER_NAME = "x-billsaver-iot-secret";
const HISTORY_API_LIMIT = 20;
// Readings are kept for IOT_HISTORY_DAYS days (default 90), counted from when this server received
// them, so a wrong clock on the Pi cannot delete fresh rows. Pruning runs at most once an hour
// instead of on every insert, and a pruning error never fails the insert.
const HISTORY_DAYS = Math.max(1, Math.floor(Number(process.env.IOT_HISTORY_DAYS)) || 90);
const PRUNE_EVERY_MS = 60 * 60 * 1000;
const PRUNE_BATCH = 50000;
let lastPruneAt = 0;

/** Deletes readings older than HISTORY_DAYS. Returns the number deleted (0 when skipped). */
export async function pruneOldReadings(now = Date.now()) {
  if (now - lastPruneAt < PRUNE_EVERY_MS) return 0;
  lastPruneAt = now;
  const [result] = await pool.query(
    `DELETE FROM iot_current_readings WHERE received_at < NOW(3) - INTERVAL ? DAY LIMIT ${PRUNE_BATCH}`,
    [HISTORY_DAYS]
  );
  return result.affectedRows;
}
const CONFIRM_HOST = "iot.ap-northeast-2.amazonaws.com";

function headerSecret(req) {
  const value = req.headers[HEADER_NAME];
  return typeof value === "string" ? value : "";
}

function secretConfigured() {
  return typeof process.env.IOT_INGEST_SECRET === "string" && process.env.IOT_INGEST_SECRET.length > 0;
}

function secretMatches(provided) {
  const expected = process.env.IOT_INGEST_SECRET ?? "";
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseCurrent(value) {
  let current;
  if (typeof value === "number") {
    current = value;
  } else if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())) {
    current = Number(value.trim());
  } else {
    return null;
  }
  if (!Number.isFinite(current) || current < 0 || current > 100) return null;
  return Math.round(current * 1000) / 1000;
}

function parseMeasuredAt(value) {
  if (value == null || value === "") return new Date();
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value >= 1e12 ? value : value >= 1e9 ? value * 1000 : NaN;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "string") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function isConfirmation(req) {
  const header = String(req.headers["x-amz-rules-engine-message-type"] ?? "");
  const bodyType = req.body && typeof req.body === "object" ? String(req.body.messageType ?? "") : "";
  return header === "DestinationConfirmation" || bodyType === "DestinationConfirmation";
}

function officialEnableUrl(raw) {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (url.hostname !== CONFIRM_HOST) return null;
    if (!url.pathname.startsWith("/confirmdestination/")) return null;
    return url;
  } catch {
    return null;
  }
}

async function confirmDestination(req, res) {
  const enableUrl = officialEnableUrl(req.body?.enableUrl);
  if (!enableUrl) {
    res.status(400).json({ error: "invalid_confirmation" });
    return;
  }
  try {
    const response = await fetch(enableUrl, { method: "GET", redirect: "error" });
    if (!response.ok) {
      console.error("iot destination confirm failed:", response.status);
      res.status(502).json({ error: "confirm_failed" });
      return;
    }
    console.log("iot destination confirmation accepted");
    res.json({ ok: true, confirmed: true });
  } catch (err) {
    console.error("iot destination confirm error:", err.message);
    res.status(502).json({ error: "confirm_failed" });
  }
}

function mapReading(row) {
  if (!row) return null;
  const measured = row.measured_at instanceof Date ? row.measured_at : new Date(row.measured_at);
  return {
    currentA: Number(row.current_a),
    measuredAt: measured.toISOString(),
  };
}

async function readCurrent(_req, res) {
  try {
    const [latestRows] = await pool.query(
      `SELECT current_a, measured_at
       FROM iot_current_readings
       ORDER BY measured_at DESC, id DESC
       LIMIT 1`
    );
    const [historyRows] = await pool.query(
      `SELECT current_a, measured_at
       FROM iot_current_readings
       ORDER BY measured_at DESC, id DESC
       LIMIT ${HISTORY_API_LIMIT}`
    );
    res.json({
      latest: mapReading(latestRows[0]),
      history: historyRows.map(mapReading),
    });
  } catch (err) {
    console.error("iot current read error:", err.message);
    res.status(500).json({ error: "db_error", detail: err.message });
  }
}

async function ingestCurrent(req, res) {
  if (isConfirmation(req)) {
    await confirmDestination(req, res);
    return;
  }

  if (!secretConfigured() || !secretMatches(headerSecret(req))) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    res.status(400).json({ error: "invalid_body" });
    return;
  }

  const currentA = parseCurrent(body.current_a);
  if (currentA == null) {
    res.status(400).json({
      error: "invalid_current",
      detail: "current_a는 0 이상 100 이하의 숫자여야 합니다.",
    });
    return;
  }

  const hasMeasuredAt = Object.prototype.hasOwnProperty.call(body, "measured_at") && body.measured_at != null && body.measured_at !== "";
  const measuredAt = parseMeasuredAt(hasMeasuredAt ? body.measured_at : null);
  if (!measuredAt) {
    res.status(400).json({ error: "invalid_measured_at" });
    return;
  }

  try {
    await pool.query(
      `INSERT INTO iot_current_readings (current_a, measured_at) VALUES (?, ?)`,
      [currentA, measuredAt]
    );
    pruneOldReadings().catch((err) => console.error("iot current prune error:", err.message));
    res.json({
      ok: true,
      currentA,
      measuredAt: measuredAt.toISOString(),
    });
  } catch (err) {
    console.error("iot current ingest error:", err.message);
    res.status(500).json({ error: "db_error", detail: err.message });
  }
}

export function registerIotIngestRoute(app) {
  app.post("/api/iot/current", ingestCurrent);
}

export function registerIotReadRoute(api) {
  api.get("/iot/current", readCurrent);
}
