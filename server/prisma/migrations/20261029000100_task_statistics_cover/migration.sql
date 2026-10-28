-- Measured project statistics read 40k clustered task rows for status/estimate.
-- Extend the existing index (same tenant/project/status prefix) rather than add
-- an overlapping statistics index. The PK id is already included by InnoDB.
ALTER TABLE `tasks`
  DROP INDEX `idx_tasks_project_status`,
  ADD INDEX `idx_tasks_project_status` (`tenant_id`, `project_id`, `status`, `estimate_hours`),
  ALGORITHM=INPLACE, LOCK=NONE;
