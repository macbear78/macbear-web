-- Run once on MariaDB (local or Lightsail) after creating database & user
CREATE TABLE IF NOT EXISTS site_greeting (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  message VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO site_greeting (id, message) VALUES (1, '맥베어에 오신 것을 환영합니다')
  ON DUPLICATE KEY UPDATE message = VALUES(message);

CREATE TABLE IF NOT EXISTS diary_entries (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  entry_date DATE NOT NULL,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_diary_entry_date (entry_date DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Current readings posted by IoT Rule billsaver_current_to_web.
-- Only amperes. Latest row is the current value; older rows are recent history.
CREATE TABLE IF NOT EXISTS iot_current_readings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  current_a DECIMAL(6,3) NOT NULL,
  measured_at DATETIME(3) NOT NULL,
  received_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_iot_current_measured (measured_at DESC, id DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Saved market research drafts (시장조사). Edited by hand or refined with Claude.
CREATE TABLE IF NOT EXISTS research_docs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  industry VARCHAR(200) NOT NULL,
  focus VARCHAR(200) NULL,
  title VARCHAR(200) NOT NULL,
  body MEDIUMTEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_research_docs_updated (updated_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Motorcycle delivery log (오토바이 배달일지): one row per work session.
CREATE TABLE IF NOT EXISTS delivery_logs (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Project memos (e.g. project = 'billsaver'): ideas and progress notes per project.
CREATE TABLE IF NOT EXISTS project_notes (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  project VARCHAR(40) NOT NULL,
  tag VARCHAR(40) NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_project_notes_project (project, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 기사자격증 객관식 문제집: uploaded JSON question banks, normalized, questions stored as JSON text.
CREATE TABLE IF NOT EXISTS cert_quiz_sets (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  questions MEDIUMTEXT NOT NULL,
  question_count SMALLINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_cert_quiz_sets_created (created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 시장조사 자동화 (mr_* tables): applied separately, with an undo script.
--   sql/migrations/20261225_mr_auto.up.sql / 20261225_mr_auto.down.sql
