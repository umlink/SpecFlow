-- Also cover project scope when MySQL materializes the effective-task anti-join.
CREATE INDEX idx_tasks_requirement_scope ON tasks (tenant_id, requirement_id, project_id, status);
DROP INDEX idx_tasks_requirement ON tasks;
ALTER TABLE tasks RENAME INDEX idx_tasks_requirement_scope TO idx_tasks_requirement;
