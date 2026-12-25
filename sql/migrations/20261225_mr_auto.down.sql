-- Undo 20261225_mr_auto.up.sql. Deletes every 시장조사 자동화 result; back up first:
--   mysqldump macbear mr_runs mr_items mr_facts mr_inferences mr_questions mr_reports mr_feedback mr_settings > mr_backup.sql
DROP TABLE IF EXISTS mr_settings;
DROP TABLE IF EXISTS mr_feedback;
DROP TABLE IF EXISTS mr_reports;
DROP TABLE IF EXISTS mr_questions;
DROP TABLE IF EXISTS mr_inferences;
DROP TABLE IF EXISTS mr_facts;
DROP TABLE IF EXISTS mr_items;
DROP TABLE IF EXISTS mr_runs;
