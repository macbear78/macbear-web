import { pool } from "./db.js";

const COLUMNS = `id, work_date, platform, start_time, end_time, work_minutes, deliveries, earnings,
  distance_km, fuel_cost, other_cost, memo, created_at, updated_at`;

let tableReady = null;

/** Creates the table on first use so a fresh deploy works without running schema.sql by hand. */
function ensureTable() {
  tableReady ??= pool
    .query(
      `CREATE TABLE IF NOT EXISTS delivery_logs (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        work_date DATE NOT NULL,
        platform VARCHAR(30) NOT NULL,
        start_time TIME NULL,
        end_time TIME NULL,
        work_minutes SMALLINT UNSIGNED NULL,
        deliveries SMALLINT UNSIGNED NOT NULL DEFAULT 0,
        earnings INT UNSIGNED NOT NULL DEFAULT 0,
        distance_km DECIMAL(6,1) NULL,
        fuel_cost INT UNSIGNED NOT NULL DEFAULT 0,
        other_cost INT UNSIGNED NOT NULL DEFAULT 0,
        memo TEXT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_delivery_logs_date (work_date DESC, id DESC)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    )
    .catch((err) => {
      tableReady = null;
      throw err;
    });
  return tableReady;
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

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    workDate: formatDate(row.work_date),
    platform: row.platform,
    startTime: row.start_time ? String(row.start_time).slice(0, 5) : null,
    endTime: row.end_time ? String(row.end_time).slice(0, 5) : null,
    workMinutes: row.work_minutes,
    deliveries: row.deliveries,
    earnings: row.earnings,
    distanceKm: row.distance_km === null ? null : Number(row.distance_km),
    fuelCost: row.fuel_cost,
    otherCost: row.other_cost,
    memo: row.memo ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function toMinutes(time) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** Whole number in [0, max]; empty means `fallback`. Returns undefined when invalid. */
function readInt(raw, max, fallback) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 && value <= max ? value : undefined;
}

function validatePayload(body) {
  const errors = [];
  const data = {};

  const workDate = String(body.workDate ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate) || Number.isNaN(Date.parse(workDate))) {
    errors.push("날짜를 확인해 주세요.");
  } else data.workDate = workDate;

  const platform = String(body.platform ?? "").trim();
  if (!platform) errors.push("플랫폼을 입력해 주세요.");
  else if (platform.length > 30) errors.push("플랫폼 이름은 30자 이하여야 합니다.");
  else data.platform = platform;

  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  const startTime = String(body.startTime ?? "").trim();
  const endTime = String(body.endTime ?? "").trim();
  if ((startTime && !timePattern.test(startTime)) || (endTime && !timePattern.test(endTime))) {
    errors.push("시간은 HH:MM 형식이어야 합니다.");
  } else {
    data.startTime = startTime || null;
    data.endTime = endTime || null;
  }

  // Hours come from start/end when both are given (past midnight counts as the next day), otherwise from workMinutes.
  if (data.startTime && data.endTime) {
    let minutes = toMinutes(data.endTime) - toMinutes(data.startTime);
    if (minutes <= 0) minutes += 24 * 60;
    data.workMinutes = minutes;
  } else {
    const minutes = readInt(body.workMinutes, 24 * 60, null);
    if (minutes === undefined) errors.push("근무시간을 확인해 주세요.");
    else data.workMinutes = minutes;
  }

  const ints = [
    ["deliveries", "배달 건수는", 1000],
    ["earnings", "수입은", 10_000_000],
    ["fuelCost", "기름값은", 1_000_000],
    ["otherCost", "기타 비용은", 10_000_000],
  ];
  for (const [key, label, max] of ints) {
    const value = readInt(body[key], max, 0);
    if (value === undefined) errors.push(`${label} 0 이상의 정수로 입력해 주세요.`);
    else data[key] = value;
  }

  if (body.distanceKm === undefined || body.distanceKm === null || body.distanceKm === "") {
    data.distanceKm = null;
  } else {
    const km = Number(body.distanceKm);
    if (!Number.isFinite(km) || km < 0 || km > 99999) errors.push("주행거리를 확인해 주세요.");
    else data.distanceKm = Math.round(km * 10) / 10;
  }

  const memo = String(body.memo ?? "").trim();
  if (memo.length > 2000) errors.push("메모는 2000자 이하여야 합니다.");
  else data.memo = memo || null;

  return { data, errors };
}

function values(data) {
  return [
    data.workDate,
    data.platform,
    data.startTime,
    data.endTime,
    data.workMinutes,
    data.deliveries,
    data.earnings,
    data.distanceKm,
    data.fuelCost,
    data.otherCost,
    data.memo,
  ];
}

async function findLog(id) {
  const [rows] = await pool.query(`SELECT ${COLUMNS} FROM delivery_logs WHERE id = ? LIMIT 1`, [id]);
  return mapRow(rows?.[0]);
}

function dbError(res, label, err) {
  console.error(`delivery logs ${label} error:`, err.message);
  res.status(500).json({ error: "db_error", detail: "저장소 처리 중 오류가 발생했습니다." });
}

export function registerDeliveryLogRoutes(app) {
  /** ?month=YYYY-MM limits the list to one month; without it, the latest 200 entries. */
  app.get("/delivery-logs", async (req, res) => {
    const month = String(req.query.month ?? "").trim();
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      res.status(400).json({ error: "invalid_month", detail: "월은 YYYY-MM 형식이어야 합니다." });
      return;
    }
    try {
      await ensureTable();
      const [rows] = month
        ? await pool.query(
            `SELECT ${COLUMNS} FROM delivery_logs
             WHERE work_date >= ? AND work_date < DATE_ADD(?, INTERVAL 1 MONTH)
             ORDER BY work_date DESC, id DESC`,
            [`${month}-01`, `${month}-01`]
          )
        : await pool.query(`SELECT ${COLUMNS} FROM delivery_logs ORDER BY work_date DESC, id DESC LIMIT 200`);
      res.json({ items: rows.map(mapRow) });
    } catch (err) {
      dbError(res, "list", err);
    }
  });

  app.post("/delivery-logs", async (req, res) => {
    const { data, errors } = validatePayload(req.body ?? {});
    if (errors.length) {
      res.status(400).json({ error: "validation_error", detail: errors.join(" ") });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query(
        `INSERT INTO delivery_logs
          (work_date, platform, start_time, end_time, work_minutes, deliveries, earnings, distance_km, fuel_cost, other_cost, memo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        values(data)
      );
      res.status(201).json(await findLog(result.insertId));
    } catch (err) {
      dbError(res, "create", err);
    }
  });

  app.put("/delivery-logs/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 기록 ID입니다." });
      return;
    }
    const { data, errors } = validatePayload(req.body ?? {});
    if (errors.length) {
      res.status(400).json({ error: "validation_error", detail: errors.join(" ") });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query(
        `UPDATE delivery_logs SET work_date = ?, platform = ?, start_time = ?, end_time = ?, work_minutes = ?,
           deliveries = ?, earnings = ?, distance_km = ?, fuel_cost = ?, other_cost = ?, memo = ?
         WHERE id = ?`,
        [...values(data), id]
      );
      if (!result.affectedRows) {
        res.status(404).json({ error: "not_found", detail: "기록을 찾을 수 없습니다." });
        return;
      }
      res.json(await findLog(id));
    } catch (err) {
      dbError(res, "update", err);
    }
  });

  app.delete("/delivery-logs/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "invalid_id", detail: "잘못된 기록 ID입니다." });
      return;
    }
    try {
      await ensureTable();
      const [result] = await pool.query(`DELETE FROM delivery_logs WHERE id = ?`, [id]);
      if (!result.affectedRows) {
        res.status(404).json({ error: "not_found", detail: "기록을 찾을 수 없습니다." });
        return;
      }
      res.json({ ok: true, id });
    } catch (err) {
      dbError(res, "delete", err);
    }
  });
}
