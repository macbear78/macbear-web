import { isClaudeConfigured, sendClaudeMessage } from "./claude.js";
import { pool } from "./db.js";

const COLUMNS = "id, industry, focus, title, body, created_at, updated_at";
const MAX_BODY = 20000;
const MAX_INSTRUCTION = 1000;

const REFINE_SYSTEM = `You are a market research assistant for Macbear, which sells homepage-based IoT to small businesses (cafes, salons, small workshops, local shops) — not enterprise MES or factory automation.
The user gives you a saved Korean market research document and an instruction for improving it.
Return the complete revised document, not only the changed parts, and nothing else: no preface, no comments about what you changed.
Write in Korean, in plain text (no markdown symbols like #, *, or tables). Keep the existing numbered section structure unless the instruction asks to change it.
Keep everything the instruction does not ask you to change as it is, including the user's own edits.
If the instruction asks for facts you cannot know (exact prices, current statistics), write a clearly marked estimate or a "확인 필요" note instead of inventing numbers.`;

let tableReady = null;

/** Creates the table on first use so a fresh deploy works without running schema.sql by hand. */
function ensureTable() {
  tableReady ??= pool
    .query(
      `CREATE TABLE IF NOT EXISTS research_docs (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        industry VARCHAR(200) NOT NULL,
        focus VARCHAR(200) NULL,
        title VARCHAR(200) NOT NULL,
        body MEDIUMTEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_research_docs_updated (updated_at DESC)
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
  return {
    id: row.id,
    industry: row.industry,
    focus: row.focus,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function validatePayload(body, { requireIndustry }) {
  const errors = [];
  const data = {};

  if (requireIndustry) {
    const industry = String(body.industry ?? "").trim();
    if (!industry) errors.push("업종을 입력해 주세요.");
    else if (industry.length > 200) errors.push("업종은 200자 이하여야 합니다.");
    else data.industry = industry;

    const focus = String(body.focus ?? "").trim();
    if (focus.length > 200) errors.push("초점은 200자 이하여야 합니다.");
    else data.focus = focus || null;
  }

  const title = String(body.title ?? "").trim();
  if (!title) errors.push("제목을 입력해 주세요.");
  else if (title.length > 200) errors.push("제목은 200자 이하여야 합니다.");
  else data.title = title;

  const text = String(body.body ?? "").trim();
  if (!text) errors.push("본문을 입력해 주세요.");
  else if (text.length > MAX_BODY) errors.push(`본문은 ${MAX_BODY.toLocaleString()}자 이하여야 합니다.`);
  else data.body = text;

  return { data, errors };
}

async function findDoc(id) {
  const [rows] = await pool.query(`SELECT ${COLUMNS} FROM research_docs WHERE id = ? LIMIT 1`, [id]);
  return mapRow(rows?.[0]);
}

function dbError(res, label, err) {
  console.error(`research docs ${label} error:`, err.message);
  res.status(500).json({ error: "db_error", detail: "저장소 처리 중 오류가 발생했습니다." });
}

export function registerResearchDocRoutes(app) {
  app.get("/research-docs", async (_req, res) => {
    try {
      await ensureTable();
      const [rows] = await pool.query(
        `SELECT id, industry, focus, title, LEFT(body, 160) AS body, created_at, updated_at
         FROM research_docs ORDER BY updated_at DESC, id DESC`
      );
      res.json({ items: rows.map(mapRow) });
    } catch (err) {
      dbError(res, "list", err);
    }
  });

  app.get("/research-docs/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 문서 ID입니다." });
      return;
    }
    try {
      await ensureTable();
      const item = await findDoc(id);
      if (!item) {
        res.status(404).json({ error: "not_found", detail: "문서를 찾을 수 없습니다." });
        return;
      }
      res.json(item);
    } catch (err) {
      dbError(res, "get", err);
    }
  });

  app.post("/research-docs", async (req, res) => {
    const { data, errors } = validatePayload(req.body ?? {}, { requireIndustry: true });
    if (errors.length) {
      res.status(400).json({ error: "validation_error", detail: errors.join(" ") });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query(
        `INSERT INTO research_docs (industry, focus, title, body) VALUES (?, ?, ?, ?)`,
        [data.industry, data.focus, data.title, data.body]
      );
      res.status(201).json(await findDoc(result.insertId));
    } catch (err) {
      dbError(res, "create", err);
    }
  });

  app.put("/research-docs/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 문서 ID입니다." });
      return;
    }
    const { data, errors } = validatePayload(req.body ?? {}, { requireIndustry: false });
    if (errors.length) {
      res.status(400).json({ error: "validation_error", detail: errors.join(" ") });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query(`UPDATE research_docs SET title = ?, body = ? WHERE id = ?`, [
        data.title,
        data.body,
        id,
      ]);
      if (!result.affectedRows) {
        res.status(404).json({ error: "not_found", detail: "문서를 찾을 수 없습니다." });
        return;
      }
      res.json(await findDoc(id));
    } catch (err) {
      dbError(res, "update", err);
    }
  });

  app.delete("/research-docs/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 문서 ID입니다." });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query(`DELETE FROM research_docs WHERE id = ?`, [id]);
      if (!result.affectedRows) {
        res.status(404).json({ error: "not_found", detail: "문서를 찾을 수 없습니다." });
        return;
      }
      res.json({ ok: true, id });
    } catch (err) {
      dbError(res, "delete", err);
    }
  });

  /**
   * Asks Claude to revise the document. Returns a proposal only; nothing is saved here.
   * The client may send `body` (its current, possibly unsaved text) to refine that instead of the stored one.
   */
  app.post("/research-docs/:id/refine", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 문서 ID입니다." });
      return;
    }
    const instruction = String(req.body?.instruction ?? "").trim();
    if (!instruction) {
      res.status(400).json({ error: "instruction_required", detail: "어떻게 보완할지 입력해 주세요." });
      return;
    }
    if (instruction.length > MAX_INSTRUCTION) {
      res.status(400).json({ error: "instruction_too_long", detail: "요청이 너무 깁니다." });
      return;
    }
    if (!isClaudeConfigured()) {
      res.status(503).json({ error: "claude_not_configured", detail: "ANTHROPIC_API_KEY가 설정되지 않았습니다." });
      return;
    }

    let doc;
    try {
      await ensureTable();
      doc = await findDoc(id);
    } catch (err) {
      dbError(res, "refine", err);
      return;
    }
    if (!doc) {
      res.status(404).json({ error: "not_found", detail: "문서를 찾을 수 없습니다." });
      return;
    }

    const draft = typeof req.body?.body === "string" && req.body.body.trim() ? req.body.body.trim() : doc.body;
    if (draft.length > MAX_BODY) {
      res.status(400).json({ error: "body_too_long", detail: "본문이 너무 깁니다." });
      return;
    }

    const userMessage = [
      `업종: ${doc.industry}`,
      doc.focus ? `초점: ${doc.focus}` : null,
      "",
      "<document>",
      draft,
      "</document>",
      "",
      `보완 요청: ${instruction}`,
    ]
      .filter((line) => line !== null)
      .join("\n");

    try {
      const { text, stopReason } = await sendClaudeMessage(userMessage, {
        system: REFINE_SYSTEM,
        maxTokens: 8000,
      });
      if (stopReason === "max_tokens") {
        res.status(502).json({
          error: "refine_truncated",
          detail: "결과가 너무 길어 중간에 끊겼습니다. 요청 범위를 좁혀 다시 시도해 주세요.",
        });
        return;
      }
      const body = text.trim();
      if (!body) {
        res.status(502).json({ error: "refine_empty", detail: "보완 결과가 비어 있습니다. 다시 시도해 주세요." });
        return;
      }
      res.json({ body });
    } catch (err) {
      console.error("research refine error:", err.message);
      res.status(502).json({ error: "refine_failed", detail: "AI 보완에 실패했습니다. 잠시 후 다시 시도해 주세요." });
    }
  });
}
