-- 시장조사 자동화 (mr_*) tables. Apply once:
--   mariadb macbear < sql/migrations/20261225_mr_auto.up.sql
-- Undo: sql/migrations/20261225_mr_auto.down.sql
-- No foreign keys, like the rest of this schema; ids are linked in code.

-- One row per execution of scripts/mr-run.js. Daily limits are summed over run_day (Korea date).
CREATE TABLE IF NOT EXISTS mr_runs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  run_day DATE NOT NULL,
  run_trigger VARCHAR(10) NOT NULL,
  status VARCHAR(20) NOT NULL,
  stage VARCHAR(20) NOT NULL,
  resumed_from INT UNSIGNED NULL,
  state_json MEDIUMTEXT NULL,
  searches INT UNSIGNED NOT NULL DEFAULT 0,
  api_calls INT UNSIGNED NOT NULL DEFAULT 0,
  input_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  output_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  error TEXT NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at DATETIME NULL,
  INDEX idx_mr_runs_day (run_day),
  INDEX idx_mr_runs_status (status, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Business item candidates. Dropped items stay, with their reason, so they are not proposed again.
CREATE TABLE IF NOT EXISTS mr_items (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  name_key VARCHAR(200) NOT NULL,
  target_customer TEXT NULL,
  problem TEXT NULL,
  current_solution TEXT NULL,
  solution TEXT NULL,
  scores_json TEXT NULL,
  total_score DECIMAL(3,2) NULL,
  verdict VARCHAR(20) NOT NULL DEFAULT 'candidate',
  verdict_reason TEXT NULL,
  prev_verdict VARCHAR(20) NULL,
  verdict_changed_run_id INT UNSIGNED NULL,
  crossexam_json MEDIUMTEXT NULL,
  first_run_id INT UNSIGNED NULL,
  last_run_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mr_items_name_key (name_key),
  INDEX idx_mr_items_verdict (verdict, total_score)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Facts that came with a source URL from the API's search results or citations. Nothing else goes here.
CREATE TABLE IF NOT EXISTS mr_facts (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  item_id INT UNSIGNED NOT NULL,
  run_id INT UNSIGNED NULL,
  content TEXT NOT NULL,
  source_url VARCHAR(2048) NOT NULL,
  source_title VARCHAR(500) NULL,
  published_at VARCHAR(40) NULL,
  checked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_mr_facts_item (item_id),
  CONSTRAINT chk_mr_facts_url CHECK (source_url REGEXP '^https?://')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- AI reasoning, kept apart from facts and never fed back as evidence.
CREATE TABLE IF NOT EXISTS mr_inferences (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  item_id INT UNSIGNED NOT NULL,
  run_id INT UNSIGNED NULL,
  kind VARCHAR(20) NOT NULL,
  content TEXT NOT NULL,
  fact_ids VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_mr_inferences_item (item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Research queue. item_id NULL = discovery question; otherwise asked while verifying that item.
CREATE TABLE IF NOT EXISTS mr_questions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  question TEXT NOT NULL,
  question_key VARCHAR(255) NOT NULL,
  item_id INT UNSIGNED NULL,
  parent_id INT UNSIGNED NULL,
  depth TINYINT UNSIGNED NOT NULL DEFAULT 0,
  priority TINYINT UNSIGNED NOT NULL DEFAULT 3,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  source VARCHAR(10) NOT NULL DEFAULT 'ai',
  created_run_id INT UNSIGNED NULL,
  answered_run_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_mr_questions_queue (status, priority, id),
  INDEX idx_mr_questions_item (item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mr_reports (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  run_id INT UNSIGNED NOT NULL,
  body MEDIUMTEXT NOT NULL,
  summary_json MEDIUMTEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mr_reports_run (run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The user's choice per item (latest wins). Fed into the next discovery prompt.
CREATE TABLE IF NOT EXISTS mr_feedback (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  item_id INT UNSIGNED NOT NULL,
  choice VARCHAR(10) NOT NULL,
  memo TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mr_feedback_item (item_id),
  CONSTRAINT chk_mr_feedback_choice CHECK (choice IN ('interest', 'exclude'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Switches changed from the admin screen. auto_enabled = '1' lets the cron run; it starts off.
CREATE TABLE IF NOT EXISTS mr_settings (
  name VARCHAR(40) NOT NULL PRIMARY KEY,
  value VARCHAR(200) NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO mr_settings (name, value) VALUES ('auto_enabled', '0');
