ALTER TABLE `defects` ADD COLUMN `scene` VARCHAR(16) NOT NULL DEFAULT 'offline';

CREATE INDEX `idx_defects_scene` ON `defects`(`tenant_id`, `project_id`, `scene`, `updated_at`, `id`);
