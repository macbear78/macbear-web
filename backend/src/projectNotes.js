import { pool } from "./db.js";

const COLUMNS = "id, project, tag, body, created_at, updated_at";
const PROJECT_PATTERN = /^[a-z0-9-]{1,40}$/;

let tableReady = null;

/** Creates the table on first use so a fresh deploy works without running schema.sql by hand. */
function ensureTable() {
  tableReady ??= pool
    .query(
      `CREATE TABLE IF NOT EXISTS project_notes (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        project VARCHAR(40) NOT NULL,
        tag VARCHAR(40) NULL,
        body TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_project_notes_project (project, created_at DESC)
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
    project: row.project,
    tag: row.tag,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function validatePayload(body, { requireProject }) {
  const errors = [];
  const data = {};

  if (requireProject) {
    const project = String(body.project ?? "").trim();
    if (!PROJECT_PATTERN.test(project)) errors.push("프로젝트 이름이 올바르지 않습니다.");
    else data.project = project;
  }

  const tag = String(body.tag ?? "").trim();
  if (tag.length > 40) errors.push("분류는 40자 이하여야 합니다.");
  else data.tag = tag || null;

  const text = String(body.body ?? "").trim();
  if (!text) errors.push("메모 내용을 입력해 주세요.");
  else if (text.length > 10000) errors.push("메모는 10,000자 이하여야 합니다.");
  else data.body = text;

  return { data, errors };
}

async function findNote(id) {
  const [rows] = await pool.query(`SELECT ${COLUMNS} FROM project_notes WHERE id = ? LIMIT 1`, [id]);
  return mapRow(rows?.[0]);
}

function dbError(res, label, err) {
  console.error(`project notes ${label} error:`, err.message);
  res.status(500).json({ error: "db_error", detail: "저장소 처리 중 오류가 발생했습니다." });
}

/** Memos per project (e.g. ?project=billsaver), newest first. */
export function registerProjectNoteRoutes(app) {
  app.get("/project-notes", async (req, res) => {
    const project = String(req.query.project ?? "").trim();
    if (!PROJECT_PATTERN.test(project)) {
      res.status(400).json({ error: "invalid_project", detail: "프로젝트 이름이 올바르지 않습니다." });
      return;
    }
    try {
      await ensureTable();
      const [rows] = await pool.query(
        `SELECT ${COLUMNS} FROM project_notes WHERE project = ? ORDER BY created_at DESC, id DESC`,
        [project]
      );
      res.json({ items: rows.map(mapRow) });
    } catch (err) {
      dbError(res, "list", err);
    }
  });

  app.post("/project-notes", async (req, res) => {
    const { data, errors } = validatePayload(req.body ?? {}, { requireProject: true });
    if (errors.length) {
      res.status(400).json({ error: "validation_error", detail: errors.join(" ") });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query(`INSERT INTO project_notes (project, tag, body) VALUES (?, ?, ?)`, [
        data.project,
        data.tag,
        data.body,
      ]);
      res.status(201).json(await findNote(result.insertId));
    } catch (err) {
      dbError(res, "create", err);
    }
  });

  app.put("/project-notes/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 메모 ID입니다." });
      return;
    }
    const { data, errors } = validatePayload(req.body ?? {}, { requireProject: false });
    if (errors.length) {
      res.status(400).json({ error: "validation_error", detail: errors.join(" ") });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query(`UPDATE project_notes SET tag = ?, body = ? WHERE id = ?`, [
        data.tag,
        data.body,
        id,
      ]);
      if (!result.affectedRows) {
        res.status(404).json({ error: "not_found", detail: "메모를 찾을 수 없습니다." });
        return;
      }
      res.json(await findNote(id));
    } catch (err) {
      dbError(res, "update", err);
    }
  });

  app.delete("/project-notes/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 메모 ID입니다." });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query(`DELETE FROM project_notes WHERE id = ?`, [id]);
      if (!result.affectedRows) {
        res.status(404).json({ error: "not_found", detail: "메모를 찾을 수 없습니다." });
        return;
      }
      res.json({ ok: true, id });
    } catch (err) {
      dbError(res, "delete", err);
    }
  });
}
