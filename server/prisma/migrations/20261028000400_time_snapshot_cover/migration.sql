-- Preserve the already-applied covering-index migration and extend its one
-- index for measured iteration queries using created_at <= statsAsOf.
ALTER TABLE `time_entries`
  DROP INDEX `idx_te_project_task_hours`,
  ADD INDEX `idx_te_project_task_hours` (`tenant_id`, `project_id`, `task_id`, `work_date`, `hours`, `created_at`),
  ALGORITHM=INPLACE, LOCK=NONE;
