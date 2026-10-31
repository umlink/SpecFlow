-- Cover priority filtering plus the stable list order, and scoped risk projections.
CREATE INDEX idx_tasks_project_priority_updated ON tasks (tenant_id, project_id, priority, updated_at, id);
CREATE INDEX idx_tasks_project_risk ON tasks (tenant_id, project_id, status, assignee_id, due_date, estimate_hours);
-- Keep the existing requirement lookup prefix; cover the effective-task existence check.
CREATE INDEX idx_tasks_requirement_status ON tasks (tenant_id, requirement_id, status);
DROP INDEX idx_tasks_requirement ON tasks;
ALTER TABLE tasks RENAME INDEX idx_tasks_requirement_status TO idx_tasks_requirement;
