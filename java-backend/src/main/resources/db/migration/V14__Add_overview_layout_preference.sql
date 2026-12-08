-- =========================================================
-- V14__Add_overview_layout_preference.sql
-- Persists the user's selected Overview dashboard layout
-- =========================================================

ALTER TABLE users ADD COLUMN IF NOT EXISTS overview_layout VARCHAR(32);
