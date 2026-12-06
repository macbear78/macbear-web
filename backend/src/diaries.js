import { pool } from "./db.js";

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    entryDate: formatDate(row.entry_date),
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function formatDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function validatePayload(body, { partial = false } = {}) {
  const errors = [];
  const data = {};

  if (!partial || body.entryDate !== undefined) {
    const entryDate = String(body.entryDate ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
      errors.push("날짜는 YYYY-MM-DD 형식으로 입력해 주세요.");
    } else {
      data.entryDate = entryDate;
    }
  }

  if (!partial || body.title !== undefined) {
    const title = String(body.title ?? "").trim();
    if (!title) {
      errors.push("제목을 입력해 주세요.");
    } else if (title.length > 200) {
      errors.push("제목은 200자 이하여야 합니다.");
    } else {
      data.title = title;
    }
  }

  if (!partial || body.body !== undefined) {
    const text = String(body.body ?? "").trim();
    if (!text) {
      errors.push("본문을 입력해 주세요.");
    } else if (text.length > 20000) {
      errors.push("본문이 너무 깁니다.");
    } else {
      data.body = text;
    }
  }

  return { data, errors };
}

export function registerDiaryRoutes(app) {
  app.get("/diaries", async (_req, res) => {
    try {
      const [rows] = await pool.query(
        `SELECT id, entry_date, title, body, created_at, updated_at
         FROM diary_entries
         ORDER BY entry_date DESC, id DESC`
      );
      res.json({ items: rows.map(mapRow) });
    } catch (err) {
      console.error("diaries list error:", err.message);
      res.status(500).json({ error: "db_error", detail: err.message });
    }
  });

  app.get("/diaries/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 일기 ID입니다." });
      return;
    }

    try {
      const [rows] = await pool.query(
        `SELECT id, entry_date, title, body, created_at, updated_at
         FROM diary_entries WHERE id = ? LIMIT 1`,
        [id]
      );
      const item = mapRow(rows?.[0]);
      if (!item) {
        res.status(404).json({ error: "not_found", detail: "일기를 찾을 수 없습니다." });
        return;
      }
      res.json(item);
    } catch (err) {
      console.error("diaries get error:", err.message);
      res.status(500).json({ error: "db_error", detail: err.message });
    }
  });

  app.post("/diaries", async (req, res) => {
    const { data, errors } = validatePayload(req.body ?? {});
    if (errors.length) {
      res.status(400).json({ error: "validation_error", detail: errors.join(" ") });
      return;
    }

    try {
      const [result] = await pool.query(
        `INSERT INTO diary_entries (entry_date, title, body) VALUES (?, ?, ?)`,
        [data.entryDate, data.title, data.body]
      );
      const [rows] = await pool.query(
        `SELECT id, entry_date, title, body, created_at, updated_at
         FROM diary_entries WHERE id = ? LIMIT 1`,
        [result.insertId]
      );
      res.status(201).json(mapRow(rows?.[0]));
    } catch (err) {
      console.error("diaries create error:", err.message);
      res.status(500).json({ error: "db_error", detail: err.message });
    }
  });

  app.put("/diaries/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 일기 ID입니다." });
      return;
    }

    const { data, errors } = validatePayload(req.body ?? {});
    if (errors.length) {
      res.status(400).json({ error: "validation_error", detail: errors.join(" ") });
      return;
    }

    try {
      const [result] = await pool.query(
        `UPDATE diary_entries
         SET entry_date = ?, title = ?, body = ?
         WHERE id = ?`,
        [data.entryDate, data.title, data.body, id]
      );
      if (!result.affectedRows) {
        res.status(404).json({ error: "not_found", detail: "일기를 찾을 수 없습니다." });
        return;
      }
      const [rows] = await pool.query(
        `SELECT id, entry_date, title, body, created_at, updated_at
         FROM diary_entries WHERE id = ? LIMIT 1`,
        [id]
      );
      res.json(mapRow(rows?.[0]));
    } catch (err) {
      console.error("diaries update error:", err.message);
      res.status(500).json({ error: "db_error", detail: err.message });
    }
  });

  app.delete("/diaries/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 일기 ID입니다." });
      return;
    }

    try {
      const [result] = await pool.query(`DELETE FROM diary_entries WHERE id = ?`, [id]);
      if (!result.affectedRows) {
        res.status(404).json({ error: "not_found", detail: "일기를 찾을 수 없습니다." });
        return;
      }
      res.json({ ok: true, id });
    } catch (err) {
      console.error("diaries delete error:", err.message);
      res.status(500).json({ error: "db_error", detail: err.message });
    }
  });
}
