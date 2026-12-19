import express from "express";
import { pool } from "./db.js";

const MAX_QUESTIONS = 2000;

let tableReady = null;

/** Creates the table on first use so a fresh deploy works without running schema.sql by hand. */
function ensureTable() {
  tableReady ??= pool
    .query(
      `CREATE TABLE IF NOT EXISTS cert_quiz_sets (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(200) NOT NULL,
        questions MEDIUMTEXT NOT NULL,
        question_count SMALLINT UNSIGNED NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cert_quiz_sets_created (created_at DESC)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    )
    .catch((err) => {
      tableReady = null;
      throw err;
    });
  return tableReady;
}

function mapRow(row) {
  if (!row) return null;
  let questions = [];
  try {
    questions = JSON.parse(row.questions);
  } catch {
    questions = [];
  }
  return { id: String(row.id), title: row.title, createdAt: row.created_at, questions };
}

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function optionalText(value, max) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return text ? text.slice(0, max) : undefined;
}

/** The browser already parsed the uploaded file; this re-checks the normalized shape before storing it. */
function validateSet(body) {
  const title = String(body.title ?? "").trim();
  if (!title) return { error: "문제집 제목이 없습니다." };
  if (title.length > 200) return { error: "문제집 제목은 200자 이하여야 합니다." };

  const list = body.questions;
  if (!Array.isArray(list) || !list.length) return { error: "문제가 없습니다." };
  if (list.length > MAX_QUESTIONS) return { error: `문제는 ${MAX_QUESTIONS}개까지 저장할 수 있습니다.` };

  const questions = [];
  for (const [i, q] of list.entries()) {
    const label = `${i + 1}번째 문제`;
    if (!q || typeof q !== "object") return { error: `${label}의 형식이 올바르지 않습니다.` };
    const question = String(q.question ?? "").trim();
    if (!question) return { error: `${label}에 문제 내용이 없습니다.` };
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 10) {
      return { error: `${label}의 보기는 2~10개여야 합니다.` };
    }
    const options = q.options.map((o) => String(o ?? "").trim());
    if (options.some((o) => !o)) return { error: `${label}에 빈 보기가 있습니다.` };
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= options.length) {
      return { error: `${label}의 정답 번호가 올바르지 않습니다.` };
    }
    const explanation = optionalText(q.explanation, 5000);
    const subject = optionalText(q.subject, 60);
    const number = Number.isInteger(q.number) && q.number > 0 ? q.number : undefined;
    questions.push({
      question,
      options,
      answer: q.answer,
      ...(explanation ? { explanation } : {}),
      ...(number ? { number } : {}),
      ...(subject ? { subject } : {}),
    });
  }
  return { data: { title, questions } };
}

function dbError(res, label, err) {
  console.error(`cert quiz sets ${label} error:`, err.message);
  res.status(500).json({ error: "db_error", detail: "문제집 저장소 처리 중 오류가 발생했습니다." });
}

/** 기사자격증 객관식 문제집: uploaded question banks kept on the server so every device sees them. */
export function registerCertQuizSetRoutes(app) {
  app.get("/cert/quiz-sets", async (_req, res) => {
    try {
      await ensureTable();
      const [rows] = await pool.query(
        "SELECT id, title, questions, created_at FROM cert_quiz_sets ORDER BY created_at DESC, id DESC"
      );
      res.json({ items: rows.map(mapRow) });
    } catch (err) {
      dbError(res, "list", err);
    }
  });

  // Question banks with explanations can exceed the app-wide 100kb JSON limit.
  app.post("/cert/quiz-sets", express.json({ limit: "5mb" }), async (req, res) => {
    const { data, error } = validateSet(req.body ?? {});
    if (error) {
      res.status(400).json({ error: "validation_error", detail: error });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query(
        "INSERT INTO cert_quiz_sets (title, questions, question_count) VALUES (?, ?, ?)",
        [data.title, JSON.stringify(data.questions), data.questions.length]
      );
      const [rows] = await pool.query(
        "SELECT id, title, questions, created_at FROM cert_quiz_sets WHERE id = ? LIMIT 1",
        [result.insertId]
      );
      res.status(201).json(mapRow(rows[0]));
    } catch (err) {
      dbError(res, "create", err);
    }
  });

  app.delete("/cert/quiz-sets/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 문제집 ID입니다." });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query("DELETE FROM cert_quiz_sets WHERE id = ?", [id]);
      if (!result.affectedRows) {
        res.status(404).json({ error: "not_found", detail: "문제집을 찾을 수 없습니다." });
        return;
      }
      res.json({ ok: true, id: String(id) });
    } catch (err) {
      dbError(res, "delete", err);
    }
  });
}
