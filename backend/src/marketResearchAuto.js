import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "./db.js";
import { startBlocker } from "./mr/budget.js";
import { loadConfig, VERDICTS } from "./mr/config.js";
import { kstDay, textKey } from "./mr/util.js";

/**
 * Admin API for 시장조사 자동화 (/api/mr/*). Mounted on the router that already requires a
 * logged-in, PIN-verified session (requireAuth("ready")), so every route here is admin-only.
 * The engine itself never runs inside this process: "지금 실행" starts scripts/mr-run.js as a
 * separate, low-priority process with the same daily limits as cron.
 */

const backendDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCK_NAME = "macbear_mr_run";
const ITEM_VERDICTS = ["candidate", ...VERDICTS];

function allowedOrigins(req) {
  const list = String(process.env.CORS_ORIGIN ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const host = req.headers["x-forwarded-host"] ?? req.headers.host;
  if (host) list.push(`https://${host}`, `http://${host}`);
  return list;
}

/**
 * CSRF defense for requests that change state. The session token travels in an Authorization
 * header that browsers never attach on their own, so a forged cross-site request has no token.
 * On top of that: a browser-sent Origin must be this site, and bodies must be JSON (which a plain
 * cross-site form cannot send without a CORS preflight).
 */
function sameOriginOnly(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !allowedOrigins(req).includes(origin)) {
    res.status(403).json({ error: "bad_origin", detail: "허용되지 않은 요청입니다." });
    return;
  }
  if (req.headers["content-type"] && !req.is("application/json")) {
    res.status(415).json({ error: "json_required", detail: "JSON 요청만 받습니다." });
    return;
  }
  next();
}

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function parseJson(text, fallback) {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
}

function fail(res, label, err) {
  if (err?.code === "ER_NO_SUCH_TABLE") {
    res.status(503).json({
      error: "mr_not_installed",
      detail: "자동 조사 테이블이 아직 없습니다. 마이그레이션을 먼저 적용해 주세요.",
    });
    return;
  }
  console.error(`mr ${label} error:`, err.message);
  res.status(500).json({ error: "db_error", detail: "처리 중 오류가 발생했습니다." });
}

async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function isRunning() {
  const rows = await query("SELECT IS_USED_LOCK(?) AS holder", [LOCK_NAME]);
  return rows[0]?.holder != null;
}

async function usageToday() {
  const rows = await query(
    `SELECT COUNT(*) AS runs, COALESCE(SUM(searches), 0) AS searches, COALESCE(SUM(api_calls), 0) AS calls,
            COALESCE(SUM(input_tokens + output_tokens), 0) AS tokens
     FROM mr_runs WHERE run_day = ?`,
    [kstDay()]
  );
  const r = rows[0] ?? {};
  return { runs: Number(r.runs), searches: Number(r.searches), calls: Number(r.calls), tokens: Number(r.tokens) };
}

function limitsView(config) {
  return {
    runs: config.maxRunsPerDay,
    searches: config.maxSearchesPerDay,
    calls: config.maxCallsPerDay,
    tokens: config.dailyTokenCap || null,
  };
}

const RUN_COLUMNS = `id, run_day, run_trigger, status, stage, resumed_from, searches, api_calls, input_tokens,
  output_tokens, error, started_at, finished_at`;

function mapRun(r) {
  return {
    id: r.id,
    day: r.run_day instanceof Date ? kstDay(r.run_day) : String(r.run_day).slice(0, 10),
    trigger: r.run_trigger,
    status: r.status,
    stage: r.stage,
    resumedFrom: r.resumed_from,
    searches: r.searches,
    apiCalls: r.api_calls,
    inputTokens: r.input_tokens,
    outputTokens: r.output_tokens,
    error: r.error,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
  };
}

function mapItem(r) {
  return {
    id: r.id,
    name: r.name,
    targetCustomer: r.target_customer,
    problem: r.problem,
    currentSolution: r.current_solution,
    solution: r.solution,
    scores: parseJson(r.scores_json, null),
    totalScore: r.total_score === null ? null : Number(r.total_score),
    verdict: r.verdict,
    verdictReason: r.verdict_reason,
    prevVerdict: r.prev_verdict,
    crossExam: parseJson(r.crossexam_json, null),
    feedback: r.choice ? { choice: r.choice, memo: r.memo } : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapQuestion(r) {
  return {
    id: r.id,
    question: r.question,
    itemId: r.item_id,
    itemName: r.item_name ?? null,
    parentId: r.parent_id,
    depth: r.depth,
    priority: r.priority,
    status: r.status,
    source: r.source,
    createdAt: r.created_at,
  };
}

function startRunProcess() {
  mkdirSync(join(backendDir, "logs"), { recursive: true });
  const log = openSync(join(backendDir, "logs", "mr-run.log"), "a");
  const child = spawn("nice", ["-n", "10", process.execPath, "scripts/mr-run.js", "--trigger=manual"], {
    cwd: backendDir,
    detached: true,
    stdio: ["ignore", log, log],
    env: process.env,
  });
  child.on("error", (err) => console.error("mr run spawn error:", err.message));
  child.unref();
}

export function registerMarketResearchAutoRoutes(api) {
  api.use("/mr", sameOriginOnly);

  // 오늘의 보고 + 상태
  api.get("/mr/overview", async (_req, res) => {
    try {
      const config = loadConfig();
      const [report] = await query(`SELECT run_id, body, summary_json, created_at FROM mr_reports ORDER BY run_id DESC LIMIT 1`);
      const [lastRun] = await query(`SELECT ${RUN_COLUMNS} FROM mr_runs ORDER BY id DESC LIMIT 1`);
      const [auto] = await query(`SELECT value FROM mr_settings WHERE name = 'auto_enabled'`);
      const counts = await query(`SELECT verdict, COUNT(*) AS n FROM mr_items GROUP BY verdict`);
      const pending = await query(`SELECT COUNT(*) AS n FROM mr_questions WHERE status = 'pending'`);
      res.json({
        report: report
          ? { runId: report.run_id, body: report.body, summary: parseJson(report.summary_json, null), createdAt: report.created_at }
          : null,
        lastRun: lastRun ? mapRun(lastRun) : null,
        autoEnabled: auto?.value === "1",
        running: await isRunning(),
        usageToday: await usageToday(),
        limits: limitsView(config),
        scope: config.scope,
        verdictCounts: Object.fromEntries(counts.map((c) => [c.verdict, Number(c.n)])),
        pendingQuestions: Number(pending[0]?.n ?? 0),
      });
    } catch (err) {
      fail(res, "overview", err);
    }
  });

  api.get("/mr/reports/:runId", async (req, res) => {
    const runId = parseId(req.params.runId);
    if (!runId) return res.status(400).json({ error: "invalid_id", detail: "잘못된 ID입니다." });
    try {
      const [row] = await query(`SELECT run_id, body, summary_json, created_at FROM mr_reports WHERE run_id = ?`, [runId]);
      if (!row) return res.status(404).json({ error: "not_found", detail: "보고서를 찾을 수 없습니다." });
      res.json({ runId: row.run_id, body: row.body, summary: parseJson(row.summary_json, null), createdAt: row.created_at });
    } catch (err) {
      fail(res, "report", err);
    }
  });

  // 아이템 목록: 판정 필터, 점수순/날짜순
  api.get("/mr/items", async (req, res) => {
    const verdict = String(req.query.verdict ?? "");
    const sort = req.query.sort === "date" ? "date" : "score";
    if (verdict && !ITEM_VERDICTS.includes(verdict)) {
      return res.status(400).json({ error: "invalid_verdict", detail: "알 수 없는 판정입니다." });
    }
    try {
      const rows = await query(
        `SELECT i.*, f.choice, f.memo FROM mr_items i LEFT JOIN mr_feedback f ON f.item_id = i.id
         ${verdict ? "WHERE i.verdict = ?" : ""}
         ORDER BY ${sort === "date" ? "i.updated_at DESC, i.id DESC" : "i.total_score IS NULL, i.total_score DESC, i.id DESC"}
         LIMIT 300`,
        verdict ? [verdict] : []
      );
      res.json({
        items: rows.map((r) => {
          const { crossExam, scores, ...rest } = mapItem(r);
          return rest;
        }),
      });
    } catch (err) {
      fail(res, "items", err);
    }
  });

  // 아이템 상세: 점수와 이유, 사실(출처), AI 추론, 실패할 이유
  api.get("/mr/items/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "invalid_id", detail: "잘못된 ID입니다." });
    try {
      const [row] = await query(
        `SELECT i.*, f.choice, f.memo FROM mr_items i LEFT JOIN mr_feedback f ON f.item_id = i.id WHERE i.id = ?`,
        [id]
      );
      if (!row) return res.status(404).json({ error: "not_found", detail: "아이템을 찾을 수 없습니다." });
      const facts = await query(
        `SELECT id, content, source_url, source_title, published_at, checked_at FROM mr_facts WHERE item_id = ? ORDER BY id`,
        [id]
      );
      const inferences = await query(
        `SELECT id, kind, content, fact_ids, created_at FROM mr_inferences WHERE item_id = ? ORDER BY id`,
        [id]
      );
      const questions = await query(
        `SELECT id, question, item_id, parent_id, depth, priority, status, source, created_at FROM mr_questions
         WHERE item_id = ? AND status <> 'dropped' ORDER BY status = 'pending' DESC, priority DESC, id`,
        [id]
      );
      res.json({
        ...mapItem(row),
        facts: facts.map((f) => ({
          id: f.id,
          content: f.content,
          sourceUrl: f.source_url,
          sourceTitle: f.source_title,
          publishedAt: f.published_at,
          checkedAt: f.checked_at,
        })),
        inferences: inferences.map((n) => ({
          id: n.id,
          kind: n.kind,
          content: n.content,
          factIds: parseJson(n.fact_ids, []),
          createdAt: n.created_at,
        })),
        questions: questions.map(mapQuestion),
      });
    } catch (err) {
      fail(res, "item", err);
    }
  });

  // 관심 / 제외 + 메모. choice 가 비어 있으면 선택을 지운다.
  api.put("/mr/items/:id/feedback", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "invalid_id", detail: "잘못된 ID입니다." });
    const choice = req.body?.choice ?? null;
    const memo = String(req.body?.memo ?? "").trim();
    if (choice !== null && choice !== "interest" && choice !== "exclude") {
      return res.status(400).json({ error: "invalid_choice", detail: "관심 또는 제외만 고를 수 있습니다." });
    }
    if (memo.length > 1000) return res.status(400).json({ error: "memo_too_long", detail: "메모는 1000자 이하여야 합니다." });
    try {
      const [item] = await query(`SELECT id FROM mr_items WHERE id = ?`, [id]);
      if (!item) return res.status(404).json({ error: "not_found", detail: "아이템을 찾을 수 없습니다." });
      if (choice === null) {
        await query(`DELETE FROM mr_feedback WHERE item_id = ?`, [id]);
        return res.json({ feedback: null });
      }
      await query(
        `INSERT INTO mr_feedback (item_id, choice, memo) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE choice = VALUES(choice), memo = VALUES(memo)`,
        [id, choice, memo || null]
      );
      res.json({ feedback: { choice, memo: memo || null } });
    } catch (err) {
      fail(res, "feedback", err);
    }
  });

  // 질문 대기열
  api.get("/mr/questions", async (req, res) => {
    const status = ["pending", "done", "all"].includes(req.query.status) ? req.query.status : "pending";
    try {
      const rows = await query(
        `SELECT q.id, q.question, q.item_id, q.parent_id, q.depth, q.priority, q.status, q.source, q.created_at, i.name AS item_name
         FROM mr_questions q LEFT JOIN mr_items i ON i.id = q.item_id
         WHERE ${status === "all" ? "q.status <> 'dropped'" : "q.status = ?"}
         ORDER BY q.priority DESC, q.depth ASC, q.id ASC LIMIT 300`,
        status === "all" ? [] : [status]
      );
      res.json({ items: rows.map(mapQuestion) });
    } catch (err) {
      fail(res, "questions", err);
    }
  });

  api.post("/mr/questions", async (req, res) => {
    const question = String(req.body?.question ?? "").trim();
    const priority = Number(req.body?.priority ?? 3);
    const itemId = req.body?.itemId == null || req.body.itemId === "" ? null : parseId(req.body.itemId);
    if (!question) return res.status(400).json({ error: "question_required", detail: "질문을 입력해 주세요." });
    if (question.length > 500) return res.status(400).json({ error: "question_too_long", detail: "질문은 500자 이하여야 합니다." });
    if (!Number.isInteger(priority) || priority < 1 || priority > 5) {
      return res.status(400).json({ error: "invalid_priority", detail: "우선순위는 1~5입니다." });
    }
    if (req.body?.itemId != null && req.body.itemId !== "" && !itemId) {
      return res.status(400).json({ error: "invalid_item", detail: "잘못된 아이템입니다." });
    }
    const key = textKey(question, 255);
    if (!key) return res.status(400).json({ error: "question_required", detail: "질문을 입력해 주세요." });
    try {
      if (itemId) {
        const [item] = await query(`SELECT id FROM mr_items WHERE id = ?`, [itemId]);
        if (!item) return res.status(404).json({ error: "not_found", detail: "아이템을 찾을 수 없습니다." });
      }
      const [dup] = await query(
        `SELECT id FROM mr_questions WHERE question_key = ? AND item_id <=> ? AND status IN ('pending', 'in_progress') LIMIT 1`,
        [key, itemId]
      );
      if (dup) return res.status(409).json({ error: "duplicate", detail: "같은 질문이 이미 대기 중입니다." });
      const result = await query(
        `INSERT INTO mr_questions (question, question_key, item_id, depth, priority, source) VALUES (?, ?, ?, 0, ?, 'user')`,
        [question, key, itemId, priority]
      );
      const [row] = await query(
        `SELECT q.*, i.name AS item_name FROM mr_questions q LEFT JOIN mr_items i ON i.id = q.item_id WHERE q.id = ?`,
        [result.insertId]
      );
      res.status(201).json(mapQuestion(row));
    } catch (err) {
      fail(res, "question create", err);
    }
  });

  api.patch("/mr/questions/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const priority = Number(req.body?.priority);
    if (!id) return res.status(400).json({ error: "invalid_id", detail: "잘못된 ID입니다." });
    if (!Number.isInteger(priority) || priority < 1 || priority > 5) {
      return res.status(400).json({ error: "invalid_priority", detail: "우선순위는 1~5입니다." });
    }
    try {
      const result = await query(`UPDATE mr_questions SET priority = ? WHERE id = ? AND status = 'pending'`, [priority, id]);
      if (!result.affectedRows) return res.status(404).json({ error: "not_found", detail: "대기 중인 질문이 아닙니다." });
      res.json({ id, priority });
    } catch (err) {
      fail(res, "question update", err);
    }
  });

  // 삭제: 기록은 남기고 대기열에서만 뺀다.
  api.delete("/mr/questions/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "invalid_id", detail: "잘못된 ID입니다." });
    try {
      const result = await query(`UPDATE mr_questions SET status = 'dropped' WHERE id = ? AND status = 'pending'`, [id]);
      if (!result.affectedRows) return res.status(404).json({ error: "not_found", detail: "대기 중인 질문이 아닙니다." });
      res.json({ ok: true, id });
    } catch (err) {
      fail(res, "question delete", err);
    }
  });

  // 실행 기록
  api.get("/mr/runs", async (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    try {
      const rows = await query(`SELECT ${RUN_COLUMNS} FROM mr_runs ORDER BY id DESC LIMIT ?`, [limit]);
      const reports = new Set((await query(`SELECT run_id FROM mr_reports ORDER BY run_id DESC LIMIT 200`)).map((r) => r.run_id));
      res.json({ items: rows.map((r) => ({ ...mapRun(r), hasReport: reports.has(r.id) })) });
    } catch (err) {
      fail(res, "runs", err);
    }
  });

  // 자동 실행 켜기 / 끄기
  api.put("/mr/settings", async (req, res) => {
    if (typeof req.body?.autoEnabled !== "boolean") {
      return res.status(400).json({ error: "invalid_setting", detail: "autoEnabled는 true 또는 false입니다." });
    }
    try {
      await query(
        `INSERT INTO mr_settings (name, value) VALUES ('auto_enabled', ?) ON DUPLICATE KEY UPDATE value = VALUES(value)`,
        [req.body.autoEnabled ? "1" : "0"]
      );
      res.json({ autoEnabled: req.body.autoEnabled });
    } catch (err) {
      fail(res, "settings", err);
    }
  });

  // 지금 실행: 하루 상한을 그대로 적용한다 (엔진도 다시 확인한다).
  api.post("/mr/run-now", async (_req, res) => {
    const config = loadConfig();
    if (!config.dailyTokenCap) {
      return res.status(409).json({ error: "not_configured", detail: "MR_DAILY_TOKEN_CAP이 설정되지 않아 실행할 수 없습니다." });
    }
    if (!process.env.ANTHROPIC_API_KEY && !process.env.CLAUDE_API_KEY) {
      return res.status(409).json({ error: "claude_not_configured", detail: "ANTHROPIC_API_KEY가 설정되지 않았습니다." });
    }
    try {
      if (await isRunning()) return res.status(409).json({ error: "running", detail: "이미 실행 중입니다." });
      const blocker = startBlocker(config, await usageToday());
      if (blocker) {
        const names = { runs: "실행 횟수", searches: "검색 횟수", api_calls: "API 호출", tokens: "토큰" };
        return res.status(409).json({ error: "limit", detail: `오늘 ${names[blocker]} 상한에 도달했습니다.` });
      }
      startRunProcess();
      res.status(202).json({ ok: true, detail: "조사를 시작했습니다. 몇 분 뒤 실행 기록을 확인해 주세요." });
    } catch (err) {
      fail(res, "run-now", err);
    }
  });
}
