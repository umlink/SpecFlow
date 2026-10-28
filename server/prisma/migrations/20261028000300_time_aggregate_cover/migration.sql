-- Measured 200k-task/1m-entry aggregates exceeded the 2s budget because
-- the single project FK required a clustered-row read for each time entry.
-- Cover task/date/hour facts once; retain the existing narrow date/user indexes.
CREATE INDEX `idx_te_project_task_hours` ON `time_entries` (`tenant_id`, `project_id`, `task_id`, `work_date`, `hours`) ALGORITHM=INPLACE LOCK=NONE;
