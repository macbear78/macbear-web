/**
 * Storage for the engine. MariaStore is the real one; MemoryStore has the same methods and backs
 * --dry-run and the tests, so nothing touches the database unless asked.
 * Every SQL statement uses ? placeholders.
 */

const LOCK_NAME = "macbear_mr_run";

/** Questions are de-duplicated per item: the same question about two items is two questions. */
export function questionScope(itemId, key) {
  return `${itemId ?? 0}:${key}`;
}

const RUN_FIELDS = ["status", "stage", "state_json", "error"];
const ITEM_FIELDS = [
  "target_customer",
  "problem",
  "current_solution",
  "solution",
  "scores_json",
  "total_score",
  "verdict",
  "verdict_reason",
  "prev_verdict",
  "verdict_changed_run_id",
  "crossexam_json",
  "last_run_id",
];

function pick(fields, allowed) {
  return Object.entries(fields).filter(([k, v]) => allowed.includes(k) && v !== undefined);
}

export class MariaStore {
  /**
   * @param db pool or connection with .query(sql, params)
   * @param {{ lockConnection?: any }} [opts] connection that holds the run lock (default: one from the pool)
   */
  constructor(db, opts = {}) {
    this.db = db;
    this.opts = opts;
    this.lockConn = null;
    this.ownsLockConn = false;
  }

  async q(sql, params = []) {
    const [rows] = await this.db.query(sql, params);
    return rows;
  }

  /** MariaDB named lock: held by one connection, released automatically if the process dies. */
  async acquireLock() {
    this.ownsLockConn = !this.opts.lockConnection;
    this.lockConn = this.opts.lockConnection ?? (await this.db.getConnection());
    const [rows] = await this.lockConn.query("SELECT GET_LOCK(?, 0) AS got", [LOCK_NAME]);
    if (Number(rows?.[0]?.got) === 1) return true;
    if (this.ownsLockConn) this.lockConn.release();
    this.lockConn = null;
    return false;
  }

  async releaseLock() {
    if (!this.lockConn) return;
    try {
      await this.lockConn.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]);
    } finally {
      if (this.ownsLockConn) this.lockConn.release();
      this.lockConn = null;
    }
  }

  async usageToday(day) {
    const rows = await this.q(
      `SELECT COUNT(*) AS runs, COALESCE(SUM(searches), 0) AS searches, COALESCE(SUM(api_calls), 0) AS calls,
              COALESCE(SUM(input_tokens + output_tokens), 0) AS tokens
       FROM mr_runs WHERE run_day = ?`,
      [day]
    );
    const r = rows[0] ?? {};
    return { runs: Number(r.runs), searches: Number(r.searches), calls: Number(r.calls), tokens: Number(r.tokens) };
  }

  /** Called while holding the lock, so any 'running' row belongs to a process that died. */
  async failStaleRuns() {
    await this.q(
      `UPDATE mr_runs SET status = 'failed', error = COALESCE(error, 'interrupted'), finished_at = NOW()
       WHERE status = 'running'`
    );
  }

  async latestRun() {
    const rows = await this.q(`SELECT id, run_day, status, stage, state_json FROM mr_runs ORDER BY id DESC LIMIT 1`);
    return rows[0] ?? null;
  }

  async createRun({ day, trigger, stage, resumedFrom, state }) {
    const rows = await this.q(
      `INSERT INTO mr_runs (run_day, run_trigger, status, stage, resumed_from, state_json) VALUES (?, ?, 'running', ?, ?, ?)`,
      [day, trigger, stage, resumedFrom ?? null, JSON.stringify(state)]
    );
    return rows.insertId;
  }

  async updateRun(id, fields, { finish = false } = {}) {
    const entries = pick(fields, RUN_FIELDS);
    const sets = entries.map(([k]) => `${k} = ?`);
    if (finish) sets.push("finished_at = NOW()");
    if (!sets.length) return;
    await this.q(`UPDATE mr_runs SET ${sets.join(", ")} WHERE id = ?`, [...entries.map(([, v]) => v), id]);
  }

  async addUsage(id, d) {
    await this.q(
      `UPDATE mr_runs SET searches = searches + ?, api_calls = api_calls + ?, input_tokens = input_tokens + ?,
              output_tokens = output_tokens + ? WHERE id = ?`,
      [d.searches, d.calls, d.inputTokens, d.outputTokens, id]
    );
  }

  async pendingDiscoveryQuestions(limit) {
    return this.q(
      `SELECT id, question, depth, priority FROM mr_questions
       WHERE status = 'pending' AND item_id IS NULL ORDER BY priority DESC, depth ASC, id ASC LIMIT ?`,
      [limit]
    );
  }

  async pendingItemQuestions(itemId) {
    return this.q(
      `SELECT id, question, depth, priority FROM mr_questions
       WHERE status = 'pending' AND item_id = ? ORDER BY priority DESC, id ASC LIMIT 5`,
      [itemId]
    );
  }

  /** 'more_research' items that have pending questions, most urgent first. */
  async itemsToReverify(limit) {
    const rows = await this.q(
      `SELECT q.item_id FROM mr_questions q JOIN mr_items i ON i.id = q.item_id
       WHERE q.status = 'pending' AND i.verdict = 'more_research'
       GROUP BY q.item_id ORDER BY MAX(q.priority) DESC, MIN(q.id) ASC LIMIT ?`,
      [limit]
    );
    return rows.map((r) => r.item_id);
  }

  async oldCandidates(limit) {
    const rows = await this.q(`SELECT id FROM mr_items WHERE verdict = 'candidate' ORDER BY id ASC LIMIT ?`, [limit]);
    return rows.map((r) => r.id);
  }

  async setQuestionStatus(ids, status, runId) {
    if (!ids.length) return;
    await this.q(
      `UPDATE mr_questions SET status = ?, answered_run_id = ? WHERE id IN (${ids.map(() => "?").join(",")})`,
      [status, runId, ...ids]
    );
  }

  async questionKeys() {
    const rows = await this.q(`SELECT item_id, question_key FROM mr_questions WHERE status <> 'dropped'`);
    return new Set(rows.map((r) => questionScope(r.item_id, r.question_key)));
  }

  async getQuestion(id) {
    const rows = await this.q(`SELECT id, question, depth, item_id FROM mr_questions WHERE id = ?`, [id]);
    return rows[0] ?? null;
  }

  async insertQuestion(q) {
    const rows = await this.q(
      `INSERT INTO mr_questions (question, question_key, item_id, parent_id, depth, priority, source, created_run_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [q.question, q.key, q.itemId ?? null, q.parentId ?? null, q.depth, q.priority, q.source ?? "ai", q.runId ?? null]
    );
    return rows.insertId;
  }

  async listItemsBrief() {
    return this.q(`SELECT id, name, name_key, verdict FROM mr_items ORDER BY id`);
  }

  async feedbackList() {
    return this.q(
      `SELECT f.item_id, i.name, i.name_key, f.choice, f.memo FROM mr_feedback f JOIN mr_items i ON i.id = f.item_id ORDER BY f.updated_at DESC`
    );
  }

  async insertItem(it) {
    const rows = await this.q(
      `INSERT INTO mr_items (name, name_key, target_customer, problem, current_solution, solution, first_run_id, last_run_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [it.name, it.nameKey, it.targetCustomer, it.problem, it.currentSolution, it.solution, it.runId, it.runId]
    );
    return rows.insertId;
  }

  async getItem(id) {
    const rows = await this.q(`SELECT * FROM mr_items WHERE id = ?`, [id]);
    return rows[0] ?? null;
  }

  async updateItem(id, fields) {
    const entries = pick(fields, ITEM_FIELDS);
    if (!entries.length) return;
    await this.q(`UPDATE mr_items SET ${entries.map(([k]) => `${k} = ?`).join(", ")} WHERE id = ?`, [
      ...entries.map(([, v]) => v),
      id,
    ]);
  }

  async insertFact(itemId, runId, f) {
    const rows = await this.q(
      `INSERT INTO mr_facts (item_id, run_id, content, source_url, source_title, published_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [itemId, runId, f.content, f.sourceUrl, f.sourceTitle, f.publishedAt]
    );
    return rows.insertId;
  }

  async factsForItem(itemId) {
    return this.q(
      `SELECT id, content, source_url, source_title, published_at, checked_at FROM mr_facts WHERE item_id = ? ORDER BY id`,
      [itemId]
    );
  }

  async insertInference(itemId, runId, kind, content, factIds) {
    await this.q(`INSERT INTO mr_inferences (item_id, run_id, kind, content, fact_ids) VALUES (?, ?, ?, ?, ?)`, [
      itemId,
      runId,
      kind,
      content,
      factIds.length ? JSON.stringify(factIds) : null,
    ]);
  }

  async getSetting(name) {
    const rows = await this.q(`SELECT value FROM mr_settings WHERE name = ?`, [name]);
    return rows[0]?.value ?? null;
  }

  async upsertReport(runId, body, summary) {
    await this.q(
      `INSERT INTO mr_reports (run_id, body, summary_json) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE body = VALUES(body), summary_json = VALUES(summary_json)`,
      [runId, body, JSON.stringify(summary)]
    );
  }
}

/** Same interface, kept in memory. `lockedByOther` simulates a run already in progress. */
export class MemoryStore {
  constructor() {
    this.runs = [];
    this.items = [];
    this.facts = [];
    this.inferences = [];
    this.questions = [];
    this.reports = [];
    this.feedback = [];
    this.locked = false;
    this.lockedByOther = false;
    this.seq = 0;
    this.settings = { auto_enabled: "0" };
  }

  async getSetting(name) {
    return this.settings[name] ?? null;
  }

  id() {
    this.seq += 1;
    return this.seq;
  }

  async acquireLock() {
    if (this.locked || this.lockedByOther) return false;
    this.locked = true;
    return true;
  }

  async releaseLock() {
    this.locked = false;
  }

  async usageToday(day) {
    const rows = this.runs.filter((r) => r.run_day === day);
    return {
      runs: rows.length,
      searches: rows.reduce((s, r) => s + r.searches, 0),
      calls: rows.reduce((s, r) => s + r.api_calls, 0),
      tokens: rows.reduce((s, r) => s + r.input_tokens + r.output_tokens, 0),
    };
  }

  async failStaleRuns() {
    for (const r of this.runs) {
      if (r.status === "running") Object.assign(r, { status: "failed", error: r.error ?? "interrupted" });
    }
  }

  async latestRun() {
    return this.runs.at(-1) ?? null;
  }

  async createRun({ day, trigger, stage, resumedFrom, state }) {
    const run = {
      id: this.id(),
      run_day: day,
      run_trigger: trigger,
      status: "running",
      stage,
      resumed_from: resumedFrom ?? null,
      state_json: JSON.stringify(state),
      searches: 0,
      api_calls: 0,
      input_tokens: 0,
      output_tokens: 0,
      error: null,
    };
    this.runs.push(run);
    return run.id;
  }

  async updateRun(id, fields) {
    const run = this.runs.find((r) => r.id === id);
    for (const [k, v] of pick(fields, RUN_FIELDS)) run[k] = v;
  }

  async addUsage(id, d) {
    const run = this.runs.find((r) => r.id === id);
    run.searches += d.searches;
    run.api_calls += d.calls;
    run.input_tokens += d.inputTokens;
    run.output_tokens += d.outputTokens;
  }

  sortQueue(rows) {
    return rows.sort((a, b) => b.priority - a.priority || a.depth - b.depth || a.id - b.id);
  }

  async pendingDiscoveryQuestions(limit) {
    return this.sortQueue(this.questions.filter((q) => q.status === "pending" && q.item_id == null)).slice(0, limit);
  }

  async pendingItemQuestions(itemId) {
    return this.sortQueue(this.questions.filter((q) => q.status === "pending" && q.item_id === itemId)).slice(0, 5);
  }

  async itemsToReverify(limit) {
    const ids = [];
    for (const q of this.sortQueue(this.questions.filter((x) => x.status === "pending" && x.item_id != null))) {
      const item = this.items.find((i) => i.id === q.item_id);
      if (item?.verdict === "more_research" && !ids.includes(item.id)) ids.push(item.id);
    }
    return ids.slice(0, limit);
  }

  async oldCandidates(limit) {
    return this.items.filter((i) => i.verdict === "candidate").slice(0, limit).map((i) => i.id);
  }

  async setQuestionStatus(ids, status, runId) {
    for (const q of this.questions) if (ids.includes(q.id)) Object.assign(q, { status, answered_run_id: runId });
  }

  async questionKeys() {
    return new Set(this.questions.filter((q) => q.status !== "dropped").map((q) => questionScope(q.item_id, q.question_key)));
  }

  async getQuestion(id) {
    return this.questions.find((q) => q.id === id) ?? null;
  }

  async insertQuestion(q) {
    const row = {
      id: this.id(),
      question: q.question,
      question_key: q.key,
      item_id: q.itemId ?? null,
      parent_id: q.parentId ?? null,
      depth: q.depth,
      priority: q.priority,
      status: "pending",
      source: q.source ?? "ai",
      created_run_id: q.runId ?? null,
    };
    this.questions.push(row);
    return row.id;
  }

  async listItemsBrief() {
    return this.items.map(({ id, name, name_key, verdict }) => ({ id, name, name_key, verdict }));
  }

  async feedbackList() {
    return this.feedback.map((f) => {
      const item = this.items.find((i) => i.id === f.item_id);
      return { item_id: f.item_id, name: item?.name, name_key: item?.name_key, choice: f.choice, memo: f.memo };
    });
  }

  async insertItem(it) {
    const row = {
      id: this.id(),
      name: it.name,
      name_key: it.nameKey,
      target_customer: it.targetCustomer,
      problem: it.problem,
      current_solution: it.currentSolution,
      solution: it.solution,
      verdict: "candidate",
      first_run_id: it.runId,
      last_run_id: it.runId,
    };
    if (this.items.some((i) => i.name_key === row.name_key)) throw new Error("duplicate name_key");
    this.items.push(row);
    return row.id;
  }

  async getItem(id) {
    return this.items.find((i) => i.id === id) ?? null;
  }

  async updateItem(id, fields) {
    const item = this.items.find((i) => i.id === id);
    for (const [k, v] of pick(fields, ITEM_FIELDS)) item[k] = v;
  }

  async insertFact(itemId, runId, f) {
    if (!/^https?:\/\//.test(f.sourceUrl)) throw new Error("fact without http(s) source");
    const row = {
      id: this.id(),
      item_id: itemId,
      run_id: runId,
      content: f.content,
      source_url: f.sourceUrl,
      source_title: f.sourceTitle,
      published_at: f.publishedAt,
    };
    this.facts.push(row);
    return row.id;
  }

  async factsForItem(itemId) {
    return this.facts.filter((f) => f.item_id === itemId);
  }

  async insertInference(itemId, runId, kind, content, factIds) {
    this.inferences.push({ id: this.id(), item_id: itemId, run_id: runId, kind, content, fact_ids: factIds });
  }

  async upsertReport(runId, body, summary) {
    this.reports = this.reports.filter((r) => r.run_id !== runId);
    this.reports.push({ run_id: runId, body, summary });
  }
}
